package activity

import (
	"regexp"
	"sort"
	"strings"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/hashes"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/redact"
	"winch.spacevibe.dev/core/internal/textjs"
)

// The whole command behind a row of the failure list. The report carries only a title: without a leading cd and line
// breaks, and cut. The whole text is given out on request, for one row, so the report that is polled stays small.

// maxCommandBytes is the longest command that is kept to be copied.
const maxCommandBytes = 64 << 10

const (
	commandNotKept = "Winch cannot copy that command: it is longer than 64 KB, or its log does not hold it as one shell command."
	// commandUnsure is the refusal of a command that redact reads differently with and without its line breaks.
	commandUnsure = "Winch cannot tell for sure which part of that command is a password, so it was not copied."
)

// CommandText is a whole command, line breaks and a leading cd included.
type CommandText struct {
	Command string `json:"command"`
	// Masked says that Command differs from what ran: a credential in it was replaced by redact.Mark.
	Masked bool `json:"masked"`
}

// commandText masks a raw command. The copy must never hold a credential the screen hides, and redact takes a line break for
// the end of a command, so a text that shows something its one-line form, which the list shows, hides is refused. It is
// refused too where only the one-line form is wrong ("docker login" above "mkdir -p x"): the two cannot be told apart.
func commandText(raw string) (CommandText, error) {
	if raw == "" || len(raw) > maxCommandBytes {
		return CommandText{}, coreerr.NewStatus(commandNotKept, coreerr.StatusConflict)
	}
	text := redact.Command(raw)
	listed := redact.Command(textjs.Collapse(raw))
	for _, shown := range strings.Split(textjs.Collapse(text), redact.Mark) {
		at := strings.Index(listed, shown)
		if at < 0 {
			return CommandText{}, coreerr.NewStatus(commandUnsure, coreerr.StatusConflict)
		}
		listed = listed[at+len(shown):]
	}
	return CommandText{Command: text, Masked: text != raw}, nil
}

// lastCommand is the raw command of the latest failure with this key in the logs of the last Read. Runs can share a key
// and differ in their cd, their line breaks or behind the 400 characters the key is made from.
func (e *Engine) lastCommand(cli CLI, kind FailureKind, key string) (raw string, found bool) {
	e.mu.Lock()
	defer e.mu.Unlock()
	paths := make([]string, 0, len(e.cache))
	for path := range e.cache {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	lastAt := -1.0
	take := func(at float64, command string) {
		if at >= lastAt {
			raw, found, lastAt = command, true, at
		}
	}
	for _, path := range paths {
		st := e.cache[path].state
		if st.cli != cli {
			continue
		}
		if kind == KindHook {
			for _, h := range st.hookFailures {
				if hashes.HookHash(h.event, h.command) == key {
					take(h.at, h.command)
				}
			}
			continue
		}
		for _, f := range st.failures {
			if f.key == key {
				take(f.at, f.full)
			}
		}
	}
	return raw, found
}

// shellProgram is a shell by its name or path.
var shellProgram = regexp.MustCompile(`(?:^|/)(?:ba|z|da|k|fi)?sh$`)

// scriptOf is the script of a command that Codex logs as a list: `/bin/zsh -lc <script>`, or one string alone. Any other
// list gives "", because joining its arguments would need quotes that redact does not read through.
func scriptOf(args []ojson.Value) string {
	word := func(i int) string { s, _ := present(args[i]).str(); return s }
	switch {
	case len(args) == 1:
		return word(0)
	case len(args) == 3 && shellProgram.MatchString(word(0)) && (word(1) == "-c" || word(1) == "-lc"):
		return word(2)
	}
	return ""
}
