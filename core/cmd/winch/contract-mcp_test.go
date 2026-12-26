package main

import (
	"path/filepath"
	"strings"
	"testing"
)

// mcpCases is the MCP servers page over the wire: the rows, one write of each kind undone byte for byte, and no secret
// in any reply (S-R3).
func mcpCases(t *testing.T) {
	t.Run("mcp_rows_and_writes_then_undo", func(t *testing.T) {
		home := copiedHome(t)
		web := filepath.Join(home, "sv-web")
		writeFile(t, filepath.Join(web, ".mcp.json"), `{"mcpServers":{"sv-shared":{"command":"npx","env":{"K":"SECRET-SHARED"}}}}`)
		writeFile(t, filepath.Join(home, ".claude/.claude.json"), `{
  "mcpServers": {
    "sv-remote": {"type": "http", "url": "https://mcp.example.com/mcp?key=SECRET-QUERY", "headers": {"Authorization": "Bearer SECRET-HEADER"}},
    "sv-both": {"command": "npx", "args": ["-y", "sv-server", "--token", "SECRET-ARG"]}
  },
  "projects": {"`+web+`": {}}
}
`)
		writeFile(t, filepath.Join(home, ".codex/config.toml"), "model = \"sv\"\n\n[mcp_servers.sv-both]\ncommand = \"npx\"\nenv = { K = \"SECRET-ENV\" }\n")
		before := homeTree(t, home)
		c := startOn(t, shippedBin, home)
		c.initialize()

		var rows struct {
			Servers []struct{ ID, Name, Source string }
		}
		reply := c.call("1", "mcp.rows", `{}`)
		decodeInto(t, c.ok(reply), &rows)
		ids := map[string]string{}
		for _, s := range rows.Servers {
			ids[s.Name] = s.ID
			c.norm.mask(s.ID, "$MCP_"+strings.ToUpper(strings.TrimPrefix(s.Name, "sv-")))
		}
		if len(ids) != 3 {
			t.Fatalf("rows %+v", rows)
		}
		for i, refusal := range []struct {
			method, params string
			status         int
		}{
			{"mcp.copy", `{"id":"` + ids["sv-both"] + `","to":"codex"}`, 409},
			{"mcp.copy", `{"id":"` + ids["sv-shared"] + `","to":"codex"}`, 403},
			{"mcp.remove", `{"id":"` + ids["sv-both"] + `","agents":[]}`, 400},
			{"mcp.setEnabled", `{"id":"` + ids["sv-both"] + `","agent":"claude","project":"/etc","enabled":false}`, 404},
			{"mcp.remove", `{"id":"` + ids["sv-both"] + `","agents":["claude"],"expect":{"stillHave":[]}}`, 409},
		} {
			if got := c.status(c.call(itoaID(10+i), refusal.method, refusal.params)); got != refusal.status {
				t.Errorf("%s %s: status %d, want %d", refusal.method, refusal.params, got, refusal.status)
			}
		}
		for i, write := range []struct{ method, params, label string }{
			{"mcp.copy", `{"id":"` + ids["sv-remote"] + `","to":"codex"}`, "Copied the MCP server sv-remote to Codex"},
			{"mcp.remove", `{"id":"` + ids["sv-both"] + `","agents":["claude","codex"],"expect":{"stillHave":[]}}`, "Removed the MCP server sv-both from Claude Code and Codex"},
			{"mcp.setEnabled", `{"id":"` + ids["sv-remote"] + `","agent":"claude","project":"` + web + `","enabled":false}`, "Turned off the MCP server sv-remote in sv-web"},
			{"mcp.setEnabled", `{"id":"` + ids["sv-both"] + `","agent":"codex","enabled":false}`, "Turned off the MCP server sv-both in Codex"},
		} {
			var done struct{ Entry struct{ ID, Label string } }
			decodeInto(t, c.ok(c.call(itoaID(20+2*i), write.method, write.params)), &done)
			c.norm.mask(done.Entry.ID, "$ENTRY_"+itoaID(i))
			if done.Entry.Label != write.label {
				t.Errorf("label %q, want %q", done.Entry.Label, write.label)
			}
			decodeInto(t, c.ok(c.call(itoaID(21+2*i), "journal.undo", `{"id":"`+done.Entry.ID+`"}`)), &struct{ Label string }{})
			wantHomeTree(t, before, homeTree(t, home))
		}
		for _, r := range c.rec {
			if r.dir == "recv" && strings.Contains(string(r.line), "SECRET-") {
				t.Errorf("a reply carries a secret: %.300q", r.line)
			}
		}
		c.finish("mcp_rows_and_writes_then_undo")
	})
}
