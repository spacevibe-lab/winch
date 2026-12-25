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
	commandTooLong = "That command is longer than 64 KB, so Winch does not copy it."
	// commandNotMasked is the refusal of a command whose line breaks hide a credential from redact.
	commandNotMasked = "Winch could not hide every password in that command, so it was not copied."
)

// CommandText is a whole command, line breaks and a leading cd included.
type CommandText struct {
	Command string `json:"command"`
	// Masked says that Command differs from what ran: a credential in it was replaced by redact.Mark.
	Masked bool `json:"masked"`
}

// commandText masks a raw command. A command that hides less than its one-line form, which the list shows, is refused:
// the copy must never hold a credential the screen hides.
func commandText(raw string) (CommandText, error) {
	if raw == "" || len(raw) > maxCommandBytes {
		return CommandText{}, coreerr.NewStatus(commandTooLong, coreerr.StatusConflict)
	}
	text := redact.Command(raw)
	if strings.Count(text, redact.Mark) < strings.Count(redact.Command(textjs.Collapse(raw)), redact.Mark) {
		return CommandText{}, coreerr.NewStatus(commandNotMasked, coreerr.StatusConflict)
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

var (
	shellFlag = regexp.MustCompile(`^-[a-z]*c$`)
	plainArg  = regexp.MustCompile(`^[A-Za-z0-9_@%+=:,./-]+$`)
)

// commandOfArgs is the command line of an argument list: the script of `bash -lc <script>`, else every argument, quoted
// where a shell needs it.
func commandOfArgs(args []ojson.Value) string {
	words := make([]string, len(args))
	for i, a := range args {
		words[i], _ = present(a).str()
	}
	if len(words) == 1 || len(words) == 3 && shellFlag.MatchString(words[1]) {
		return words[len(words)-1]
	}
	for i, w := range words {
		if !plainArg.MatchString(w) {
			words[i] = "'" + strings.ReplaceAll(w, "'", `'\''`) + "'"
		}
	}
	return strings.Join(words, " ")
}
