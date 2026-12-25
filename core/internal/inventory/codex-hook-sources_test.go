package inventory

import (
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/usage"
)

func echo(name string) string { return hookConfig("Stop", "echo "+name) }

func inlineEcho(name string) string {
	return "[[hooks.Stop]]\nhooks = [{ type = \"command\", command = \"echo " + name + "\" }]\n"
}

// codexHooks is "<owner>|<project>|<command>" of every Codex hook, sorted, with the home folder left out.
func codexHooks(h tempHome, inv Snapshot) []string {
	var out []string
	for _, hook := range inv.Hooks {
		if hook.CLI == Codex {
			out = append(out, hook.Owner+"|"+strings.TrimPrefix(deref(hook.Project), h.root+"/")+"|"+hook.Command)
		}
	}
	slices.Sort(out)
	return out
}

func trust(h tempHome, rel, level string) string {
	return "[projects.\"" + h.path(rel) + "\"]\ntrust_level = \"" + level + "\"\n"
}

// Codex runs the hooks of a project's .codex folder only when config.toml trusts the project.
func TestCodexProjectHooks(t *testing.T) {
	h := newTempHome(t)
	h.write(".codex/config.toml", inlineEcho("global")+trust(h, "p/good", "trusted")+trust(h, "p/bad", "untrusted")+trust(h, "p/none", "trusted")+
		"[projects]\n\""+h.path("p/inline")+"\" = { trust_level = \"trusted\" }\n"+trust(h, "", "trusted"))
	json := h.write("p/good/.codex/hooks.json", echo("json"))
	toml := h.write("p/good/.codex/config.toml", inlineEcho("toml"))
	h.write("p/bad/.codex/hooks.json", echo("bad"))
	h.write("p/none/README.md", "")
	h.write("p/inline/.codex/hooks.json", echo("inline"))
	inv := Read(h.roots())
	want := []string{"user|p/good|echo json", "user|p/good|echo toml", "user|p/inline|echo inline", "user||echo global"}
	if got := codexHooks(h, inv); !reflect.DeepEqual(got, want) {
		t.Fatalf("hooks = %q, want %q", got, want)
	}
	for command, file := range map[string]string{"echo json": json, "echo toml": toml} {
		if hook := hookByCommand(inv, command); hook.File != file || hook.Removable || hook.Scope != ScopeProject {
			t.Errorf("hook = %+v", hook)
		}
	}
	if len(inv.Problems) != 0 {
		t.Errorf("problems = %q", inv.Problems)
	}
	rows := BuildLoadoutRows(inv, usage.Scanning, mustTime(t, "2026-11-02T00:00:00Z"))
	if hook := hookByCommand(Snapshot{Hooks: rows.Hooks}, "echo json"); hook.CLICells["codex"].State != CLICellUnmeasurable || hook.CLICells["claude"].State != CLICellMissing {
		t.Errorf("cells = %+v", hook.CLICells)
	}
}

// A linked worktree runs the hooks of the main checkout, which is one project however many worktrees are trusted.
func TestCodexProjectHooksOfAWorktree(t *testing.T) {
	h := newTempHome(t)
	h.write(".codex/config.toml", trust(h, "wt/a", "trusted")+trust(h, "wt/b", "trusted"))
	h.write("main/.codex/hooks.json", echo("main"))
	for name, target := range map[string]string{"a": h.path("main"), "b": "../../main"} {
		h.write("wt/"+name+"/.git", "gitdir: "+target+"/.git/worktrees/"+name+"\n")
		h.write("main/.git/worktrees/"+name+"/gitdir", h.path("wt/"+name+"/.git")+"\n")
		h.write("wt/"+name+"/.codex/hooks.json", echo("worktree"))
	}
	if got, want := codexHooks(h, Read(h.roots())), []string{"user|main|echo main"}; !reflect.DeepEqual(got, want) {
		t.Errorf("hooks = %q, want %q", got, want)
	}
}

// A folder below the top of a worktree stands for the same folder of the main checkout. A .git file the main checkout does not
// name back is no worktree, so the project keeps its own hooks.
func TestCodexProjectHooksBelowAndBesideAWorktree(t *testing.T) {
	h := newTempHome(t)
	h.write(".codex/config.toml", trust(h, "wt/sub", "trusted")+trust(h, "forged", "trusted"))
	h.write("wt/.git", "gitdir: "+h.path("main/.git/worktrees/wt"))
	h.write("main/.git/worktrees/wt/gitdir", h.path("wt/.git"))
	h.write("wt/sub/.codex/hooks.json", echo("worktree"))
	h.write("main/sub/.codex/hooks.json", echo("sub"))
	h.write("main/.codex/hooks.json", echo("main"))
	h.write("forged/.git", "gitdir: "+h.path("main/.git/worktrees/gone"))
	h.write("forged/.codex/hooks.json", echo("own"))
	if got, want := codexHooks(h, Read(h.roots())), []string{"user|forged|echo own", "user|main/sub|echo sub"}; !reflect.DeepEqual(got, want) {
		t.Errorf("hooks = %q, want %q", got, want)
	}
}

// A hooks.json written for Claude Code: Codex passes over an event it lacks, and refuses the file for what it does not know.
func TestCodexHookFilesWrittenForClaude(t *testing.T) {
	const good = `"Stop": [{"hooks": [{"type": "command", "command": "echo a"}]}]`
	for text, want := range map[string]struct {
		hooks int
		why   string
	}{
		`{"hooks": {` + good + `, "Notification": [{"hooks": [{"type": "http", "command": "echo b"}, {"type": "prompt"}]}]}}`: {1, ""},
		`{"hooks": {` + good + `, "PreToolUse": [{"hooks": [{"type": "command"}]}]}}`:                                         {0, "not written the way"},
		`{"hooks": {` + good + `, "PreToolUse": [{"hooks": [{"type": "command", "command": "echo b", "timeout": 1.5}]}]}}`:    {0, "not written the way"},
		`{"hooks": {` + good + `, "PreToolUse": [{"matcher": 5}]}}`:                                                           {0, "not written the way"},
		`{"hooks": {` + good + `, "PreToolUse": {"hooks": []}}}`:                                                              {0, "not written the way"},
		`{"$schema": "x", "hooks": {` + good + `}}`:                                                                           {0, "a key other than"},
		`{"hooks": {` + good + `, "PreToolUse": [{"hooks": [{"type": "http", "url": "u"}]}]}}`:                                {0, "a type Codex does not know"},
	} {
		h := newTempHome(t)
		h.write(".codex/config.toml", trust(h, "p", "trusted"))
		h.write("p/.codex/hooks.json", text)
		inv := Read(h.roots())
		if len(inv.Hooks) != want.hooks || (want.why == "") != (len(inv.Problems) == 0) || want.why != "" && !strings.Contains(inv.Problems[0], want.why) {
			t.Errorf("%s: %d hooks, problems %q", text, len(inv.Hooks), inv.Problems)
		}
	}
}

// A project file that cannot be used says so, and leaves the user-level hooks known.
func TestCodexProjectHooksThatCannotBeRead(t *testing.T) {
	h := newTempHome(t)
	h.write(".codex/config.toml", trust(h, "p", "trusted"))
	file := h.write("p/.codex/hooks.json", "{")
	inv := Read(h.roots())
	if want := []string{file + " is not valid JSON, so its hooks cannot be shown."}; !reflect.DeepEqual(inv.Problems, want) {
		t.Errorf("problems = %q, want %q", inv.Problems, want)
	}
	if inv.unreadable.has(Codex, KindHook) {
		t.Error("a project file made the user-level hooks unknown")
	}
}

func TestCodexPluginHooks(t *testing.T) {
	const cache = ".codex/plugins/cache/market/tool/"
	const agentFormat = `"$schema": "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json", "name": "tool"`
	for _, c := range []struct {
		name  string
		files map[string]string
		want  []string
	}{
		{"the default file", map[string]string{"1.0.0/.codex-plugin/plugin.json": `{}`, "1.0.0/hooks/hooks.json": echo("a")}, []string{"a"}},
		{"a manifest for Claude Code", map[string]string{"1.0.0/.claude-plugin/plugin.json": `{}`, "1.0.0/hooks/hooks.json": echo("a")}, []string{"a"}},
		{"no manifest", map[string]string{"1.0.0/hooks/hooks.json": echo("a")}, nil},
		{"named files", map[string]string{
			"1.0.0/.codex-plugin/plugin.json": `{"hooks": ["./x.json", "./y.json", "./x.json"]}`,
			"1.0.0/x.json":                    echo("x"), "1.0.0/y.json": echo("y"), "1.0.0/hooks/hooks.json": echo("a"),
		}, []string{"x", "y"}},
		{"a path outside the plugin", map[string]string{
			"1.0.0/.codex-plugin/plugin.json": `{"hooks": "./../x.json"}`, "x.json": echo("x"), "1.0.0/hooks/hooks.json": echo("a"),
		}, []string{"a"}},
		{"events without the inner object", map[string]string{"1.0.0/.codex-plugin/plugin.json": echo("a"), "1.0.0/hooks/hooks.json": echo("b")}, []string{"b"}},
		{"a list of two sorts", map[string]string{
			"1.0.0/.codex-plugin/plugin.json": `{"hooks": ["./x.json", {"Stop": []}]}`, "1.0.0/x.json": echo("x"), "1.0.0/hooks/hooks.json": echo("a"),
		}, []string{"a"}},
		{"an unknown Agent Plugins version", map[string]string{
			"1.0.0/plugin.json": `{"$schema": "https://agent-plugins.org/schemas/2.0.0/plugin.schema.json", "extensions": {"com.openai": {"hooks": "./h.json"}}}`, "1.0.0/h.json": echo("a"),
		}, nil},
		{"an object in the manifest", map[string]string{"1.0.0/.codex-plugin/plugin.json": `{"hooks": ` + echo("a") + `}`, "1.0.0/hooks/hooks.json": echo("b")}, []string{"a"}},
		{"the highest version", map[string]string{
			"1.9.0/.codex-plugin/plugin.json": `{}`, "1.9.0/hooks/hooks.json": echo("old"),
			"1.10.0/.codex-plugin/plugin.json": `{}`, "1.10.0/hooks/hooks.json": echo("new"),
			"1.10.0-rc.1/.codex-plugin/plugin.json": `{}`, "1.10.0-rc.1/hooks/hooks.json": echo("preview"),
		}, []string{"new"}},
		{"a local version", map[string]string{
			"2.0.0/.codex-plugin/plugin.json": `{}`, "2.0.0/hooks/hooks.json": echo("two"),
			"local/.codex-plugin/plugin.json": `{}`, "local/hooks/hooks.json": echo("local"),
		}, []string{"local"}},
		{"the Agent Plugins format, no hooks named", map[string]string{"1.0.0/plugin.json": `{` + agentFormat + `}`, "1.0.0/hooks/hooks.json": echo("a")}, nil},
		{"the Agent Plugins format, named for Codex", map[string]string{
			"1.0.0/plugin.json": `{` + agentFormat + `, "extensions": {"com.openai": {"hooks": "./h.json"}}}`, "1.0.0/h.json": echo("a"),
		}, []string{"a"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := newTempHome(t)
			h.write(".codex/config.toml", "[plugins.\"tool@market\"]\nenabled = true\n")
			for rel, text := range c.files {
				h.write(cache+rel, text)
			}
			inv := Read(h.roots())
			var want []string
			for _, name := range c.want {
				want = append(want, "tool||echo "+name)
			}
			if got := codexHooks(h, inv); !reflect.DeepEqual(got, want) {
				t.Errorf("hooks = %q, want %q", got, want)
			}
			for _, hook := range inv.Hooks {
				if hook.Removable || hook.Scope != ScopeGlobal {
					t.Errorf("hook = %+v", hook)
				}
			}
			if len(inv.Problems) != 0 {
				t.Errorf("problems = %q", inv.Problems)
			}
		})
	}
}

// A link to a file that is gone hides no subagent.
func TestDanglingAgentLinkIsNotUnread(t *testing.T) {
	h := newTempHome(t)
	h.write(".claude/agents/a.md", "---\nname: a\ndescription: d\n---\nx")
	if err := os.Symlink(h.path("gone.md"), h.path(".claude/agents/old.md")); err != nil {
		t.Fatal(err)
	}
	if rows := BuildLoadoutRows(Read(h.roots()), usage.Scanning, mustTime(t, "2026-11-02T00:00:00Z")); rows.Unreadable != nil {
		t.Errorf("unreadable = %v", rows.Unreadable)
	}
}

// Which plugins config.toml turns on.
func TestCodexPluginHooksOnlyOfEnabledPlugins(t *testing.T) {
	for config, want := range map[string]int{
		"[plugins.\"tool@market\"]\n":                                              1,
		"[plugins]\n\"tool@market\" = { enabled = true }\n":                        1,
		"[plugins.\"tool@market\"]\nenabled = false\n":                             0,
		"[features]\nplugins = false\n[plugins.\"tool@market\"]\nenabled = true\n": 0,
		"[plugins.\"tool@../market\"]\nenabled = true\n":                           0,
		"model = \"x\"\n": 0,
	} {
		h := newTempHome(t)
		h.write(".codex/config.toml", config)
		h.write(".codex/plugins/cache/market/tool/1.0.0/.codex-plugin/plugin.json", `{}`)
		h.write(".codex/plugins/cache/market/tool/1.0.0/hooks/hooks.json", echo("a"))
		if got := len(Read(h.roots()).Hooks); got != want {
			t.Errorf("%q: %d hooks, want %d", config, got, want)
		}
	}
}

// A plugin's file Codex could have hooks in but Winch cannot use leaves Codex's hooks unknown, as with Claude Code's plugins.
func TestCodexPluginHooksThatCannotBeRead(t *testing.T) {
	h := newTempHome(t)
	h.write(".codex/config.toml", "[plugins.\"tool@market\"]\n")
	h.write(".codex/plugins/cache/market/tool/1.0.0/.codex-plugin/plugin.json", `{}`)
	file := h.write(".codex/plugins/cache/market/tool/1.0.0/hooks/hooks.json", "{")
	inv := Read(h.roots())
	if want := []string{file + " is not valid JSON, so the hooks of the plugin tool are not shown."}; !reflect.DeepEqual(inv.Problems, want) {
		t.Errorf("problems = %q, want %q", inv.Problems, want)
	}
	if !inv.unreadable.has(Codex, KindHook) {
		t.Error("Codex's hooks read as known")
	}
}

// One skill or subagent whose own file cannot be read may be a copy of any row: loadout.rows says that the CLI was not read
// completely, and no cell changes, because which row it is is not known.
func TestSingleUnreadableFileIsSaid(t *testing.T) {
	requireNotRoot(t)
	for rel, want := range map[string]map[string][]Kind{
		".codex/skills/other/SKILL.md":  {"codex": {KindSkill}},
		".agents/skills/other/SKILL.md": {"codex": {KindSkill}},
		".claude/skills/other/SKILL.md": {"claude": {KindSkill}},
		".codex/agents/other.toml":      {"codex": {KindAgent}},
		".claude/agents/other.md":       {"claude": {KindAgent}},
	} {
		h := newTempHome(t)
		h.write(".codex/config.toml", "")
		h.write(".claude/skills/solo/SKILL.md", skillFile("solo"))
		if err := os.Chmod(h.write(rel, "x"), 0); err != nil {
			t.Fatal(err)
		}
		rows := BuildLoadoutRows(Read(h.roots()), usage.Scanning, mustTime(t, "2026-11-02T00:00:00Z"))
		if !reflect.DeepEqual(rows.Unreadable, want) {
			t.Errorf("%s: unreadable = %v, want %v", rel, rows.Unreadable, want)
		}
		if got := item(Snapshot{Items: rows.Items}, "solo").CLICells["codex"].State; got != CLICellMissing {
			t.Errorf("%s: codex = %s, want missing", rel, got)
		}
	}
}
