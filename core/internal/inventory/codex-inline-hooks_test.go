package inventory

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

// Codex reads the hooks of config.toml beside those of hooks.json, written in any of these ways.
func TestCodexInlineHooks(t *testing.T) {
	for name, config := range map[string]string{
		"tables": `model = "x"
[[hooks.PreToolUse]]
matcher = "Bash"
[[hooks.PreToolUse.hooks]]
type = "command"
command = "echo a"
timeout = 5
[[hooks.PreToolUse.hooks]]
type = "command"
command = 'echo b'
[[hooks.PreToolUse]]
[[hooks.PreToolUse.hooks]]
type = "command"
command = "echo c"
[features]
hooks = true
`,
		"arrays in a table": `[hooks]
PreToolUse = [
  { matcher = "Bash", hooks = [{ type = "command", command = "echo a", timeout = 5 }, { type = "command", command = "echo b" }] },
  { hooks = [{ type = "command", command = "echo c" }] },
]
`,
		"a dotted key": `hooks.PreToolUse = [{ matcher = "Bash", hooks = [{ command = "echo a", timeout = 5 }, { command = "echo b" }] }, { hooks = [{ command = "echo c" }] }]
`,
		"a table with an array key": `[[hooks.PreToolUse]]
matcher = "Bash"
hooks = [{ command = "echo a", timeout = 5 }, { command = "echo b" }]
[[hooks.PreToolUse]]
hooks = [{ command = "echo c" }]
[hooks.state."/x:pre_tool_use:0:0"]
enabled = true
trusted_hash = "sha256:0"
`,
	} {
		t.Run(name, func(t *testing.T) {
			h := newTempHome(t)
			file := h.write(".codex/config.toml", config)
			inv := Read(h.roots())
			var got []string
			for _, hook := range inv.Hooks {
				if hook.CLI != Codex || hook.File != file || hook.Removable || hook.Owner != "user" || hook.Scope != ScopeGlobal {
					t.Errorf("hook = %+v", hook)
				}
				got = append(got, hook.Event+"|"+deref(hook.Matcher)+"|"+hook.Command)
			}
			if want := []string{"PreToolUse|Bash|echo a", "PreToolUse|Bash|echo b", "PreToolUse||echo c"}; !reflect.DeepEqual(got, want) {
				t.Fatalf("hooks = %q, want %q", got, want)
			}
			if timeout := inv.Hooks[0].Timeout; timeout == nil || *timeout != 5 {
				t.Errorf("timeout = %v", timeout)
			}
			if len(inv.Problems) != 0 {
				t.Errorf("problems = %q", inv.Problems)
			}
		})
	}
}

// The same hook in both files is two hooks, and only the one in hooks.json can be removed.
func TestCodexHookInBothFiles(t *testing.T) {
	h := newTempHome(t)
	h.write(".codex/hooks.json", `{"hooks":{"PreCompact":[{"hooks":[{"type":"command","command":"echo a"}]}]}}`)
	h.write(".codex/config.toml", "[[hooks.PreCompact]]\nhooks = [{ type = \"command\", command = \"echo a\" }]\n")
	hooks := Read(h.roots()).Hooks
	if len(hooks) != 2 || hooks[0].ID == hooks[1].ID || hooks[0].Key() != hooks[1].Key() || !hooks[0].Removable || hooks[1].Removable {
		t.Errorf("hooks = %+v", hooks)
	}
	if !slices.Contains(Events()["codex"], "PreCompact") {
		t.Error("Codex has PreCompact")
	}
}

// A hook that cannot be read makes Codex's hooks not known, and no text of the file gets out (S-R3).
func TestCodexInlineHooksNotUnderstood(t *testing.T) {
	h := newTempHome(t)
	h.write(".codex/config.toml", "[[hooks.Stop]]\nhooks = [{ command = \"echo secret }]\n[hooks.PreToolUse]\n")
	snapshot, _, err := read(t.Context(), h.roots())
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Hooks) != 0 || !snapshot.unreadable.has(Codex, KindHook) {
		t.Errorf("hooks = %+v, unreadable = %v", snapshot.Hooks, snapshot.unreadable)
	}
	if len(snapshot.Problems) != 1 || !strings.Contains(snapshot.Problems[0], "could not be understood completely") || strings.Contains(snapshot.Problems[0], "secret") {
		t.Errorf("problems = %q", snapshot.Problems)
	}
}

func TestCodexInlineHooksOddFiles(t *testing.T) {
	for name, c := range map[string]struct {
		config   string
		hooks    int
		problems int
	}{
		"a byte order mark":  {"\ufeff[[hooks.Stop]]\nhooks = [{ command = \"echo a\" }]\n", 1, 0},
		"an endless timeout": {"[[hooks.Stop]]\nhooks = [{ command = \"echo a\", timeout = 1e999 }]\n", 1, 0},
		"a broken header":    {"[[hooks.Stop]\nhooks = [{ command = \"echo a\" }]\n", 0, 1},
	} {
		h := newTempHome(t)
		h.write(".codex/config.toml", c.config)
		inv := Read(h.roots())
		if len(inv.Hooks) != c.hooks || len(inv.Problems) != c.problems {
			t.Errorf("%s: hooks = %+v, problems = %q", name, inv.Hooks, inv.Problems)
		}
		if _, err := json.Marshal(inv); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
}
