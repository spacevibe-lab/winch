package inventory

import (
	"slices"
	"strings"
	"testing"
)

const goodTOML = "name = \"rev\"\ndescription = \"Reviews\"\ndeveloper_instructions = \"Review.\"\n"

// A file its CLI ignores is not a subagent that CLI has. The rules are in agent-files.go.
func TestOnlyFilesTheCLILoadsAreAgents(t *testing.T) {
	for _, c := range []struct {
		name, file, text string
		want             string // the agent's name, "" when the file is ignored
		why              string // what the problem line says, "" when there is none
	}{
		{"claude, complete", ".claude/agents/a.md", "---\nname: rev\ndescription: d\n---\nx", "rev", ""},
		{"claude, spaces after the fence", ".claude/agents/a.md", "--- \t\nname: rev\ndescription: d\n---\nx", "rev", ""},
		{"claude, windows line ends", ".claude/agents/a.md", "---\r\nname: rev\r\ndescription: d\r\n---\r\nx", "rev", ""},
		{"claude, a toml file", ".claude/agents/a.toml", goodTOML, "", ""},
		{"claude, documentation", ".claude/agents/README.md", "# Notes", "", ""},
		{"claude, no name", ".claude/agents/a.md", "---\ndescription: d\n---\nx", "", "it has no name"},
		{"claude, a space before the colon", ".claude/agents/a.md", "---\nname : rev\ndescription: d\n---\nx", "rev", ""},
		{"claude, quoted keys", ".claude/agents/a.md", "---\n\"name\": rev\n'description': d\n---\nx", "rev", ""},
		{"claude, a byte order mark", ".claude/agents/a.md", "\ufeff---\nname: rev\ndescription: d\n---\nx", "rev", ""},
		{"claude, no description", ".claude/agents/a.md", "---\nname: rev\n---\nx", "", "it has no description"},
		{"claude, blank description", ".claude/agents/a.md", "---\nname: rev\ndescription: \"\"\n---\nx", "", "it has no description"},
		{"claude, a colon in the name", ".claude/agents/a.md", "---\nname: x:rev\ndescription: d\n---\nx", "", "its name"},
		{"claude, a dash first", ".claude/agents/a.md", "---\nname: -rev\ndescription: d\n---\nx", "", "its name"},
		{"claude, 256 characters", ".claude/agents/a.md", "---\nname: " + strings.Repeat("é", 256) + "\ndescription: d\n---\nx", strings.Repeat("é", 256), ""},
		{"claude, 257 characters", ".claude/agents/a.md", "---\nname: " + strings.Repeat("é", 257) + "\ndescription: d\n---\nx", "", "its name"},
		{"claude, a quote that never closes", ".claude/agents/a.md", "---\nname: rev\ndescription: \"d\ntools: Read\n---\nx", "", "its header is not valid YAML"},
		{"claude, a colon Claude Code repairs", ".claude/agents/a.md", "---\nname: rev\ndescription: Use it: always\n---\nx", "rev", ""},
		{"codex, complete", ".codex/agents/a.toml", goodTOML, "rev", ""},
		{"codex, a markdown file", ".codex/agents/rev.md", "---\nname: rev\ndescription: d\n---\nx", "", ""},
		{"codex, no name", ".codex/agents/a.toml", "description = \"d\"\ndeveloper_instructions = \"x\"\n", "", "it has no name"},
		{"codex, a name in a table only", ".codex/agents/a.toml", "description = \"d\"\ndeveloper_instructions = \"x\"\n[t]\nname = \"rev\"\n", "", "it has no name"},
		{"codex, no description", ".codex/agents/a.toml", "name = \"rev\"\ndeveloper_instructions = \"x\"\n", "", "it has no description"},
		{"codex, blank description", ".codex/agents/a.toml", "name = \"rev\"\ndescription = \" \"\ndeveloper_instructions = \"x\"\n", "", "it has no description"},
		{"codex, no instructions", ".codex/agents/a.toml", "name = \"rev\"\ndescription = \"d\"\n", "", "it has no developer_instructions"},
		{"codex, blank instructions", ".codex/agents/a.toml", "name = \"rev\"\ndescription = \"d\"\ndeveloper_instructions = \" \"\n", "", "it has no developer_instructions"},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := newTempHome(t)
			path := h.write(c.file, c.text)
			inv := Read(h.roots())
			got := ""
			for _, it := range inv.Items {
				got += it.Name
			}
			if got != c.want {
				t.Errorf("agents = %q, want %q", got, c.want)
			}
			about := slices.DeleteFunc(slices.Clone(inv.Problems), func(p string) bool { return !strings.HasPrefix(p, path) })
			if c.why == "" && len(about) > 0 || c.why != "" && (len(about) != 1 || !strings.Contains(about[0], "because "+c.why)) {
				t.Errorf("problems = %q, want one that says %q", about, c.why)
			}
		})
	}
}

// config.toml can name a file of the agents folder and give what the file leaves out ([agents.<name>], codex-rs/agent-roles).
func TestCodexAgentNamedInConfig(t *testing.T) {
	for _, c := range []struct{ name, config, text, want string }{
		{"relative path", "[agents.rev]\ndescription = \"d\"\nconfig_file = \"agents/a.toml\"\n", "model = \"m\"\n", "rev"},
		{"the file's name wins", "[agents.rev]\ndescription = \"d\"\nconfig_file = \"agents/a.toml\"\n", "name = \"own\"\n", "own"},
		{"no description anywhere", "[agents.rev]\nconfig_file = \"agents/a.toml\"\n", "model = \"m\"\n", ""},
		{"blank instructions", "[agents.rev]\ndescription = \"d\"\nconfig_file = \"agents/a.toml\"\n", "developer_instructions = \"\"\n", ""},
		{"inline table", "[agents]\nrev = { description = \"d\", config_file = \"agents/a.toml\" }\n", "model = \"m\"\n", "rev"},
		{"dotted keys", "agents.rev.description = \"d\"\nagents.rev.config_file = \"agents/a.toml\"\n", "model = \"m\"\n", "rev"},
		{"another file", "[agents.rev]\ndescription = \"d\"\nconfig_file = \"agents/b.toml\"\n", "model = \"m\"\n", ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			h := newTempHome(t)
			h.write(".codex/config.toml", c.config)
			h.write(".codex/agents/a.toml", c.text)
			got := ""
			for _, it := range Read(h.roots()).Items {
				got += it.Name
			}
			if got != c.want {
				t.Errorf("agents = %q, want %q", got, c.want)
			}
		})
	}
}

// MXR-247: a Codex rev.md does not make Codex a holder, so Claude Code's copy is the last one and the shell asks.
func TestIgnoredFileIsNotAHolder(t *testing.T) {
	h := newTempHome(t)
	h.write(".claude/agents/rev.md", "---\nname: rev\ndescription: d\n---\nx")
	h.write(".codex/agents/rev.md", "---\nname: rev\ndescription: d\n---\nx")
	inv := Read(h.roots())
	if len(inv.Items) != 1 || inv.Items[0].CLI != Claude || inv.Items[0].InOther {
		t.Errorf("items = %+v, want only Claude Code's rev", inv.Items)
	}
}

// The answers are those of `claude plugin validate`, Claude Code 2.1.358.
func TestYAMLRefuses(t *testing.T) {
	for _, c := range []struct {
		header string
		want   bool
	}{
		{"name: a\ndescription: \"unclosed", true},
		{"name: a\ndescription: 'it's bad'", true},
		{"name: a\ndescription: \"a\" and b", true},
		{"name: a\ndescription: d\n  tools: Read", true},
		{"name: a\ndescription: d\njust some text", true},
		{"name: a\ndescription: d:", true},
		{"name: a\r\ndescription: d\r\njust some text\r", true},

		{"name: a\ndescription: fine", false},
		{"name: a\ndescription: Use this: always", false},
		{"name: a\ndescription: [unclosed", false},
		{"name: a\ndescription: *foo", false},
		{"name: a\ndescription: Use this when: ", false},
		{"name: a\ndescription: Use this when:\u00a0", false},
		{"name: a\ndescription: \"unclosed [b]", false},
		{"name: a\ndescription: \"on two\n  lines\"", false},
		{"name: a\ndescription: 'it''s ok' # c", false},
		{"name: a\ndescription: \"a \\\" b\"", false},
		{"name: a\ndescription: d\n  more text", false},
		{"name: a\ndescription: |\n  tools: Read\n  word", false},
		{"name: a\ndescription: d\ntools:\n  - Read\n- Grep", false},
		{"name: a\ndescription: d\ntools:\n- Read", false},
		{"name: a\ndescription: d\nexperimental:\n  cacheTtl: 1h", false},
		{"# c\nname: a\n\ndescription: http://a.b/c", false},
	} {
		if got := yamlRefuses(strings.Split(c.header, "\n")); got != c.want {
			t.Errorf("yamlRefuses(%q) = %v, want %v", c.header, got, c.want)
		}
	}
}

// A plugin's subagent loads with a header YAML refuses, under its file name and without what the header says.
func TestPluginAgentWithRefusedHeader(t *testing.T) {
	name, description, ignored, ok := claudeAgent("---\nname: rev\ndescription: \"d\n---\nx", "file", true)
	if name != "file" || description != "" || ignored != "" || !ok {
		t.Errorf("claudeAgent = %q, %q, %q, %v", name, description, ignored, ok)
	}
}

// Claude Code loads a plugin's subagent under its file name when the header has no name.
func TestPluginAgentWithoutName(t *testing.T) {
	h := newTempHome(t)
	h.write("p/agents/mapper.md", "Maps the code.")
	h.write(".claude/plugins/installed_plugins.json", `{"plugins": {"acme@market": [{"installPath": "`+h.path("p")+`"}]}}`)
	h.write(".claude/settings.json", `{"enabledPlugins": {"acme@market": true}}`)
	if it := item(Read(h.roots()), "mapper"); it == nil || it.Owner != "acme" {
		t.Errorf("mapper = %+v", it)
	}
}
