package inventory

import (
	"path"
	"regexp"
	"slices"
	"strings"
	"unicode"
)

var scriptExtensions = []string{".sh", ".bash", ".zsh", ".js", ".mjs", ".cjs", ".ts", ".py", ".rb"}

// ScriptPaths are the absolute paths of the scripts a hook command runs, in order of first appearance and never nil: a
// path that is the command itself, or the script an interpreter is given. A path that is only an argument, an output file
// or a redirect target is not one: it can be missing while the hook works. others says that the command also runs
// something else (another program, a script behind "~", a variable or a relative path, or text this reader does not
// follow), so the hook may do its work with every one of the paths missing. In doubt it is true. The command is never executed (S-R4).
func ScriptPaths(command string) (paths []string, others bool) {
	s := scriptFinder{paths: []string{}}
	s.read(command, 0)
	return s.paths, s.others
}

type scriptFinder struct {
	paths  []string
	others bool
}

// word is one shell word with its quotes removed. open: it holds something only the shell can fill in.
type word struct {
	text string
	open bool
}

// maxNesting bounds `sh -c` inside `sh -c` and $(…) inside $(…).
const maxNesting = 8

func (s *scriptFinder) read(command string, depth int) {
	if depth > maxNesting {
		s.others = true
		return
	}
	r := []rune(command)
	var words []word
	var text strings.Builder
	inWord, open, redirect := false, false, false
	endWord := func() {
		if inWord && !redirect {
			words = append(words, word{text.String(), open})
		}
		if inWord {
			redirect = false
		}
		text.Reset()
		inWord, open = false, false
	}
	endCommand := func() {
		endWord()
		redirect = false
		s.command(words, depth)
		words = nil
	}
	// expansion reads what a "$" or a backquote at i starts, keeps it in the word as written, and returns its last index.
	expansion := func(i int) int {
		inWord, open = true, true
		end := i
		switch {
		case r[i] == '`':
			end = closing(r, i+1, 0, '`')
			s.read(string(r[i+1:min(end, len(r))]), depth+1)
		case i+1 < len(r) && r[i+1] == '(':
			end = closing(r, i+2, '(', ')')
			s.read(string(r[i+2:min(end, len(r))]), depth+1)
		case i+1 < len(r) && r[i+1] == '{':
			end = closing(r, i+2, '{', '}')
		}
		if end >= len(r) {
			s.others = true
			end = len(r) - 1
		}
		text.WriteString(string(r[i : end+1]))
		return end
	}
	for i := 0; i < len(r); i++ {
		switch c := r[i]; {
		case c == '\\':
			if i++; i < len(r) && r[i] != '\n' {
				inWord = true
				text.WriteRune(r[i])
			}
		case c == '\'':
			inWord = true
			end := closing(r, i+1, 0, '\'')
			text.WriteString(string(r[i+1 : min(end, len(r))]))
			i = end
		case c == '"':
			inWord = true
			for i++; i < len(r) && r[i] != '"'; i++ {
				switch {
				case r[i] == '\\' && i+1 < len(r) && strings.ContainsRune("\"\\$`\n", r[i+1]):
					if i++; r[i] != '\n' {
						text.WriteRune(r[i])
					}
				case r[i] == '$' || r[i] == '`':
					i = expansion(i)
				default:
					text.WriteRune(r[i])
				}
			}
		case c == '$' || c == '`':
			if i+1 < len(r) && r[i+1] == '\'' { // $'…' has escapes of its own
				s.others = true
			}
			i = expansion(i)
		case c == '<' || c == '>':
			// "2>" and "&>": the digits before it name a stream, they are no word.
			if inWord && strings.Trim(text.String(), "0123456789") == "" {
				text.Reset()
				inWord = false
			}
			endWord()
			if c == '<' && i+1 < len(r) && r[i+1] == '<' && (i+2 >= len(r) || r[i+2] != '<') {
				// The lines of a here-document are data, and where they end is not worth following.
				s.others = true
			}
			for i+1 < len(r) && strings.ContainsRune("<>&|", r[i+1]) {
				i++
			}
			redirect = true
		case c == '&' && i+1 < len(r) && r[i+1] == '>':
			endWord()
		case c == '\n' || strings.ContainsRune(";&|()", c):
			// A list of values, a function or a process substitution: what follows is not a command of its own.
			if c == '(' && (inWord || redirect) {
				s.others = true
			}
			endCommand()
		case unicode.IsSpace(c):
			endWord()
		case c == '#' && !inWord:
			for i+1 < len(r) && r[i+1] != '\n' {
				i++
			}
		default:
			if !inWord && c == '~' || strings.ContainsRune("*?[{", c) {
				open = true
			}
			inWord = true
			text.WriteRune(c)
		}
	}
	endCommand()
}

// closing is the index of the rune that ends what starts at i; len(r) when there is none. opening nests, 0 when it does
// not. Quoted runes do not count while nesting.
func closing(r []rune, i int, opening, end rune) int {
	depth := 1
	for ; i < len(r); i++ {
		switch {
		case r[i] == '\\' && end != '\'':
			i++
		case opening != 0 && (r[i] == '\'' || r[i] == '"'):
			i = closing(r, i+1, 0, r[i])
		case r[i] == end:
			if depth--; depth == 0 {
				return i
			}
		case opening != 0 && r[i] == opening:
			depth++
		}
	}
	return len(r)
}

var assignment = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*\+?=`)

// before are words that stand in front of the command that runs; the number is how many operands of their own they take.
var before = map[string]int{
	"if": 0, "then": 0, "elif": 0, "else": 0, "while": 0, "until": 0, "do": 0, "!": 0, "{": 0,
	"time": 0, "exec": 0, "command": 0, "builtin": 0, "nohup": 0, "sudo": 0, "env": 0, "nice": 0, "xargs": 0,
	"npx": 0, "bunx": 0, "timeout": 1, "gtimeout": 1,
}

// quiet are the words of a command that only tests or prepares: a hook whose scripts are all gone does no work with these
// alone. What prints is not one, because an agent reads a hook's output, and neither is `exit 2`, which blocks.
var quiet = []string{"cd", "[", "test", "true", "false", ":", "set", "export", "sleep", "for", "fi", "done", "}"}

// interpreters run the script file they are given. code are the options after which there is none (`-c <text>`), as short
// letters and long names; values are the options whose value is a word of its own.
type interpreter struct {
	code   []string
	values []string
	shell  bool // the word after -c is a shell command
}

var (
	shell  = interpreter{code: []string{"c"}, values: []string{"-O", "+O", "--rcfile", "--init-file"}, shell: true}
	source = interpreter{}
	node   = interpreter{
		code:   []string{"e", "p", "--eval", "--print"},
		values: []string{"-r", "--require", "--import", "--loader", "--experimental-loader", "--env-file", "-C", "--conditions", "--config", "-c", "--tsconfig", "--preload", "-P", "--project"},
	}
	python = interpreter{code: []string{"c", "m"}, values: []string{"-W", "-X"}}
	ruby   = interpreter{code: []string{"e"}, values: []string{"-I", "-r", "-C"}}
)

var interpreters = map[string]interpreter{
	"sh": shell, "bash": shell, "zsh": shell, "dash": shell, "ksh": shell, ".": source, "source": source,
	"node": node, "nodejs": node, "bun": node, "deno": node, "tsx": node, "ts-node": node, "ruby": ruby,
}

func interpreterOf(name string) (interpreter, bool) {
	if version := strings.TrimPrefix(name, "python"); version != name && strings.Trim(version, "0123456789.") == "" {
		return python, true
	}
	i, ok := interpreters[name]
	return i, ok
}

// command looks at one simple command: its words up to a separator.
func (s *scriptFinder) command(words []word, depth int) {
	i := 0
	for i < len(words) {
		name := path.Base(words[i].text)
		operands, skip := before[name]
		switch {
		case assignment.MatchString(words[i].text):
			i++
		case skip:
			for i++; i < len(words) && strings.HasPrefix(words[i].text, "-"); i++ {
				// Its value could be the next word.
				if words[i].text != "-y" && words[i].text != "--yes" {
					s.others = true
				}
			}
			i += operands
		case name == "eval":
			var text []string
			for _, w := range words[i+1:] {
				text = append(text, w.text)
			}
			s.read(strings.Join(text, " "), depth+1)
			return
		case name == "uv" && i+1 < len(words) && words[i+1].text == "run":
			i += 2
		default:
			if in, ok := interpreterOf(name); ok {
				s.operand(in, words[i+1:], depth)
			} else if name == "exit" || name == "return" {
				s.others = s.others || i+1 < len(words) && words[i+1].text != "0"
			} else if !slices.Contains(quiet, words[i].text) {
				s.add(words[i])
			}
			return
		}
	}
}

// operand finds the script among the words after an interpreter.
func (s *scriptFinder) operand(in interpreter, words []word, depth int) {
	for i := 0; i < len(words); i++ {
		w := words[i].text
		switch {
		case w == "--":
			if i+1 < len(words) {
				s.add(words[i+1])
				return
			}
		case slices.Contains(in.values, w):
			i++
			// Node runs the file of --require or --import too.
			s.others = s.others || !in.shell
		case len(w) > 1 && (w[0] == '-' || w[0] == '+'):
			switch {
			case in.runsText(w):
				if in.shell && i+1 < len(words) {
					s.read(words[i+1].text, depth+1)
				} else {
					s.others = true
				}
				return
			case strings.HasPrefix(w, "--"):
				// The value of an option not listed could be the next word.
				if !strings.Contains(w, "=") && !strings.HasPrefix(w, "--no-") && !strings.HasPrefix(w, "--experimental-") {
					s.others = true
				}
			case in.shell && strings.Contains(w, "s"): // the script comes from the input
				s.others = true
				return
			case in.shell && strings.HasSuffix(w, "o"): // -euo pipefail
				i++
			}
		case w == "run": // bun run, deno run
		default:
			s.add(words[i])
			return
		}
	}
	s.others = true
}

// runsText: the option, or one of the short options written together (-lc), makes the interpreter run text and no file.
func (in interpreter) runsText(option string) bool {
	if strings.HasPrefix(option, "--") {
		name, _, _ := strings.Cut(option, "=")
		return slices.Contains(in.code, name)
	}
	return slices.ContainsFunc(in.code, func(c string) bool { return len(c) == 1 && strings.Contains(option[1:], c) })
}

// add takes w as what runs: a script Winch can look for, or something else.
func (s *scriptFinder) add(w word) {
	if w.open || !path.IsAbs(w.text) || !slices.Contains(scriptExtensions, path.Ext(w.text)) {
		s.others = true
	} else if !slices.Contains(s.paths, w.text) {
		s.paths = append(s.paths, w.text)
	}
}
