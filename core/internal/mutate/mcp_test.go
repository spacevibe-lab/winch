package mutate

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/mcp"
	"winch.spacevibe.dev/core/internal/usage"
)

const (
	claudeState = ".claude/.claude.json" // homeConfig sets CLAUDE_CONFIG_DIR

	claudeMCP = `{
  "numStartups": 3,
  "mcpServers": {
    "linear": { "type": "http", "url": "https://mcp.linear.app/mcp", "headers": { "Authorization": "Bearer fixture-secret-a" } },
    "memory": { "command": "npx", "args": ["-y", "mem"] },
    "old": { "type": "sse", "url": "https://old.example" }
  },
  "projects": {
    "WEB": { "mcpServers": { "mine": { "command": "x" } }, "allowedTools": [] }
  }
}
`
	codexMCP = `# mine
model = "gpt"

[mcp_servers.memory]
command = "npx" # keep

[mcp_servers.exa]
command = "npx"
env = { KEY = "fixture-secret-b" }

[tui]
theme = "x"
`
)

type mcpHome struct {
	tempHome
	s   *Service
	web string
}

func newMCPHome(t *testing.T) mcpHome {
	h := newHome(t)
	web := h.path("work/web")
	h.write("work/web/.mcp.json", `{"mcpServers":{"shared":{"command":"x"}}}`)
	h.write(".claude/settings.json", "{}")
	h.write(claudeState, strings.ReplaceAll(claudeMCP, "WEB", web))
	h.write(".codex/config.toml", codexMCP)
	return mcpHome{h, NewService(h.roots()), web}
}

func (h mcpHome) id(source mcp.Source, name string) string {
	h.t.Helper()
	snap, err := mcp.Read(context.Background(), h.roots(), nil)
	if err != nil {
		h.t.Fatal(err)
	}
	for _, s := range snap.Servers {
		if s.Source == source && s.Name == name {
			return s.ID()
		}
	}
	h.t.Fatalf("no %s server %s", source, name)
	return ""
}

func on(v bool) *bool { return &v }

func TestMCPWritesAndUndo(t *testing.T) {
	ctx := context.Background()
	type write func(h mcpHome) (EntryResult, error)
	cp := func(name string, to usage.CLI) write {
		return func(h mcpHome) (EntryResult, error) {
			return h.s.MCPCopy(ctx, MCPCopyParams{ID: h.id(mcp.User, name), To: to})
		}
	}
	rm := func(source mcp.Source, name string, from ...usage.CLI) write {
		return func(h mcpHome) (EntryResult, error) {
			return h.s.MCPRemove(ctx, MCPRemoveParams{ID: h.id(source, name), Agents: from})
		}
	}
	set := func(source mcp.Source, name string, agent usage.CLI, enabled bool) write {
		return func(h mcpHome) (EntryResult, error) {
			p := MCPEnabledParams{ID: h.id(source, name), Agent: agent, Enabled: on(enabled)}
			if agent == usage.Claude {
				p.Project = h.web
			}
			return h.s.MCPSetEnabled(ctx, p)
		}
	}
	for _, tt := range []struct {
		name          string
		do            write
		claude, codex string // text the file holds after the write; "-" in front: no longer holds
	}{
		{"copy to Codex", cp("linear", usage.Codex), "", "[mcp_servers.linear]\nurl = \"https://mcp.linear.app/mcp\"\n\n[mcp_servers.linear.http_headers]\nAuthorization = \"Bearer fixture-secret-a\""},
		{"copy to Claude Code", cp("exa", usage.Claude), `"fixture-secret-b"`, ""},
		{"remove from Claude Code", rm(mcp.User, "linear", usage.Claude), "-mcp.linear.app", ""},
		{"remove from Codex", rm(mcp.User, "exa", usage.Codex), "", "-fixture-secret-b"},
		{"remove from both", rm(mcp.User, "memory", usage.Claude, usage.Codex), `-"mem"`, "-# keep"},
		{"remove a local server", rm(mcp.Local, "mine", usage.Claude), `-"mine"`, ""},
		{"turn off in a project", set(mcp.User, "linear", usage.Claude, false), `"disabledMcpServers"`, ""},
		{"turn off a local server", set(mcp.Local, "mine", usage.Claude, false), `"disabledMcpServers"`, ""},
		{"turn off in Codex", set(mcp.User, "memory", usage.Codex, false), "", "enabled = false"},
	} {
		check := func(t *testing.T, text, want string) {
			t.Helper()
			gone, not := strings.CutPrefix(want, "-")
			if not && strings.Contains(text, gone) {
				t.Errorf("still holds %q:\n%s", gone, text)
			} else if !not && !strings.Contains(text, want) {
				t.Errorf("does not hold %q:\n%s", want, text)
			}
		}
		t.Run(tt.name, func(t *testing.T) {
			h := newMCPHome(t)
			claude, codex := h.read(claudeState), h.read(".codex/config.toml")
			res := must(tt.do(h))
			check(t, h.read(claudeState), tt.claude)
			check(t, h.read(".codex/config.toml"), tt.codex)
			if journal := h.read(".spacevibe/journal.json"); strings.Contains(journal, "fixture-secret") {
				t.Error("the journal holds a secret")
			}
			must(h.s.Undo(ctx, IDParams{ID: res.Entry.ID}))
			if h.read(claudeState) != claude || h.read(".codex/config.toml") != codex {
				t.Error("Undo did not give back the same bytes")
			}
		})
		t.Run(tt.name+", files rewritten before Undo", func(t *testing.T) {
			h := newMCPHome(t)
			before := must(mcp.Read(ctx, h.roots(), nil))
			res := must(tt.do(h))
			h.write(claudeState, strings.Replace(h.read(claudeState), `"numStartups": 3`, `"numStartups": 4`, 1))
			h.write(".codex/config.toml", strings.Replace(h.read(".codex/config.toml"), `"gpt"`, `"gpt-new"`, 1))
			must(h.s.Undo(ctx, IDParams{ID: res.Entry.ID}))
			if !strings.Contains(h.read(claudeState), `"numStartups": 4`) || !strings.Contains(h.read(".codex/config.toml"), "gpt-new") {
				t.Error("Undo took back a change that was not ours")
			}
			after := must(mcp.Read(ctx, h.roots(), nil))
			for _, s := range before.Servers {
				now, ok := after.Find(s.ID())
				if !ok || now.ClaudeState != s.ClaudeState || now.CodexState != s.CodexState || len(now.OffIn) != len(s.OffIn) {
					t.Errorf("%s: %+v, was %+v", s.Name, now, s)
					continue
				}
				if (s.Claude != nil && !now.Claude.Raw.Equal(s.Claude.Raw)) || (s.Codex != nil && !now.Codex.Raw.Equal(s.Codex.Raw)) {
					t.Errorf("%s came back different", s.Name)
				}
			}
			if len(after.Servers) != len(before.Servers) {
				t.Errorf("%d servers, was %d", len(after.Servers), len(before.Servers))
			}
		})
	}
}

func TestMCPTurnOnTakesEveryMention(t *testing.T) {
	h := newMCPHome(t)
	h.write(claudeState, strings.Replace(h.read(claudeState), `"allowedTools": []`, `"disabledMcpServers": ["linear", "other", "linear"]`, 1))
	must(h.s.MCPSetEnabled(t.Context(), MCPEnabledParams{ID: h.id(mcp.User, "linear"), Agent: usage.Claude, Project: h.web, Enabled: on(true)}))
	if text := h.read(claudeState); !strings.Contains(text, `"disabledMcpServers": ["other"]`) {
		t.Fatal(text)
	}
}

func TestMCPRefusals(t *testing.T) {
	ctx := context.Background()
	h := newMCPHome(t)
	h.write(claudeState, strings.Replace(h.read(claudeState), `"old"`, `"a.b": {"command":"x"}, "old"`, 1))
	claude, codex, shared := h.read(claudeState), h.read(".codex/config.toml"), h.read("work/web/.mcp.json")
	for _, tt := range []struct {
		name   string
		status int
		do     func() (EntryResult, error)
	}{
		{"SSE to Codex", coreerr.StatusConflict, func() (EntryResult, error) {
			return h.s.MCPCopy(ctx, MCPCopyParams{h.id(mcp.User, "old"), usage.Codex})
		}},
		{"a name Codex does not take", coreerr.StatusConflict, func() (EntryResult, error) {
			return h.s.MCPCopy(ctx, MCPCopyParams{h.id(mcp.User, "a.b"), usage.Codex})
		}},
		{"already there", coreerr.StatusConflict, func() (EntryResult, error) {
			return h.s.MCPCopy(ctx, MCPCopyParams{h.id(mcp.User, "memory"), usage.Codex})
		}},
		{"copy a local server", coreerr.StatusForbidden, func() (EntryResult, error) {
			return h.s.MCPCopy(ctx, MCPCopyParams{h.id(mcp.Local, "mine"), usage.Codex})
		}},
		{"remove a shared server", coreerr.StatusForbidden, func() (EntryResult, error) {
			return h.s.MCPRemove(ctx, MCPRemoveParams{ID: h.id(mcp.Shared, "shared"), Agents: []usage.CLI{usage.Claude}})
		}},
		{"one agent of two does not have it", coreerr.StatusConflict, func() (EntryResult, error) {
			return h.s.MCPRemove(ctx, MCPRemoveParams{ID: h.id(mcp.User, "linear"), Agents: []usage.CLI{usage.Claude, usage.Codex}})
		}},
		{"an unknown project", coreerr.StatusNotFound, func() (EntryResult, error) {
			return h.s.MCPSetEnabled(ctx, MCPEnabledParams{h.id(mcp.User, "linear"), usage.Claude, "/nowhere", on(false)})
		}},
		{"already on", coreerr.StatusConflict, func() (EntryResult, error) {
			return h.s.MCPSetEnabled(ctx, MCPEnabledParams{h.id(mcp.User, "linear"), usage.Claude, h.web, on(true)})
		}},
		{"gone", coreerr.StatusConflict, func() (EntryResult, error) {
			return h.s.MCPRemove(ctx, MCPRemoveParams{ID: "mcp:user:x", Agents: []usage.CLI{usage.Claude}})
		}},
		{"no agent", coreerr.StatusBadRequest, func() (EntryResult, error) { return h.s.MCPRemove(ctx, MCPRemoveParams{ID: "x"}) }},
		{"another agent", coreerr.StatusBadRequest, func() (EntryResult, error) { return h.s.MCPCopy(ctx, MCPCopyParams{"x", "cursor"}) }},
	} {
		_, err := tt.do()
		if err == nil {
			t.Errorf("%s: not refused", tt.name)
			continue
		}
		if message := wantErr(t, err, tt.status); strings.Contains(message, "fixture-secret") {
			t.Errorf("%s: the message holds a secret", tt.name)
		}
	}
	if h.read(claudeState) != claude || h.read(".codex/config.toml") != codex || h.read("work/web/.mcp.json") != shared {
		t.Error("a refused write changed a file")
	}
}

// A removal that would leave the server with other agents than the person was shown is refused, and nothing changes.
func TestMCPRemoveRefusesWhatWasNotShown(t *testing.T) {
	claude, codex := []usage.CLI{usage.Claude}, []usage.CLI{usage.Codex}
	for _, tt := range []struct {
		name, server string
		agents       []usage.CLI
		shown        []string
		ok           bool
	}{
		{"the other one keeps it", "memory", claude, []string{"codex"}, true},
		{"the last one, and shown as that", "linear", claude, []string{}, true},
		{"both", "memory", []usage.CLI{usage.Claude, usage.Codex}, nil, true},
		{"the last one, shown with another", "linear", claude, []string{"codex"}, false},
		{"the last one in Codex, shown with another", "exa", codex, []string{"claude"}, false},
		{"another one has it too by now", "memory", codex, []string{}, false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := newMCPHome(t)
			before := []string{h.read(claudeState), h.read(".codex/config.toml")}
			_, err := h.s.MCPRemove(t.Context(), MCPRemoveParams{ID: h.id(mcp.User, tt.server), Agents: tt.agents, Expect: &MCPRemovalExpect{StillHave: tt.shown}})
			if tt.ok {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil {
				t.Fatal("not refused")
			}
			if got := wantErr(t, err, coreerr.StatusConflict); got != tt.server+" changed since the list was read, so nothing was removed. Look at it again first." {
				t.Errorf("message %q", got)
			}
			if h.read(claudeState) != before[0] || h.read(".codex/config.toml") != before[1] {
				t.Error("a refused removal changed a file")
			}
		})
	}
}

// Claude Code holds its lock while Codex's file loses the server: the last copy stays all the same.
func TestMCPRemoveChecksAgainAfterTheWait(t *testing.T) {
	h := newMCPHome(t)
	lock := h.path(claudeState + ".lock")
	if err := os.Mkdir(lock, 0o755); err != nil {
		t.Fatal(err)
	}
	before, id := h.read(claudeState), h.id(mcp.User, "memory")
	done := make(chan error)
	go func() {
		_, err := h.s.MCPRemove(context.Background(), MCPRemoveParams{ID: id, Agents: []usage.CLI{usage.Claude}, Expect: &MCPRemovalExpect{StillHave: []string{"codex"}}})
		done <- err
	}()
	time.Sleep(200 * time.Millisecond) // it has read both files and waits; sooner, the first check refuses it
	h.write(".codex/config.toml", "model = \"gpt\"\n")
	if err := os.Remove(lock); err != nil {
		t.Fatal(err)
	}
	err := <-done
	if err == nil {
		t.Fatal("not refused")
	}
	wantErr(t, err, coreerr.StatusConflict)
	if h.read(claudeState) != before {
		t.Error("the last copy went")
	}
}

// Undo of a copy leaves it alone once it is the only one, however the original went; Remove is what asks.
func TestMCPUndoOfACopyKeepsTheLastOne(t *testing.T) {
	ctx := context.Background()
	const codexFile = ".codex/config.toml"
	noLinear := func(h mcpHome) {
		h.write(claudeState, strings.Replace(h.read(claudeState), `"linear"`, `"other"`, 1))
	}
	noExa := func(h mcpHome) {
		h.write(codexFile, strings.Replace(h.read(codexFile), "[mcp_servers.exa", "[mcp_servers.other", -1))
	}
	for _, tt := range []struct {
		name, server string
		to           usage.CLI
		since        func(h mcpHome)
		want         string // "" when the Undo goes through
	}{
		{"both have it", "linear", usage.Codex, func(mcpHome) {}, ""},
		{"removed in Winch", "linear", usage.Codex, func(h mcpHome) {
			must(h.s.MCPRemove(ctx, MCPRemoveParams{ID: h.id(mcp.User, "linear"), Agents: []usage.CLI{usage.Claude}}))
		}, "Only Codex has linear now, "},
		{"taken out by hand", "linear", usage.Codex, noLinear, "Only Codex has linear now, "},
		{"and the copy's file changed too", "linear", usage.Codex, func(h mcpHome) {
			noLinear(h)
			h.write(codexFile, h.read(codexFile)+"\n# later\n")
		}, "Only Codex has linear now, "},
		{"the other way", "exa", usage.Claude, noExa, "Only Claude Code has exa now, "},
		{"the other way, file changed too", "exa", usage.Claude, func(h mcpHome) {
			noExa(h)
			h.write(claudeState, strings.Replace(h.read(claudeState), `"numStartups": 3`, `"numStartups": 4`, 1))
		}, "Only Claude Code has exa now, "},
		{"the other file cannot be read", "linear", usage.Codex, func(h mcpHome) { h.write(claudeState, "{") }, "Winch could not read whether Claude Code still has linear, "},
		{"the copy's own file is too large to read", "exa", usage.Claude, func(h mcpHome) {
			noExa(h)
			h.write(claudeState, h.read(claudeState)+strings.Repeat(" ", 16<<20))
		}, "Winch could not read whether Claude Code still has exa, "},
		{"the copy is gone already", "linear", usage.Codex, func(h mcpHome) {
			noLinear(h)
			h.write(codexFile, "model = \"gpt\"\n")
		}, ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := newMCPHome(t)
			res := must(h.s.MCPCopy(ctx, MCPCopyParams{ID: h.id(mcp.User, tt.server), To: tt.to}))
			tt.since(h)
			before := []string{h.read(claudeState), h.read(codexFile)}
			_, err := h.s.Undo(ctx, IDParams{ID: res.Entry.ID})
			if tt.want == "" {
				if err != nil {
					t.Fatal(err)
				}
				return
			}
			if err == nil {
				t.Fatal("not refused")
			}
			if got := wantErr(t, err, coreerr.StatusConflict); !strings.HasPrefix(got, tt.want) || strings.HasSuffix(got, "use Remove on the MCP servers page.") == strings.Contains(tt.name, "own file") {
				t.Errorf("message %q", got)
			}
			if h.read(claudeState) != before[0] || h.read(codexFile) != before[1] {
				t.Error("a refused Undo changed a file")
			}
		})
	}
}

// Undo waits for Claude Code's lock while Codex's file loses the original.
func TestMCPUndoOfACopyChecksAfterTheWait(t *testing.T) {
	h := newMCPHome(t)
	res := must(h.s.MCPCopy(t.Context(), MCPCopyParams{ID: h.id(mcp.User, "exa"), To: usage.Claude}))
	lock, before := h.path(claudeState+".lock"), h.read(claudeState)
	if err := os.Mkdir(lock, 0o755); err != nil {
		t.Fatal(err)
	}
	done := make(chan error)
	go func() {
		_, err := h.s.Undo(context.Background(), IDParams{ID: res.Entry.ID})
		done <- err
	}()
	time.Sleep(200 * time.Millisecond)
	h.write(".codex/config.toml", "model = \"gpt\"\n")
	if err := os.Remove(lock); err != nil {
		t.Fatal(err)
	}
	err := <-done
	if err == nil {
		t.Fatal("not refused")
	}
	wantErr(t, err, coreerr.StatusConflict)
	if h.read(claudeState) != before {
		t.Error("the last copy went")
	}
}

func TestMCPUndoLeavesLaterEditsAlone(t *testing.T) {
	h := newMCPHome(t)
	res := must(h.s.MCPCopy(t.Context(), MCPCopyParams{h.id(mcp.User, "linear"), usage.Codex}))
	edited := strings.Replace(h.read(".codex/config.toml"), "mcp.linear.app", "mine.example", 1)
	h.write(".codex/config.toml", edited)
	_, err := h.s.Undo(t.Context(), IDParams{ID: res.Entry.ID})
	wantErr(t, err, coreerr.StatusConflict)
	if h.read(".codex/config.toml") != edited {
		t.Error("the later edit was changed")
	}
}

// Two definitions of one name: taking out the last would bring the first one to life.
func TestMCPRemoveRefusesADoubleName(t *testing.T) {
	for _, text := range []string{
		`{"mcpServers":{"x":{"command":"old"},"x":{"command":"new"}}}`,
		`{"mcpServers":{"x":{"command":"new"},"x":{"command":"new"}}}`,
	} {
		h := newMCPHome(t)
		h.write(claudeState, text)
		_, err := h.s.MCPRemove(context.Background(), MCPRemoveParams{ID: h.id(mcp.User, "x"), Agents: []usage.CLI{usage.Claude}})
		if err == nil || h.read(claudeState) != text {
			t.Fatalf("err %v, file %s", err, h.read(claudeState))
		}
	}
}

func TestMCPCodexUndoOnOddFiles(t *testing.T) {
	h := newMCPHome(t)
	h.write(".codex/config.toml", "\ufeff[mcp_servers.q]\ncommand = \"q\"\n")
	off, err := h.s.MCPSetEnabled(context.Background(), MCPEnabledParams{ID: h.id(mcp.User, "q"), Agent: usage.Codex, Enabled: on(false)})
	if err != nil {
		t.Fatal(err)
	}
	h.write(".codex/config.toml", h.read(".codex/config.toml")+"# note\n")
	if _, err := h.s.Undo(context.Background(), IDParams{ID: off.Entry.ID}); err != nil {
		t.Fatalf("undo with a byte order mark: %v", err)
	}
	copied, err := h.s.MCPCopy(context.Background(), MCPCopyParams{ID: h.id(mcp.User, "linear"), To: usage.Codex})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(h.path(".codex/config.toml")); err != nil {
		t.Fatal(err)
	}
	_, err = h.s.Undo(context.Background(), IDParams{ID: copied.Entry.ID})
	if _, statErr := os.Stat(h.path(".codex/config.toml")); !os.IsNotExist(statErr) {
		t.Fatalf("undo made an empty file (%v)", err)
	}
	h.write(".codex/config.toml", "[mcp_servers.q]\ncommand = \"q\"\nenabled = \"fixture-secret\"\n")
	if _, err := h.s.MCPSetEnabled(context.Background(), MCPEnabledParams{ID: h.id(mcp.User, "q"), Agent: usage.Codex, Enabled: on(false)}); err == nil {
		t.Fatal("switched a value that is not a boolean")
	}
}

func TestMCPUndoRefusesAForgedJournal(t *testing.T) {
	h := newMCPHome(t)
	res := must(h.s.MCPSetEnabled(t.Context(), MCPEnabledParams{h.id(mcp.User, "linear"), usage.Claude, h.web, on(false)}))
	journal := h.read(".spacevibe/journal.json")
	for name, forged := range map[string]string{
		"another key":  strings.Replace(journal, `"disabledMcpServers"`, `"allowedTools"`, 1),
		"another file": strings.ReplaceAll(journal, h.path(claudeState), h.path("elsewhere.json")),
	} {
		h.write(".spacevibe/journal.json", forged)
		h.write(claudeState, h.read(claudeState)+"\n")
		if _, err := h.s.Undo(t.Context(), IDParams{ID: res.Entry.ID}); err == nil {
			t.Errorf("%s: undone", name)
		}
	}
}

func TestMCPKeepsALinkedConfigAndItsMode(t *testing.T) {
	h := newMCPHome(t)
	h.write("dotfiles/claude.json", h.read(claudeState))
	if err := os.Remove(h.path(claudeState)); err != nil {
		t.Fatal(err)
	}
	h.symlink(h.path("dotfiles/claude.json"), claudeState)
	res := must(h.s.MCPRemove(t.Context(), MCPRemoveParams{ID: h.id(mcp.User, "linear"), Agents: []usage.CLI{usage.Claude}}))
	if info, _ := os.Lstat(h.path(claudeState)); info.Mode()&os.ModeSymlink == 0 {
		t.Error("the link became a file")
	}
	must(h.s.Undo(t.Context(), IDParams{ID: res.Entry.ID}))
	if !strings.Contains(h.read("dotfiles/claude.json"), "mcp.linear.app") {
		t.Error("Undo did not reach the linked file")
	}
}
