package inventory

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/usage"
)

// offOf is "<why> <file>[ runsIn …]" by command, the home folder left out; "" for a hook that runs.
func offOf(h tempHome) map[string]string {
	h.t.Helper()
	out := map[string]string{}
	for _, hook := range BuildLoadoutRows(Read(h.roots()), usage.Scanning, mustTime(h.t, "2026-11-02T00:00:00Z")).Hooks {
		text := ""
		if hook.Off != nil {
			text = strings.TrimSpace(fmt.Sprint(hook.Off.Why, " ", hook.Off.File, " ", strings.Join(hook.Off.RunsIn, " ")))
		}
		out[strings.TrimPrefix(hook.Command, "echo ")] = strings.ReplaceAll(text, h.root+"/", "")
	}
	return out
}

func TestClaudeHooksTurnedOff(t *testing.T) {
	disable := func(hooks, value string) string { return `{"disableAllHooks": ` + value + `, ` + hooks[1:] }
	for _, c := range []struct {
		name, global, project, local string
		want                         map[string]string
	}{
		{"nothing says so", echo("g"), echo("p"), `{}`, map[string]string{"g": "", "p": ""}},
		{"the global file", disable(echo("g"), "true"), echo("p"), `{}`, map[string]string{"g": "all .claude/settings.json", "p": "all .claude/settings.json"}},
		{"a project turns them on again", disable(echo("g"), "true"), disable(echo("p"), "false"), `{}`, map[string]string{"g": "all .claude/settings.json work/a", "p": ""}},
		{"a project only", echo("g"), disable(echo("p"), "true"), `{}`, map[string]string{"g": "", "p": "all work/a/.claude/settings.json"}},
		{"the local file wins", echo("g"), disable(echo("p"), "true"), disable(echo("l"), "false"), map[string]string{"g": "", "p": "", "l": ""}},
		{"a nearer file that cannot be read may turn them on", disable(echo("g"), "true"), echo("p"), `{broken`, map[string]string{"g": "all .claude/settings.json", "p": ""}},
		{"not a boolean", disable(echo("g"), `"true"`), echo("p"), `{}`, map[string]string{"g": "", "p": ""}},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := newTempHome(t)
			h.write(".claude/settings.json", c.global)
			h.write("work/a/.claude/settings.json", c.project)
			h.write("work/a/.claude/settings.local.json", c.local)
			h.write(".claude/projects/-enc-a/s1.jsonl", `{"type":"user","cwd":"`+h.path("work/a")+`"}`+"\n")
			if got := offOf(h); !reflect.DeepEqual(got, c.want) {
				t.Errorf("off = %q, want %q", got, c.want)
			}
		})
	}
}

func TestCodexHooksTurnedOff(t *testing.T) {
	const reviewed = "trusted_hash = \"sha256:0\"\n"
	state := func(key, text string) string { return "[hooks.state.\"" + key + "\"]\n" + text }
	// Two groups: a and b stand in the first, a prompt hook, which is not listed, and c in the second.
	const file = `{"hooks": {"PreToolUse": [
		{"matcher": "Bash", "hooks": [{"type": "command", "command": "echo a"}, {"type": "command", "command": "echo b"}]},
		{"hooks": [{"type": "prompt", "prompt": "x"}, {"type": "command", "command": "echo c"}]}]}}`
	const untrusted, all = "untrusted .codex/config.toml", "all .codex/config.toml"
	for _, c := range []struct {
		name   string
		config func(key string) string
		want   map[string]string
	}{
		{"no review yet", func(string) string { return "" }, map[string]string{"a": untrusted, "b": untrusted, "c": untrusted}},
		{"by place", func(key string) string {
			return state(key+":0:0", reviewed) + state(key+":0:1", "enabled = false\n"+reviewed) + state(key+":1:1", "enabled = true\n"+reviewed)
		}, map[string]string{"a": "", "b": "hook .codex/config.toml", "c": ""}},
		{"switched on is not reviewed", func(key string) string { return state(key+":0:0", "enabled = true\n") }, map[string]string{"a": untrusted, "b": untrusted, "c": untrusted}},
		{"all of them", func(key string) string { return "[features]\nhooks = false\n" + state(key+":0:0", reviewed) }, map[string]string{"a": all, "b": all, "c": all}},
		{"the old name", func(string) string { return "[features]\ncodex_hooks = false\n" }, map[string]string{"a": all, "b": all, "c": all}},
		{"a config that was not read whole says nothing", func(string) string { return "[broken\n" }, map[string]string{"a": "", "b": "", "c": ""}},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := newTempHome(t)
			h.write(".codex/config.toml", c.config(h.write(".codex/hooks.json", file)+":pre_tool_use"))
			if got := offOf(h); !reflect.DeepEqual(got, c.want) {
				t.Errorf("off = %q, want %q", got, c.want)
			}
		})
	}
}

func TestCodexHooksTurnedOffInOtherFiles(t *testing.T) {
	const reviewed = "trusted_hash = \"sha256:0\"\n"
	h := newTempHome(t)
	inline := h.path(".codex/config.toml")
	project := h.write("p/a/.codex/hooks.json", echo("project"))
	h.write("p/off/.codex/hooks.json", echo("project-off"))
	h.write("p/off/.codex/config.toml", "[features]\nhooks = false\n")
	h.write(".codex/plugins/cache/market/tool/1.0.0/.codex-plugin/plugin.json", `{"hooks": "./h.json"}`)
	h.write(".codex/plugins/cache/market/tool/1.0.0/h.json", echo("plugin"))
	h.write(".codex/plugins/cache/market/new/1.0.0/.codex-plugin/plugin.json", `{}`)
	h.write(".codex/plugins/cache/market/new/1.0.0/hooks/hooks.json", echo("plugin-new"))
	h.write(".codex/plugins/cache/market/inline/1.0.0/.codex-plugin/plugin.json", `{"hooks": `+echo("plugin-inline")+`}`)
	h.write(".codex/config.toml", inlineEcho("inline")+trust(h, "p/a", "trusted")+trust(h, "p/off", "trusted")+
		"[plugins.\"tool@market\"]\n[plugins.\"new@market\"]\n[plugins.\"inline@market\"]\n"+
		"[hooks.state.\""+inline+":stop:0:0\"]\n"+reviewed+"[hooks.state.\""+project+":stop:0:0\"]\n"+reviewed+"[hooks.state.\"tool@market:h.json:stop:0:0\"]\n"+reviewed)
	want := map[string]string{
		"inline": "", "project": "", "plugin": "", "project-off": "all p/off/.codex/config.toml",
		"plugin-new":    "untrusted .codex/config.toml",
		"plugin-inline": "", // what Codex calls it is not known, so nothing is said
	}
	if got := offOf(h); !reflect.DeepEqual(got, want) {
		t.Errorf("off = %q, want %q", got, want)
	}
}

// Codex keeps a review by the place of the hook, so the hooks behind one that was removed lose theirs.
func TestCodexHookThatTookThePlaceOfAnother(t *testing.T) {
	// The hash Codex 0.133 made of this hook: https://docs.rs/crate/sidekick/0.7.0/source/src/codex_trust.rs
	const golden = "sha256:273d8f0f9cac71688dd7a0c3fd472fcfd010dfbb17758a4eb43b8b0777cff6ea"
	hashOf := func(command string) string {
		return codexHookHash(Hook{Event: "UserPromptSubmit", Command: command}, ojson.Value{})
	}
	if got := hashOf("sidekick hook"); got != golden {
		t.Fatalf("hash = %s", got)
	}
	h := newTempHome(t)
	link := h.write("dotfiles/hooks.json", `{"hooks": {"UserPromptSubmit": [{"hooks": [
		{"type": "command", "command": "echo b"}, {"type": "command", "command": "echo c"}, {"type": "command", "command": "echo edited"}, {"type": "command", "command": "echo d"}]}]}}`)
	h.write("codex/keep", "")
	for from, to := range map[string]string{h.path(".codex"): h.path("codex"), h.path("codex/hooks.json"): link} {
		if err := os.Symlink(to, from); err != nil {
			t.Fatal(err)
		}
	}
	// a stood first when the hooks were reviewed.
	config := ""
	for i, hash := range []string{hashOf("echo a"), hashOf("echo b"), hashOf("echo before"), hashOf("echo d")} {
		config += fmt.Sprintf("[hooks.state.\"%s:user_prompt_submit:0:%d\"]\ntrusted_hash = \"%s\"\n", h.path("codex/hooks.json"), i, hash)
	}
	h.write("codex/config.toml", config)
	// c is reviewed nowhere under its own hash, which an edit would look like too, so nothing is said of it.
	want := map[string]string{"b": "untrusted .codex/config.toml", "c": "", "edited": "", "d": ""}
	if got := offOf(h); !reflect.DeepEqual(got, want) {
		t.Errorf("off = %q, want %q", got, want)
	}
}

// The wire says what a hook's text would not show; the item keeps the raw text.
func TestHookTextThatHidesSomething(t *testing.T) {
	const raw = ": \u2067lint-ok.sh #\u2069; TOKEN=\"abc $(evil)\" x"
	h := newTempHome(t)
	h.write(".claude/settings.json", hookConfig("Stop", raw))
	inv := Read(h.roots())
	if inv.Hooks[0].Command != raw || inv.Hooks[0].Hash != hookHashOf("Stop", raw) {
		t.Fatalf("hook = %+v", inv.Hooks[0])
	}
	data, err := json.Marshal(inv.Hooks[0])
	if err != nil {
		t.Fatal(err)
	}
	var wire struct {
		Command string
		Hides   []string
	}
	if err := json.Unmarshal(data, &wire); err != nil {
		t.Fatal(err)
	}
	if want := ": ⟨U+2067⟩lint-ok.sh #⟨U+2069⟩; TOKEN=•••⟨…⟩ x"; wire.Command != want || !reflect.DeepEqual(wire.Hides, []string{"code", "chars"}) {
		t.Errorf("wire = %+v, want %q", wire, want)
	}
}
