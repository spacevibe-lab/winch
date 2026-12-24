package mcp

import (
	"regexp"
	"strings"

	"winch.spacevibe.dev/core/internal/redact"
)

// Env and header values never leave the core. Commands and addresses do, so what looks like a secret in them is masked
// here, more strictly than redact.Command: an MCP command line often carries a key as a bare argument.

var (
	urlPattern     = regexp.MustCompile(`[A-Za-z][A-Za-z0-9+.-]*://[^\s"'<>]+`)
	defaultPattern = regexp.MustCompile(`(\$\{[A-Za-z_][A-Za-z0-9_]*:-)([^}]*)(\})`)
	refPattern     = regexp.MustCompile(`^\$\{[A-Za-z_][A-Za-z0-9_]*\}$`)
	secretFlag     = regexp.MustCompile(`(?i)^--?[a-z0-9_-]*(?:key|token|secret|passw(?:or)?d|passwd|pwd|pat|auth|credentials?|bearer|cookie|session|signature)$`)
	headerFlagName = regexp.MustCompile(`^(?:-H|--headers?)$`)
	envFlagName    = regexp.MustCompile(`^(?:-e|--env)$`)
	tokenRun       = regexp.MustCompile(`[A-Za-z0-9_+=.~-]{16,}`)
	hexOnly        = regexp.MustCompile(`^[0-9a-fA-F]{16,}$`)
)

// maskArgs is the argument list with its secrets replaced.
func maskArgs(args []string) []string {
	out := make([]string, len(args))
	for i, arg := range args {
		previous := ""
		if i > 0 {
			previous = args[i-1]
		}
		name, value, joined := strings.Cut(arg, "=")
		switch {
		case refPattern.MatchString(arg):
			out[i] = arg
		case secretFlag.MatchString(previous) && !strings.HasPrefix(arg, "-"):
			out[i] = redact.Mark
		case headerFlagName.MatchString(previous):
			out[i] = maskAfter(arg, ":")
		case envFlagName.MatchString(previous):
			out[i] = maskAfter(arg, "=")
		case joined && secretFlag.MatchString(name):
			out[i] = name + "=" + maskWhole(value)
		case joined && headerFlagName.MatchString(name):
			out[i] = name + "=" + maskAfter(value, ":")
		case joined && envFlagName.MatchString(name):
			out[i] = name + "=" + maskAfter(value, "=")
		default:
			out[i] = maskText(arg)
		}
	}
	return out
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
	if folder, _, ok := strings.Cut(strings.TrimPrefix(text, "/"), "/"); ok && strings.HasPrefix(text, "/") && !keyLike(folder) {
		return redact.Command(text) // a path on this Mac: its folders can have generated names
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
		return maskKeys(redact.Command(address))
	}
	rest = defaultPattern.ReplaceAllString(rest, "${1}"+redact.Mark+"${3}")
	rest, fragment, hasFragment := strings.Cut(rest, "#")
	rest, query, hasQuery := strings.Cut(rest, "?")
	host, path, hasPath := strings.Cut(rest, "/")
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
	if hasPath {
		segments := strings.Split(redact.Command("https://" + host + "/" + path)[len("https://"+host+"/"):], "/")
		for i, segment := range segments {
			segments[i] = maskSegment(segment)
		}
		out += "/" + strings.Join(segments, "/")
	}
	if hasQuery {
		pairs := strings.Split(query, "&")
		for i, pair := range pairs {
			name, value, joined := strings.Cut(pair, "=")
			switch {
			case joined && keyLike(name):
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
