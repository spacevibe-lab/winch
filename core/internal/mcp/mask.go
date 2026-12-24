package mcp

import (
	"regexp"
	"slices"
	"strings"
	"unicode"

	"winch.spacevibe.dev/core/internal/redact"
)

// Env and header values never leave the core. Commands and addresses do, so what looks like a secret in them is masked
// here, more strictly than redact.Command: an MCP command line often carries a key as a bare argument.

// secretWord ends the name of a flag, variable or setting that holds a credential; secretInside means one wherever it
// stands in the name (--credentials-json).
const (
	secretInside = `(?:token|secret|passw(?:or)?d|passwd|passphrase|credential|api[_.-]?key|bearer|jwt|cookie|authorization|auth[_.-]?header)`
	secretName   = `(?:[a-z0-9_.-]*` + secretInside + `[a-z0-9_.-]*|(?:[a-z0-9_.-]*[_.-])?(?:pat|pin|pass|auth)|[a-z0-9_.-]*(?:key|pwd|session|signature))`
)

var (
	urlPattern     = regexp.MustCompile(`[A-Za-z][A-Za-z0-9+.-]*:/{2}[^\s"'<>]+`)
	defaultPattern = regexp.MustCompile(`(\$\{[A-Za-z_][A-Za-z0-9_]*:?-)([^}]*)(\})`)
	refPattern     = regexp.MustCompile(`^\$\{[A-Za-z_][A-Za-z0-9_]*\}$`)
	secretFlag     = regexp.MustCompile(`(?i)^(?:--?|/)` + secretName + `$`)
	joinedFlag     = regexp.MustCompile(`(?i)^((?:--?|/)` + secretName + `[:=])(.+)$`)
	// plainName is a flag whose name only looks like a credential's.
	plainName      = regexp.MustCompile(`(?i)^--?(?:[a-z0-9_.-]*[_.-])?(?:max[a-z0-9_.-]*tokens|tokenizer|hotkey)\b`)
	lineBreak      = regexp.MustCompile(`\s*\\\r?\n\s*`) // a command that goes on in the next line
	shellFlag      = regexp.MustCompile(`^-[a-z]*c$`)
	joinedUser     = regexp.MustCompile(`^(-u|(?:--user|--proxy-user)=)([^:=\s]+):(.+)$`)
	uidGid         = regexp.MustCompile(`^[0-9]+:[0-9]+$`)
	headerFlagName = regexp.MustCompile(`^(?:-H|--headers?)$`)
	envFlagName    = regexp.MustCompile(`^(?:-e|--env)$`)
	userFlagName   = regexp.MustCompile(`^(?:-u|--user|--proxy-user)$`)
	// secretSetting is a setting with a telling name anywhere in a word: Server=db;Pwd=x or {"pass":"x"}.
	secretSetting = regexp.MustCompile(`(?i)((?:^|[^a-z0-9_.-])` + secretName + `\\?["']?\s*[:=]\s*\\?)("[^"]*"|'[^']*'|[^\s;&,"'}]+)`)
	// envSetting is an environment variable set in a command (env NAME=value, -eNAME=value): its value is hidden like
	// those of the definition's own env.
	envSetting = regexp.MustCompile(`^(?:-e[A-Za-z_][A-Za-z0-9_]*|[A-Z_][A-Z0-9_]*)=`)
	// bareUser is user:password@host without a scheme; a package alias (npm:x@1) and an image digest are not one.
	bareUser  = regexp.MustCompile(`(^|[\s"'=])([^\s/:@"'=]+:)([^\s"'@]+)(@[^\s@]*)`)
	bareQuery = regexp.MustCompile(`([?&][^\s=&?]+=)([^\s&"']+)`)
	pathParam = regexp.MustCompile(`(;[^=;/]*=?)([^;/]+)`)
	// lineWord is a word of a command line inside one argument, quotes and all.
	lineWord = regexp.MustCompile(`(?:[^\s\p{Z}"']|"[^"]*"|'[^']*')+|["']`)
	tokenRun = regexp.MustCompile(`[A-Za-z0-9_+=.~-]{16,}`)
	// brokenUser is user:password@ where the password holds a character that ends the host.
	brokenUser = regexp.MustCompile(`^[^/?#@:]*:[^@/?#]*[/?#][^@]*@[^/]*`)
	hexOnly    = regexp.MustCompile(`^[0-9a-fA-F]{16,}$`)
)

// maskArgs is the argument list with its secrets replaced.
func maskArgs(args []string) []string { return maskWords(args, false) }

// maskWords masks each word by itself and by the one before it. inLine is true for the words of one argument, which are
// not taken apart again.
func maskWords(args []string, inLine bool) []string {
	out := make([]string, len(args))
	for i, arg := range args {
		previous := ""
		if i > 0 {
			previous = args[i-1]
		}
		name, value, joined := strings.Cut(arg, "=")
		flag := joinedFlag.FindStringSubmatch(arg)
		if plainName.MatchString(arg) {
			flag = nil
		}
		user := joinedUser.FindStringSubmatch(arg)
		spaced := strings.ContainsFunc(arg, unicode.IsSpace)
		switch {
		case refPattern.MatchString(arg):
			out[i] = arg
		case secretFlag.MatchString(previous) && !plainName.MatchString(previous) && !strings.HasPrefix(arg, "--"):
			out[i] = redact.Mark
		case headerFlagName.MatchString(previous):
			out[i] = maskHeader(arg)
		case envFlagName.MatchString(previous):
			out[i] = maskAfter(arg, "=")
		case userFlagName.MatchString(previous) && strings.Contains(arg, ":") && !uidGid.MatchString(arg):
			out[i] = maskAfter(arg, ":")
		case user != nil && !uidGid.MatchString(user[2]+":"+user[3]):
			out[i] = user[1] + user[2] + ":" + maskWhole(user[3])
		case flag != nil:
			out[i] = flag[1] + maskWhole(flag[2])
		case joined && headerFlagName.MatchString(name):
			out[i] = name + "=" + maskHeader(value)
		case strings.HasPrefix(arg, "-H") && len(arg) > 2:
			out[i] = "-H" + maskHeader(arg[2:])
		case joined && envFlagName.MatchString(name):
			out[i] = name + "=" + maskAfter(value, "=")
		case spaced && !inLine && (i == 0 || shellFlag.MatchString(previous)):
			out[i] = maskLine(arg)
		case joined && envSetting.MatchString(arg):
			out[i] = name + "=" + maskWhole(value)
		case spaced && !inLine:
			out[i] = maskLine(arg)
		default:
			out[i] = maskText(arg)
		}
	}
	return out
}

// maskLine masks an argument that is a command line of its own (sh -c "…"), word by word.
func maskLine(line string) string {
	line = maskSettings(redact.Command(lineBreak.ReplaceAllString(line, " ")))
	at := lineWord.FindAllStringIndex(line, -1)
	words := make([]string, len(at))
	quotes := make([]string, len(at))
	for i, span := range at {
		word := line[span[0]:span[1]]
		if n := len(word); n >= 2 && (word[0] == '"' || word[0] == '\'') && strings.IndexByte(word[1:], word[0]) == n-2 {
			quotes[i], word = word[:1], word[1:n-1]
		}
		words[i] = word
	}
	var out strings.Builder
	last := 0
	for i, word := range maskWords(words, true) {
		out.WriteString(line[last:at[i][0]] + quotes[i] + word + quotes[i])
		last = at[i][1]
	}
	return out.String() + line[last:]
}

// maskSettings masks the values of settings with a telling name. In a text with an address only "=" counts, because
// there ":" also stands before a port or a password.
func maskSettings(text string) string {
	address := strings.Contains(text, "://")
	return secretSetting.ReplaceAllStringFunc(text, func(match string) string {
		part := secretSetting.FindStringSubmatch(match)
		if address && !strings.Contains(part[1], "=") && !strings.ContainsAny(part[1], `"'`) {
			return match
		}
		return part[1] + redact.Mark
	})
}

// maskHeader keeps a header's name.
func maskHeader(text string) string {
	if !strings.Contains(text, ":") {
		return maskWhole(text)
	}
	return maskAfter(text, ":")
}

// maskAfter keeps the name in front of the separator; without one the argument is only a name (`-e NAME`).
func maskAfter(text, separator string) string {
	name, value, ok := strings.Cut(text, separator)
	if !ok {
		return maskText(text)
	}
	return name + separator + maskWhole(value)
}

func maskWhole(value string) string {
	if refPattern.MatchString(value) || value == "" {
		return value
	}
	return redact.Mark
}

// maskText masks free text: the addresses in it, the shapes redact knows, and long keys.
func maskText(text string) string {
	text = defaultPattern.ReplaceAllString(text, "${1}"+redact.Mark+"${3}")
	if !plainName.MatchString(text) {
		text = maskSettings(text)
	}
	if !strings.Contains(text, "://") {
		text = bareUser.ReplaceAllStringFunc(text, func(match string) string {
			part := bareUser.FindStringSubmatch(match)
			if slices.Contains([]string{"npm:", "jsr:", "file:", "github:", "workspace:"}, part[2]) || strings.HasPrefix(part[4], "@sha256") {
				return match
			}
			return part[1] + part[2] + redact.Mark + part[4]
		})
		text = bareQuery.ReplaceAllString(text, "${1}"+redact.Mark)
		// A path on this Mac: its folders can have generated names, its last part is one only with an extension.
		if at := strings.LastIndex(text, "/"); at > 0 && text[0] == '/' {
			if first, _, _ := strings.Cut(text[1:], "/"); !keyLike(first) && (strings.Contains(text[at:], ".") || !keyLike(text[at+1:])) {
				return redact.Command(text)
			}
		}
	}
	var out strings.Builder
	last := 0
	for _, at := range urlPattern.FindAllStringIndex(text, -1) {
		out.WriteString(maskKeys(redact.Command(text[last:at[0]])))
		out.WriteString(maskURL(text[at[0]:at[1]]))
		last = at[1]
	}
	out.WriteString(maskKeys(redact.Command(text[last:])))
	return out.String()
}

func maskKeys(text string) string {
	return tokenRun.ReplaceAllStringFunc(text, func(run string) string {
		if keyLike(run) {
			return redact.Mark
		}
		return run
	})
}

// keyLike tells a generated key from a word, a package name or a version: hexadecimal, or a long part that mixes
// letters and digits.
func keyLike(text string) bool {
	mixedParts, total := 0, 0
	for _, part := range strings.FieldsFunc(text, func(r rune) bool { return strings.ContainsRune("-_.=+~", r) }) {
		if hexOnly.MatchString(part) && strings.ContainsAny(part, "0123456789") {
			return true
		}
		letters := strings.ContainsFunc(part, func(r rune) bool { return r > '9' })
		digits := strings.ContainsAny(part, "0123456789")
		if len(part) >= 32 || (letters && digits && len(part) >= 16) {
			return true
		}
		if letters && digits && len(part) >= 4 {
			mixedParts++
			total += len(part)
		}
	}
	return mixedParts >= 2 && total >= 12
}

// maskURL keeps the scheme, the host and the readable path. The user part, every query value, the fragment and
// key-like pieces are masked. It works on the text: an address with ${VAR} in it does not parse.
func maskURL(address string) string {
	scheme, rest, ok := strings.Cut(address, "://")
	if !ok {
		if strings.HasPrefix(address, "${") {
			return strings.TrimPrefix(maskURL("x://"+address), "x://") // ${BASE}/mcp
		}
		return redact.Mark // not an address, so nothing says which part is a secret
	}
	rest = defaultPattern.ReplaceAllString(rest, "${1}"+redact.Mark+"${3}")
	if brokenUser.MatchString(rest) {
		return scheme + "://" + redact.Mark // a password with an unescaped / ? or # in it: every cut below would be wrong
	}
	rest, fragment, hasFragment := strings.Cut(rest, "#")
	rest, query, hasQuery := strings.Cut(rest, "?")
	host, path, hasPath := strings.Cut(rest, "/")
	host, settings, hasSettings := strings.Cut(host, ";") // sqlserver://host;user=sa;password=x
	user := ""
	if at := strings.LastIndex(host, "@"); at >= 0 {
		user, host = redact.Mark+"@", host[at+1:]
	}
	name, port, hasPort := strings.Cut(host, ":")
	if hasPort && !strings.HasPrefix(host, "[") {
		port = ":" + port
	} else {
		name, port = host, ""
	}
	labels := strings.Split(name, ".")
	for i, label := range labels {
		if keyLike(label) {
			labels[i] = redact.Mark
		}
	}
	out := scheme + "://" + user + strings.Join(labels, ".") + port
	if hasSettings && settings != "" {
		out += ";" + redact.Mark
	}
	if hasPath {
		segments := strings.Split(redact.Command("https://" + host + "/" + path)[len("https://"+host+"/"):], "/")
		for i, segment := range segments {
			segments[i] = pathParam.ReplaceAllString(maskSegment(segment), "${1}"+redact.Mark)
		}
		out += "/" + strings.Join(segments, "/")
	}
	if hasQuery {
		pairs := strings.Split(query, "&")
		for i, pair := range pairs {
			name, value, joined := strings.Cut(pair, "=")
			switch {
			case joined && (value == "" || keyLike(name)):
				pairs[i] = redact.Mark
			case joined:
				pairs[i] = name + "=" + maskWhole(value)
			case pair != "" && !refPattern.MatchString(pair):
				pairs[i] = redact.Mark
			}
		}
		out += "?" + strings.Join(pairs, "&")
	}
	if hasFragment && fragment != "" {
		out += "#" + redact.Mark
	}
	return out
}

func maskSegment(segment string) string {
	if refPattern.MatchString(segment) || !keyLike(segment) {
		return segment
	}
	return redact.Mark
}

// hostOf is the host of an already masked address, without the user part and the port.
func hostOf(masked string) string {
	_, rest, ok := strings.Cut(masked, "://")
	if !ok {
		return ""
	}
	if end := strings.IndexAny(rest, "/?#"); end >= 0 {
		rest = rest[:end]
	}
	rest = rest[strings.LastIndex(rest, "@")+1:]
	if i := strings.LastIndex(rest, ":"); i > 0 && !strings.Contains(rest, "${") && !strings.HasSuffix(rest, "]") {
		rest = rest[:i]
	}
	return rest
}
