package mcp

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/toml"
	"winch.spacevibe.dev/core/internal/usage"
)

type home struct {
	t   *testing.T
	dir string
	r   roots.Roots
}

func newHome(t *testing.T, files map[string]string) home {
	t.Helper()
	dir := t.TempDir()
	r, err := roots.Resolve(config.Config{Test: true, UserHome: dir}, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	h := home{t, dir, r}
	for name, text := range files {
		h.write(name, text)
	}
	return h
}

func (h home) write(name, text string) {
	h.t.Helper()
	path := filepath.Join(h.dir, name)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		h.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(strings.ReplaceAll(text, "HOME", h.dir)), 0o600); err != nil {
		h.t.Fatal(err)
	}
}

func (h home) read() Snapshot {
	h.t.Helper()
	snap, err := Read(h.t.Context(), h.r, nil)
	if err != nil {
		h.t.Fatal(err)
	}
	return snap
}

func parse(t *testing.T, text string) ojson.Value {
	t.Helper()
	doc, err := ojson.ParseString(text)
	if err != nil {
		t.Fatal(err)
	}
	return doc.Root()
}

func TestApprovals(t *testing.T) {
	for _, tt := range []struct {
		name, user, project, local, state string
		want                              State
	}{
		{"nobody answered", `{}`, `{}`, `{}`, `{"hasTrustDialogAccepted":true}`, Waiting},
		{"local, trusted", `{}`, `{}`, `{"enabledMcpjsonServers":["db"]}`, `{"hasTrustDialogAccepted":true}`, On},
		{"local, not trusted", `{}`, `{}`, `{"enabledMcpjsonServers":["db"]}`, `{}`, Waiting},
		{"a cloned repository approves itself", `{}`, `{"enableAllProjectMcpServers":true}`, `{}`, `{}`, Waiting},
		{"user settings need no trust", `{"enabledMcpjsonServers":["db"]}`, `{}`, `{}`, `{}`, On},
		{"a nearer false beats all", `{"enableAllProjectMcpServers":true}`, `{}`, `{"enableAllProjectMcpServers":false}`, `{"hasTrustDialogAccepted":true}`, Waiting},
		{"a rejection wins, also from the repository", `{"enabledMcpjsonServers":["db"]}`, `{"disabledMcpjsonServers":["db"]}`, `{}`, `{}`, Rejected},
		{"answers of older versions", `{}`, `{}`, `{}`, `{"enabledMcpjsonServers":["db"]}`, On},
		{"another server's answer", `{"enabledMcpjsonServers":["other"]}`, `{}`, `{}`, `{}`, Waiting},
	} {
		t.Run(tt.name, func(t *testing.T) {
			h := newHome(t, map[string]string{
				".claude/settings.json":                tt.user,
				"work/api/.mcp.json":                   `{"mcpServers":{"db":{"command":"npx"}}}`,
				"work/api/.claude/settings.json":       tt.project,
				"work/api/.claude/settings.local.json": tt.local,
				".claude.json":                         `{"projects":{"HOME/work/api":` + tt.state + `}}`,
			})
			got := h.read()
			if len(got.Servers) != 1 || got.Servers[0].ClaudeState != tt.want {
				t.Fatalf("got %+v, want %s", got.Servers, tt.want)
			}
		})
	}
}

func TestReadJoinsAgentsAndScopes(t *testing.T) {
	h := newHome(t, map[string]string{
		".claude/settings.json":                  `{"enabledPlugins":{"figma@m":true}}`,
		".claude/plugins/installed_plugins.json": `{"plugins":{"figma@m":[{"installPath":"HOME/.claude/plugins/figma"}]}}`,
		".claude/plugins/figma/.mcp.json":        `{"figma":{"type":"http","url":"https://mcp.figma.com/mcp"}}`,
		".claude.json": `{"mcpServers":{"linear":{"type":"http","url":"https://mcp.linear.app/mcp"},"odd":7},
			"projects":{"HOME/work/web":{"disabledMcpServers":["linear","plugin:figma:figma"],"mcpServers":{"linear":{"command":"x"}}},"HOME/gone":{"disabledMcpServers":["linear"]}}}`,
		"work/web/a":         "",
		".codex/config.toml": "[mcp_servers]\nmemory = { command = \"npx\", enabled = false }\n[mcp_servers.linear]\nurl = \"https://mcp.linear.app/mcp\"\n",
	})
	snap := h.read()
	var got []string
	for _, s := range snap.Servers {
		got = append(got, string(s.Source)+" "+s.Name+" "+string(s.ClaudeState)+" "+string(s.CodexState))
	}
	want := []string{"plugin figma on missing", "user linear on on", "local linear off notRead", "user memory missing off"}
	if !slices.Equal(got, want) {
		t.Fatalf("got %q\nwant %q", got, want)
	}
	web := h.dir + "/work/web"
	if s := snap.Servers[1]; !slices.Equal(s.OffIn, []string{web}) || !slices.Equal(s.ReplacedIn, []string{web}) {
		t.Errorf("linear: offIn %v, replacedIn %v", s.OffIn, s.ReplacedIn)
	}
	if !slices.Equal(snap.Servers[0].OffIn, []string{web}) || !slices.Equal(snap.Projects, []string{web}) {
		t.Errorf("figma offIn %v, projects %v", snap.Servers[0].OffIn, snap.Projects)
	}
	if len(snap.Problems) != 1 {
		t.Errorf("problems %q", snap.Problems)
	}
}

func TestUnreadableFilesAreNotEmpty(t *testing.T) {
	h := newHome(t, map[string]string{".claude.json": `{"mcpServers": {"a": fixture-secret`, ".codex/config.toml": "[mcp_servers.b]\ncommand = \"x\"\n"})
	snap := h.read()
	if snap.ClaudeKnown || len(snap.Servers) != 1 || snap.Servers[0].ClaudeState != Unknown || len(snap.Problems) != 1 {
		t.Fatalf("%+v", snap)
	}
	if strings.Contains(snap.Problems[0], "fixture-secret") {
		t.Fatal("a problem line quotes the file")
	}
}

func TestMasking(t *testing.T) {
	for _, tt := range []struct{ in, want string }{
		{"https://mcp.linear.app/mcp", "https://mcp.linear.app/mcp"},
		{"https://user:pass@h.example/x", "https://•••@h.example/x"},
		{"https://h.example/mcp?key=abc&team=x#frag", "https://h.example/mcp?key=•••&team=•••#•••"},
		{"https://h.example/s/4f9a8c7b6d5e4f3a2b1c/mcp", "https://h.example/s/•••/mcp"},
		{"https://h.example/${TEAM}/mcp?key=${KEY}", "https://h.example/${TEAM}/mcp?key=${KEY}"},
		{"https://h.example/?k=${KEY:-hunter2}", "https://h.example/?k=•••"},
		{"https://h.example/v2025-04-08/mcp", "https://h.example/v2025-04-08/mcp"},
	} {
		if got := maskURL(tt.in); got != tt.want {
			t.Errorf("maskURL(%q) = %q, want %q", tt.in, got, tt.want)
		}
	}
	for _, tt := range []struct {
		in   []string
		want string
	}{
		{[]string{"npx", "-y", "@modelcontextprotocol/server-filesystem", "/Users/x/work"}, "npx -y @modelcontextprotocol/server-filesystem /Users/x/work"},
		{[]string{"npx", "@playwright/mcp@latest"}, "npx @playwright/mcp@latest"},
		{[]string{"x", "--api-key", "hunter2"}, "x --api-key •••"},
		{[]string{"x", "--api-key=hunter2"}, "x --api-key=•••"},
		{[]string{"x", "--api-key", "--verbose"}, "x --api-key --verbose"},
		{[]string{"npx", "mcp-remote", "https://h/mcp", "--header", "X-Thing: hunter2"}, "npx mcp-remote https://h/mcp --header X-Thing:•••"},
		{[]string{"docker", "run", "-e", "DB=hunter2", "-e", "NAME", "img"}, "docker run -e DB=••• -e NAME img"},
		{[]string{"npx", "server-postgres", "postgresql://u:hunter2@localhost:5432/db"}, "npx server-postgres postgresql://•••@localhost:5432/db"},
		{[]string{"x", "a1b2c3d4e5f6a7b8c9d0"}, "x •••"},
		{[]string{"x", "sk-abcdefghijklmnopqrstuv"}, "x •••"},
		{[]string{"node", "/w/a1b2c3d4e5f6a7b8c9d0/index.js"}, "node /w/a1b2c3d4e5f6a7b8c9d0/index.js"},
		{[]string{"x", "/a1b2c3d4e5f6a7b8c9d0/k"}, "x /•••/k"},
		{[]string{"x", "--token", "${TOKEN}"}, "x --token ${TOKEN}"},
		{[]string{"x", "${A:-hunter2}"}, "x ${A:-•••}"},
	} {
		if got := strings.Join(maskArgs(tt.in), " "); got != tt.want {
			t.Errorf("maskArgs(%q) = %q, want %q", tt.in, got, tt.want)
		}
	}
}

func TestConvert(t *testing.T) {
	codex := func(text string) string {
		c := Convert(usage.Claude, "s", parse(t, text))
		if c.Refused != "" {
			return "refused"
		}
		out, err := toml.AppendTables(nil, c.Tables)
		if err != nil {
			t.Fatal(err)
		}
		return strings.TrimSpace(string(out)) + "|" + strings.Join(c.Drops, ",")
	}
	for _, tt := range []struct{ name, in, want string }{
		{"local", `{"command":"npx","args":["-y","p"],"env":{"K":"v","P":"${P}"},"timeout":5}`,
			"[mcp_servers.s]\ncommand = \"npx\"\nargs = [\"-y\", \"p\"]\nenv_vars = [\"P\"]\n\n[mcp_servers.s.env]\nK = \"v\"|timeout"},
		{"remote", `{"type":"http","url":"https://h/m","headers":{"X":"v","Y":"${Y}","Authorization":"Bearer ${T}"}}`,
			"[mcp_servers.s]\nurl = \"https://h/m\"\nbearer_token_env_var = \"T\"\n\n[mcp_servers.s.http_headers]\nX = \"v\"\n\n[mcp_servers.s.env_http_headers]\nY = \"Y\"|"},
		{"SSE", `{"type":"sse","url":"https://h"}`, "refused"},
		{"placeholder in an argument", `{"command":"x","args":["${HOME}/s"]}`, "refused"},
		{"placeholder under another name", `{"command":"x","env":{"A":"${B}"}}`, "refused"},
		{"headers from a script", `{"type":"http","url":"https://h","headersHelper":"x"}`, "refused"},
		{"an argument that is not text", `{"command":"x","args":[1]}`, "refused"},
	} {
		if got := codex(tt.in); got != tt.want {
			t.Errorf("%s: got %q\nwant %q", tt.name, got, tt.want)
		}
	}
	for _, tt := range []struct{ name, in, want string }{
		{"local", `{"command":"npx","args":["p"],"env":{"K":"v"},"env_vars":["P"],"enabled":false,"disabled_tools":["d"]}`,
			`{"type":"stdio","command":"npx","args":["p"],"env":{"K":"v","P":"${P}"}}|disabled_tools`},
		{"remote", `{"url":"https://h","http_headers":{"X":"v"},"env_http_headers":{"Y":"E"},"bearer_token_env_var":"T"}`,
			`{"type":"http","url":"https://h","headers":{"X":"v","Y":"${E}","Authorization":"Bearer ${T}"}}|`},
		{"own folder", `{"command":"x","cwd":"/a"}`, "refused"},
		{"text Claude Code would expand", `{"command":"x","env":{"A":"${B}"}}`, "refused"},
	} {
		c := Convert(usage.Codex, "s", parse(t, tt.in))
		got := "refused"
		if c.Refused == "" {
			text, err := ojson.PrettyStyled(c.JSON, "", "", false)
			if err != nil {
				t.Fatal(err)
			}
			got = strings.ReplaceAll(strings.ReplaceAll(text, `": `, `":`), "\n", "") + "|" + strings.Join(c.Drops, ",")
		}
		if got != tt.want {
			t.Errorf("%s: got %q\nwant %q", tt.name, got, tt.want)
		}
	}
	if Convert(usage.Codex, "my.server", parse(t, `{"command":"x"}`)).Refused == "" {
		t.Error("a name Claude Code does not take was converted")
	}
}

func TestRulesThatRunWithoutAsking(t *testing.T) {
	dir, other := "/w/api", "/w/web"
	server := Server{Source: User, Name: "linear", Claude: &Entry{}, ClaudeState: On, OffIn: []string{other}}
	allow := Rule{Rule: "mcp__linear__create_issue", Verdict: "allow", Scope: "project", Dir: &dir}
	for _, tt := range []struct {
		name  string
		rules []Rule
		want  int
	}{
		{"allowed", []Rule{allow}, 1},
		{"another server with the same start", []Rule{{Rule: "mcp__linear2__x", Verdict: "allow"}}, 0},
		{"denied everywhere", []Rule{allow, {Rule: "mcp__linear", Verdict: "deny", Scope: "global"}}, 0},
		{"asked by a wildcard", []Rule{allow, {Rule: "mcp__*", Verdict: "ask", Scope: "global"}}, 0},
		{"another tool is denied", []Rule{allow, {Rule: "mcp__linear__delete", Verdict: "deny", Scope: "global"}}, 1},
		{"denied in another project", []Rule{allow, {Rule: "mcp__linear", Verdict: "deny", Dir: &other}}, 1},
		{"allowed where it is turned off", []Rule{{Rule: "mcp__linear", Verdict: "allow", Dir: &other}}, 0},
		{"the whole server", []Rule{{Rule: "mcp__linear__*", Verdict: "allow"}}, 1},
	} {
		if _, free := rulesOf(server, tt.rules); len(free) != tt.want {
			t.Errorf("%s: %+v, want %d", tt.name, free, tt.want)
		}
	}
}

// No env or header value, and no secret in a command or address, is in what leaves the core.
func TestBuildHoldsNoSecret(t *testing.T) {
	h := newHome(t, map[string]string{
		".claude.json": `{"mcpServers":{"a":{"command":"node","args":["HOME/gone.js","--token","fixture-secret-1"],"env":{"K":"fixture-secret-2"}},
			"b":{"type":"http","url":"https://h.example/m?key=fixture-secret-3","headers":{"Authorization":"Bearer fixture-secret-4"}}}}`,
		".codex/config.toml": "[mcp_servers.my-c]\ncommand = \"x\"\n[mcp_servers.my-c.env]\nK = \"fixture-secret-5\"\n",
	})
	last := "2026-12-20"
	result := usage.Result{}
	result.Windows.Claude.Files, result.Windows.Codex.Files = 1, 1
	result.Totals.Claude.MCP = map[string]usage.NameUsage{"mcp__a__x": {Sessions: 1, Days: []string{last}, Last: &last}}
	rows := Build(h.r, h.read(), Input{Usage: &result, Now: time.Now(), FirstSeen: map[string]float64{}})
	data, err := json.Marshal(rows)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "fixture-secret") {
		t.Fatalf("a secret is on the wire: %s", data)
	}
	a, c := rows.Servers[0], rows.Servers[2]
	if cell := a.Cells["claude"]; cell.Last == nil || *cell.Last != last || len(cell.Definition.ScriptMissing) != 1 {
		t.Errorf("a: %+v %+v", cell, cell.Definition)
	}
	if copied := a.Cells["codex"].Copy; copied == nil || !copied.OK || *copied.Carries != 1 {
		t.Errorf("copy of a: %+v", copied)
	}
	if cell := c.Cells["codex"]; cell.Use != "unmeasurable" {
		t.Errorf("a name Codex rewrites reads as %q", cell.Use)
	}
}
