package mcp

import (
	"path"
	"regexp"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/redact"
)

// What the shell may see of a command and an address. Only parts known to be harmless by where they stand are shown: the
// program, the package, image or script it runs, the host. Everything else is counted or left out, because a secret can
// have any shape (MS4).

var (
	reference   = `\$\{[A-Za-z_][A-Za-z0-9_]*\}`
	programName = regexp.MustCompile(`^(?:` + reference + `|[A-Za-z0-9_.~+@/-])+$`)
	packageName = regexp.MustCompile(`^(?:@[a-z0-9~-][a-z0-9._~-]*/)?[a-z0-9~][a-zA-Z0-9._~-]*(?:(?:@|==)[A-Za-z0-9^~.*-]+)?$`)
	imageName   = regexp.MustCompile(`^[a-z0-9][a-z0-9.-]*(?::[0-9]+/)?[a-z0-9._/-]*(?::[A-Za-z0-9._-]+)?$`)
	moduleName  = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_.]*$`)
	scriptName  = regexp.MustCompile(`^(?:` + reference + `|[^\s=?#:;&|<>'"$` + "`" + `\\])+\.(?:[cm]?[jt]s|py|rb|sh|php|jar)$`)
	plainName   = regexp.MustCompile(`^[A-Za-z0-9_.-]+$`)
	hostName    = regexp.MustCompile(`^(?:\[[0-9A-Fa-f:]+\]|(?:` + reference + `|[A-Za-z0-9.-])+)(?::(?:[0-9]+|` + reference + `))?$`)
	pathWord    = regexp.MustCompile(`^(?:|mcp|sse|api|http|stream|messages?|servers?|v[0-9]{1,2}|` + reference + `)$`)
	leadingRef  = regexp.MustCompile(`^` + reference)
	capitals    = regexp.MustCompile(`^[A-Z_][A-Z0-9_]*$`)
	hexOnly     = regexp.MustCompile(`^[0-9a-fA-F]{16,}$`)
	python      = regexp.MustCompile(`^python[0-9.]*$`)
)

// harmless says that a name in a telling place is not a key someone pasted there.
func harmless(name string) bool {
	return redact.Command(name) == name && !slices.ContainsFunc(strings.FieldsFunc(name, func(r rune) bool { return strings.ContainsRune("/@:", r) }), keyLike)
}

// shownVariable is the environment variable a value is read from; text that is not surely such a name is masked.
func shownVariable(name string) string {
	if capitals.MatchString(name) && harmless(name) {
		return name
	}
	return redact.Mark
}

// shownName is the name of a setting, variable or header; a key in its place is masked.
func shownName(name string) string {
	if plainName.MatchString(name) && harmless(name) {
		return name
	}
	return redact.Mark
}

// runner says how a program names what it runs.
type runner struct {
	words  []string // words before the name that carry no value
	valued []string // flags whose value is the next word
	is     func(word string) bool
}

func isPackage(word string) bool { return packageName.MatchString(word) && harmless(word) }
func isImage(word string) bool   { return imageName.MatchString(word) && harmless(word) }
func isScript(word string) bool {
	return scriptName.MatchString(word) && redact.Command(word) == word
}

func runnerOf(program string) (runner, bool) {
	either := func(word string) bool { return isScript(word) || isPackage(word) }
	switch name := strings.TrimSuffix(path.Base(program), ".exe"); name {
	case "npx", "bunx", "pnpx":
		return runner{words: []string{"-y", "--yes", "-q", "--quiet", "--bun"}, is: isPackage}, true
	case "npm":
		return runner{words: []string{"exec", "x", "-y", "--yes", "--"}, is: isPackage}, true
	case "pnpm", "yarn":
		return runner{words: []string{"dlx", "exec"}, is: isPackage}, true
	case "bun":
		return runner{words: []string{"x", "run"}, is: either}, true
	case "uvx", "pipx":
		return runner{words: []string{"run", "-q", "--quiet"}, is: isPackage}, true
	case "uv":
		return runner{words: []string{"tool", "run", "-q", "--quiet"}, is: either}, true
	case "node", "tsx", "ts-node", "ruby", "php":
		return runner{words: []string{"--no-warnings", "--experimental-strip-types"}, is: isScript}, true
	case "java":
		return runner{words: []string{"-jar"}, is: isScript}, true
	case "deno":
		return runner{words: []string{"run", "-A", "--allow-all"}, is: isScript}, true
	case "docker", "podman":
		return runner{words: []string{"run", "-i", "-t", "-it", "--interactive", "--rm", "--init"}, is: isImage,
			valued: []string{"-e", "--env", "--env-file", "-v", "--volume", "--mount", "--network", "--name", "-p", "--publish", "-u", "--user"}}, true
	default:
		return runner{words: []string{"-u"}, is: isScript}, python.MatchString(name)
	}
}

func shownProgram(program string) bool {
	return programName.MatchString(program) && redact.Command(program) == program && (strings.Contains(program, "/") || harmless(program))
}

// showCommand is the start of a command that may be seen, and how many of its arguments are not in it.
func showCommand(words []string) (shown string, hidden int) {
	program, args := words[0], words[1:]
	if strings.ContainsAny(program, " \t\r\n") && !(strings.HasPrefix(program, "/") && fsx.PathPresence(program) == fsx.Present) {
		// A whole command line where only the program belongs. What args continue is cut off here, so none of them shows.
		line := append(strings.Fields(program), "")
		if program = line[0]; !shownProgram(program) {
			program = redact.Mark
		}
		return program, max(len(line)-2, 1) + len(args)
	} else if strings.Contains(program, " ") {
		return program, len(args)
	}
	if !shownProgram(program) {
		return redact.Mark, len(args)
	}
	out := []string{program}
	hidden = len(args)
	r, known := runnerOf(program)
	if !known {
		return program, hidden
	}
	for i := 0; i < len(args); i++ {
		word := args[i]
		switch {
		case slices.Contains(r.words, word):
			out = append(out, word)
			hidden--
		case word == "-m" && python.MatchString(path.Base(program)) && i+1 < len(args) && moduleName.MatchString(args[i+1]) && harmless(args[i+1]):
			return strings.Join(append(out, word, args[i+1]), " "), hidden - 2
		case slices.Contains(r.valued, word):
			i++
		case len(r.valued) > 0 && strings.HasPrefix(word, "--") && strings.Contains(word, "="):
		case r.is(word):
			return strings.Join(append(out, word), " "), hidden - 1
		default:
			// An unknown flag can take the next word as its value, so nothing after it is known.
			return strings.Join(out, " "), hidden
		}
	}
	return strings.Join(out, " "), hidden
}

// showURL is the scheme, the host and a path of well-known words. hidden is true when the address holds more.
func showURL(address string) (shown, host string, hidden bool) {
	scheme, rest, ok := strings.Cut(address, "://")
	switch {
	case leadingRef.MatchString(address): // ${BASE}/mcp
		scheme, rest = "", address
	case ok && slices.Contains([]string{"http", "https", "ws", "wss"}, strings.ToLower(scheme)):
		scheme += "://"
	default:
		return redact.Mark, "", true
	}
	tail := ""
	if at := strings.IndexAny(rest, `/?#;\`); at >= 0 {
		rest, tail = rest[:at], rest[at:]
	}
	// "@" after the host can mean that what looks like the host is a user and the start of a password. A path word that
	// starts with it, as in https://server.example/@scope/mcp, cannot when no ":" or "@" came before.
	if strings.Contains(strings.ReplaceAll(tail, "/@", "/"), "@") || (strings.Contains(tail, "@") && (strings.ContainsAny(rest, ":@") || !strings.Contains(rest, "."))) {
		return scheme + redact.Mark, "", true
	}
	if at := strings.LastIndex(rest, "@"); at >= 0 {
		rest, hidden = rest[at+1:], true
	}
	if !hostName.MatchString(rest) || redact.Command(rest) != rest || redact.Command("https://"+rest+"/") != "https://"+rest+"/" {
		return scheme + redact.Mark, "", true
	}
	labels := strings.Split(rest, ".")
	for i, label := range labels {
		if keyLike(label) {
			labels[i], hidden = redact.Mark, true
		}
	}
	host = strings.Join(labels, ".")
	folders := tail
	if at := strings.IndexAny(tail, `?#;\`); at >= 0 {
		folders, hidden = tail[:at], true
	}
	if slices.ContainsFunc(strings.Split(folders, "/"), func(word string) bool { return !pathWord.MatchString(word) }) {
		folders, hidden = "/…", true
	}
	return scheme + host + folders, host, hidden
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
