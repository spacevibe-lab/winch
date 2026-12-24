package redact

import (
	"path"
	"regexp"
	"slices"
	"strings"
)

// Passwords that a program takes in a place of its own: a short flag, a word after the user name, or standard input.
// Here a value is one shell word, so a quoted part, a backslash and a value inside an outer quote belong to it.

const (
	// quoted is a quoted string: one spelled inside an outer quote ('\''x'\'', '"'"'x'"'"', \"x\"), then $'x' and the
	// plain ones.
	quoted = `'\\''[^']*'\\''|'"'"'[^']*'"'"'|\\"(?:[^"\\]|\\[^"])*\\"|\$'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|'[^']*'`
	// bareEnd ends the part of a word outside quotes.
	bareEnd = `\s"'` + "`" + `;|&<>()\\`
	// wordTail carries a word on. A quoted part with white space in it is not taken: that quote more likely closes an
	// outer one (bash -c "mysql -px" && echo "a b").
	wordTail = `(?:\\\S|\\ |[^` + bareEnd + `]|"[^"\s]*"|'[^'\s]*')*`
	// word is a value joined to its flag; ownWord is one after white space, where a leading - is the next flag.
	word    = `(?:` + quoted + `|\\\S|\\ |[^` + bareEnd + `])` + wordTail
	ownWord = `(?:` + quoted + `|\\\S|\\ |[^-` + bareEnd + `])` + wordTail
	// space separates the words of one command; a backslash carries it over the end of a line.
	space = `(?:[ \t]|\\\r?\n)`
	// part is a piece of a command that holds no separator: one inside quotes, as in "https://x.dev/?a=1&b=2", does not
	// end the command. A quote without its pair, as in a cut line, is passed over.
	part = `(?:\\"(?:[^"\\]|\\[^"])*\\"|"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\$\([^()]*\)|\\[\s\S]|>&|&>|[^|;&\n\\])`
	gap  = part + `*?`
)

var (
	command = regexp.MustCompile(`^` + part + `*`)
	// port is what docker and ssh take after the same -p, as in "docker run --name mongo -p 27017:27017 mongo".
	port = regexp.MustCompile(`^["']?(?:(?:[\d.]+:)?\d+(?:-\d+)?:)?\d{2,5}(?:-\d+)?(?:/[a-z]+)?["']?$`)
)

// tool is one program, or several that take a password the same way. Only a text that holds one of the names is tried.
type tool struct {
	names []string
	// program finds the program and args, each from the end of its name, the value in group 1. args are tried again
	// behind each value, unless once is set, and inside the program's own command.
	program *regexp.Regexp
	args    []*regexp.Regexp
	once    bool
	// line is tried on the whole text, wherever the program stands, the value in group 1.
	line []*regexp.Regexp
}

func newTool(names, program string, args ...[]string) tool {
	t := tool{names: strings.Fields(names), program: regexp.MustCompile(`(?:^|[\s/"'(` + "`" + `;|&{=!\\])((?:` + program + `)\b)`)}
	for _, group := range args {
		for _, a := range group {
			t.args = append(t.args, regexp.MustCompile(`^`+a))
		}
	}
	return t
}

func newLine(names string, patterns ...string) tool {
	t := tool{names: strings.Fields(names)}
	for _, p := range patterns {
		t.line = append(t.line, regexp.MustCompile(p))
	}
	return t
}

// joined and spaced are a flag with its value joined to it or after white space. The whole argument can be in quotes.
func joined(flag string) []string {
	return []string{
		gap + space + flag + `(` + word + `)`,
		gap + space + `"` + flag + `(` + inDouble + `)"`,
		gap + space + `'` + flag + `(` + inSingle + `)'`,
	}
}

func spaced(flag string) []string {
	return []string{gap + space + `["']?` + flag + `["']?(?:=|` + space + `+)(` + ownWord + `)`}
}

// login is a flag that takes a user name and a password in one value; the user name stays.
func login(flag, separator string) []string {
	head := gap + space + flag
	return []string{
		head + `"[^"` + separator + `]*` + separator + `(` + inDouble + `)`,
		head + `'[^'` + separator + `]*` + separator + `(` + inSingle + `)`,
		head + `\\"[^"\\` + separator + `]*` + separator + `((?:[^"\\]|\\[^"])+)`,
		head + `'\\''[^'` + separator + `]*` + separator + `([^']+)`,
		gap + space + `["']?` + flag + `(?:"[^"` + separator + `]*"|'[^'` + separator + `]*'|["']?[^\s"'` + separator + `])*` + separator + `(` + word + `)`,
	}
}

const (
	// ownArgs is the options before a subcommand, each with a value or without one.
	ownArgs = `(?:` + space + `+-\S+(?:` + space + `+[^-\s]\S*)??)*?`
	// htpasswd takes a number after -C, and the password last: file, user, password, or with -n without the file.
	htOption = `-[ABD-Za-z0-9]*(?:C` + space + `*\d+)?`
	// readsInput is a command that takes a password from standard input. sudo's own options end at the command it runs.
	sudoS      = `(?:[^\s|;&]*/)?sudo(?:\s+(?:-[ugpCDhRrTtU]\s*` + word + `|--[a-z-]+(?:=` + word + `)?|-[a-zA-Z]+|[A-Z_]+=` + word + `))*?\s+(?:-[a-zA-Z]*S[a-zA-Z]*|--stdin)\b`
	readsInput = `(?:` + sudoS + `|` + gap + `(?:\s--(?:[a-z-]*(?:password|passphrase|token|key)-stdin|with-token)|(?:^|[\s/|])chpasswd)\b)`
)

var tools = func() []tool {
	// sshpass's own options only: what follows them is the command it runs, where -p is often a port.
	sshpass := `(?:` + space + `+(?:-[dfP]` + space + `*` + word + `|-[ev]+))*` + space + `+`
	ssh := newTool("sshpass", `sshpass`, []string{
		sshpass + `-[ev]*p` + space + `*(` + word + `)`, sshpass + `"-p(` + inDouble + `)"`, sshpass + `'-p(` + inSingle + `)'`,
	})
	htpasswd := newTool("htpasswd", `htpasswd`, []string{
		`(?:` + space + `+[^\s-]\S*:\S+)?(?:` + space + `+` + htOption + `)*` + space + `+-[ABD-Za-z0-9]*b[ABD-Za-z0-9]*(?:C` + space + `*\d+)?(?:` + space + `+` + htOption + `)*` +
			`(?:` + space + `+` + ownWord + `){1,2}` + space + `+(` + ownWord + `)`,
	})
	ssh.once, htpasswd.once = true, true
	curl := newTool("curl", `curl`, login(`(?:-[a-zA-Z0-9#]*[uU]`+space+`*|--(?:proxy-)?user(?:=|`+space+`+))`, `:`))
	// Also a password with a separator that nobody quoted, and a line whose quotes do not pair up.
	curl.line = []*regexp.Regexp{regexp.MustCompile(`\bcurl\b[^|;&\n]*?\s(?:-u|--user)(?:=|\s+)["']?[^\s"':]*:([^\s"']+)`)}

	return []tool{
		// mysql -psecret. With a space after it, -p asks for the password and the next word is the database.
		newTool("mysql mariadb mycli", `mysql(?:dump|admin|check|import|show|slap|binlog|sh|pump|_upgrade)?|mycli|mariadb(?:-[a-z]+)?`,
			joined(`-[ABbCcEfGgHiLNnoqrsTtVvwX]*p`)),
		newTool("mysqladmin mariadb-admin", `(?:mysql|mariadb-)admin`, []string{gap + space + `password` + space + `+(` + ownWord + `)`}),
		newTool("mongo cqlsh mycli mysqlsh", `mongo(?:sh|dump|restore|export|import|stat|top|files)?|cqlsh|mycli|mysqlsh`, spaced(`-p`)),
		newTool("mongo", `mongo(?:sh|dump|restore|export|import|stat|top|files)?`, joined(`-p=?`)),
		ssh,
		newTool("redis valkey", `redis-cli|valkey-cli|redis-benchmark`, spaced(`-a`)),
		newTool("sqlcmd bcp", `sqlcmd|bcp`, joined(`-P`), spaced(`-P`)),
		newTool("ldap", `ldap(?:search|modify|add|delete|whoami|compare|modrdn|passwd|exop)`, joined(`-[cLnvxZ]*w`), spaced(`-[cLnvxZ]*w`)),
		newTool("zip", `zip|unzip|zipcloak`, joined(`-[a-zA-Z0-9]*P`), spaced(`-[a-zA-Z0-9]*P`)),
		newTool("7z", `7zz?|7za|7zr`, joined(`-p`)),
		newTool("rar", `rar|unrar`, joined(`-h?p`)),
		newTool("mosquitto", `mosquitto_(?:pub|sub|rr)`, spaced(`-P`)),
		newTool("plink pscp psftp", `plink|pscp|psftp`, spaced(`-pw`)),
		newTool("ssh-keygen", `ssh-keygen`, joined(`-q?[NP]`), spaced(`-q?[NP]`)),
		newTool("openssl", `openssl`, spaced(`-[kK]`), []string{gap + space + `-pass(?:in|out|wd)?` + space + `+["']?pass:(` + word + `)`}),
		// The macOS keychain tool: -p opens a keychain, -k its partition list, -P an imported file, -w is a new item.
		newTool("security", `security`+ownArgs+space+`+(?:unlock|create)-keychain`, joined(`-p`), spaced(`-p`)),
		newTool("security", `security`+ownArgs+space+`+set-keychain-password`, joined(`-[op]`), spaced(`-[op]`)),
		newTool("security", `security`+ownArgs+space+`+set-[a-z-]*partition-list`, joined(`-k`), spaced(`-k`)),
		newTool("security", `security`+ownArgs+space+`+(?:import|export)`, joined(`-P`), spaced(`-P`)),
		newTool("security", `security`+ownArgs+space+`+add-(?:generic|internet)-password`, joined(`-[AU]*w`), spaced(`-[AU]*w`)),
		newTool("login", `(?:docker|podman|nerdctl|buildah|skopeo|crane|oras|helm|oc|az|cf)`+ownArgs+`(?:`+space+`+(?:registry|acr))?`+space+`+login`,
			joined(`-p`), spaced(`-p`)),
		htpasswd,
		curl,
		newTool("http xh", `https?|xhs?`, login(`(?:-a`+space+`*|--auth(?:=|`+space+`+))`, `:`)),
		newTool("smbclient rpcclient", `smbclient|rpcclient`, login(`(?:-U`+space+`*|--user(?:=|`+space+`+))`, `%`)),
		newTool("lftp", `lftp`, login(`(?:-u`+space+`*|--user(?:=|`+space+`+))`, `,`)),
		// A password echoed, or given as a here-string, to a command that reads it from standard input.
		newLine("echo printf yes", `(?:^|[^\w.-])(?:echo|printf|yes)\s+((?:`+quoted+`|\\[\s\S]|[^|;&\n"'\\\s])(?:`+quoted+`|\\[\s\S]|>&|[^|;&\n"'\\])*?)\s*\|&?(?:[^|;&\n]*\|)*?(?:\\?\s)*`+readsInput),
		newLine("<<<", `(?:^|[^\w.-])`+readsInput+gap+`<<<\s*(`+word+`)`),
	}
}()

// wrappers run the command in their arguments. The number is how many words of their own, not counting options and
// their values, can stand in front of it: timeout 5 mysql, docker exec db mysql.
var wrappers = map[string]int{
	"sudo": 0, "doas": 0, "env": 0, "exec": 0, "time": 0, "nohup": 0, "nice": 0, "ionice": 0, "command": 0, "builtin": 0,
	"eval": 0, "xargs": 0, "parallel": 0, "watch": 0, "caffeinate": 0, "arch": 0, "stdbuf": 0, "setsid": 0, "strace": 0,
	"npx": 0, "bunx": 0, "sshpass": 0, "uvx": 0, "xcrun": 0, "timeout": 1, "gtimeout": 1, "flock": 1, "chroot": 1, "uv": 1,
	"poetry": 1, "pnpm": 1, "pipx": 1,
	// runsNext knows what stands in front of the command of these.
	"ssh": 1, "docker": 1, "podman": 1, "nerdctl": 1, "docker-compose": 1, "podman-compose": 1, "kubectl": 1, "oc": 1,
}

var (
	assignment = regexp.MustCompile(`^\w+=`)
	folder     = regexp.MustCompile(`^(?:~|[A-Za-z]:|\$\{?\w+\}?)?[/\\]`)
	keywords   = strings.Fields(`if while until do then else elif ! { }`)
	// runNext is a word that the next command always follows.
	runNext = strings.Fields(`-- -exec -execdir -ok -okdir --entrypoint`)
)

// lookBack bounds the text read in front of a program, ownLimit the text behind one that is tried at every place it
// stands, so that a long line stays quick.
const (
	lookBack = 2048
	ownLimit = 4096
)

// wordsBefore splits the command that ends in the middle of text. open is the start of the word it ends in. A quote
// that is still open holds a command of its own when nested is set (sh -c "a; mysql"), else it is part of that word, as
// the spaces of a folder are.
func wordsBefore(text string, nested bool) (words []string, open string) {
	var word strings.Builder
	end := func() {
		if word.Len() > 0 {
			words = append(words, word.String())
			word.Reset()
		}
	}
	for i := 0; i < len(text); i++ {
		switch c := text[i]; c {
		case '\\':
			if i++; i < len(text) && text[i] != '\n' && text[i] != '\r' {
				word.WriteByte(text[i])
			}
		case '"', '\'':
			from := i + 1
			for i = from; i < len(text) && text[i] != c; i++ {
				if c == '"' && text[i] == '\\' {
					i++
				}
			}
			inside := text[from:min(i, len(text))]
			if i >= len(text) && (nested || strings.ContainsAny(inside, " \t\n;|&(`") && !folder.MatchString(inside)) {
				return wordsBefore(inside, nested)
			}
			word.WriteString(inside)
		case ' ', '\t', '\r':
			end()
		case ';', '|', '&', '(', ')', '`', '\n':
			word.Reset()
			words = nil
		default:
			word.WriteByte(c)
		}
	}
	return words, word.String()
}

// runs reports whether the program behind before is a command, and not the name of a folder, a container or a test ("go
// test ./mysql -parallel 4", "docker run --name mongo"). ports says that -p behind it can be a port of its wrapper.
func runs(before string, quoted bool) (ok, ports bool) {
	words, open := wordsBefore(before[max(0, len(before)-lookBack):], !quoted)
	if option, _, found := strings.Cut(open, "="); found {
		return option == "--entrypoint", false
	}
	return runsAfter(words)
}

func runsAfter(words []string) (ok, ports bool) {
	for len(words) > 0 && (assignment.MatchString(words[0]) || slices.Contains(keywords, words[0])) {
		words = words[1:]
	}
	if len(words) == 0 || slices.Contains(runNext, words[len(words)-1]) {
		return true, false
	}
	if _, known := wrappers[path.Base(words[0])]; !known {
		return false, false
	}
	// A wrapper can run another one (sudo docker exec db mysql), so the nearest ones are asked too, each once.
	// An exec behind the first word is docker's or kubectl's, not the shell's.
	for i, tried := len(words)-1, 0; i >= 0 && tried < maxWrappers; i-- {
		if _, known := wrappers[path.Base(words[i])]; known && (i == 0 || words[i] != "exec") {
			if ok, ports := runsNext(path.Base(words[i]), words[i+1:]); ok {
				return ok, ports
			}
			tried++
		}
	}
	return false, false
}

// maxWrappers bounds the work on a long line that is prose and not a command.
const maxWrappers = 8

// runsNext reports whether the word after rest is the command that wrapper runs.
func runsNext(wrapper string, rest []string) (ok, ports bool) {
	last := ""
	if len(rest) > 0 {
		last = rest[len(rest)-1]
	}
	switch wrapper {
	case "ssh":
		own, all := ownWords(rest)
		return own <= 1 && all > 0, true // the first word is the host
	case "sudo", "doas":
		if slices.Contains([]string{"-u", "-g", "--user", "--group"}, last) {
			return false, false // a user name
		}
	case "docker", "podman", "nerdctl", "docker-compose", "podman-compose", "kubectl", "oc":
		verb := slices.IndexFunc(rest, func(w string) bool { return w == "exec" || w == "run" || w == "create" })
		if verb < 0 || strings.HasPrefix(last, "--") && !strings.Contains(last, "=") {
			return false, false // no command, or the value of --name and the like
		}
		own, all := ownWords(rest[verb+1:])
		return own <= 1 && all > 0, rest[verb] != "exec" // the first word is the container, pod or image
	}
	own, _ := ownWords(rest)
	return own <= wrappers[wrapper], false
}

// ownWords counts the words that are neither an option nor an assignment: own leaves out the ones right behind an
// option, which can be its value, and all does not.
func ownWords(words []string) (own, all int) {
	for i, w := range words {
		if strings.HasPrefix(w, "-") || assignment.MatchString(w) {
			continue
		}
		all++
		if i == 0 || !strings.HasPrefix(words[i-1], "-") {
			own++
		}
	}
	return own, all
}

type span struct{ from, to int }

func (t tool) find(text string) []span {
	var out []span
	add := func(from, to int, ports bool) {
		ports = ports && strings.ContainsRune(" \t", rune(text[max(0, from-1)]))
		if v := text[from:to]; !holdsNoSecret(v) && !(ports && port.MatchString(v)) {
			out = append(out, span{from, to})
		}
	}
	for _, re := range t.line {
		for _, m := range re.FindAllStringSubmatchIndex(text, -1) {
			add(m[2], m[3], false)
		}
	}
	if t.program == nil {
		return out
	}
	done := 0
	for _, m := range t.program.FindAllStringSubmatchIndex(text, -1) {
		start, end := m[2], m[3]
		closed := end < len(text) && (text[end] == '"' || text[end] == '\'')
		if closed {
			end++
		}
		if start < done || end >= len(text) || !strings.ContainsRune(" \t\\", rune(text[end])) {
			continue
		}
		ok, ports := runs(text[:start], closed)
		if !ok {
			continue
		}
		var stop int
		if t.once {
			stop = min(len(text), end+ownLimit)
		} else {
			stop = end + len(command.FindString(text[end:]))
			done = stop
		}
		for _, re := range t.args {
			for at := end; at < stop; {
				a := re.FindStringSubmatchIndex(text[at:stop])
				if a == nil {
					break
				}
				add(at+a[2], at+a[3], ports)
				if t.once {
					break
				}
				at += a[3]
			}
		}
	}
	return out
}

func maskTools(text string) string {
	for _, t := range tools {
		if !slices.ContainsFunc(t.names, func(name string) bool { return strings.Contains(text, name) }) {
			continue
		}
		spans := t.find(text)
		slices.SortFunc(spans, func(a, b span) int { return a.from - b.from })
		var b strings.Builder
		last := 0
		for i := 0; i < len(spans); {
			from, to := spans[i].from, spans[i].to
			for i++; i < len(spans) && spans[i].from <= to; i++ {
				to = max(to, spans[i].to)
			}
			b.WriteString(text[last:from])
			b.WriteString(Mark)
			last = to
		}
		text = b.String() + text[last:]
	}
	return text
}
