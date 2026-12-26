package mcp

import (
	"encoding/json"
	"maps"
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

func TestShowURL(t *testing.T) {
	for _, tt := range []struct {
		in, want string
		hidden   bool
	}{
		{"https://mcp.linear.app/mcp", "https://mcp.linear.app/mcp", false},
		{"https://api.githubcopilot.com/mcp/", "https://api.githubcopilot.com/mcp/", false},
		{"http://localhost:3000/api/v1/sse", "http://localhost:3000/api/v1/sse", false},
		{"http://[::1]:80", "http://[::1]:80", false},
		{"https://h.example/${TEAM}/mcp", "https://h.example/${TEAM}/mcp", false},
		{"${BASE}/mcp", "${BASE}/mcp", false},
		{"${BASE}/mcp?k=hunter2", "${BASE}/mcp", true},
		{"https://user:hunter2@h.example/mcp", "https://h.example/mcp", true},
		{"https://h.example/mcp?key=hunter2#x", "https://h.example/mcp", true},
		{"https://h.example/s/hunter2/mcp", "https://h.example/…", true},
		{"https://h.example/mcp;jsessionid=hunter2", "https://h.example/mcp", true},
		{"https://me:hunt;er2@h.example/mcp", "https://•••", true},
		{"https://u:12/hunter2@h/m", "https://•••", true},
		{"https://u:hunter#2@h/m", "https://•••", true},
		{"https://sk-abcdefghijklmnopqrstuvwx1.h.io/mcp", "https://•••", true},
		{"https://token=abcdefghij/mcp", "https://•••", true},
		{"https://h;password=hunter2/mcp", "https://h", true},
		{"https://server.example.ai/@scope/fetch/mcp?key=hunter2", "https://server.example.ai/…", true},
		{"https://u:x/@hunter2@h.example/m", "https://•••", true},
		{"https://h.example/mcp?user=me@hunter2", "https://•••", true},
		{"https:/h/m?a=hunter2", "•••", true},
		{"postgres://u:hunter2@h/db", "•••", true},
		{"hunter2", "•••", true},
	} {
		got, host, hidden := showURL(tt.in)
		if got != tt.want || hidden != tt.hidden || strings.Contains(got+host, "hunter2") {
			t.Errorf("showURL(%q) = %q, %v, want %q, %v", tt.in, got, hidden, tt.want, tt.hidden)
		}
	}
}

func TestShowCommand(t *testing.T) {
	for _, tt := range []struct {
		in     []string
		want   string
		hidden int
	}{
		{[]string{"npx", "-y", "@upstash/context7-mcp"}, "npx -y @upstash/context7-mcp", 0},
		{[]string{"npx", "@playwright/mcp@latest"}, "npx @playwright/mcp@latest", 0},
		{[]string{"npx", "-y", "@modelcontextprotocol/server-filesystem", "/Users/x/work"}, "npx -y @modelcontextprotocol/server-filesystem", 1},
		{[]string{"npx", "mcp-remote", "https://h/mcp", "--header", "X: hunter2"}, "npx mcp-remote", 3},
		{[]string{"npx", "--key", "hunter2", "pkg"}, "npx", 3},
		{[]string{"npx", "a1b2c3d4e5f6a7b8c9d0"}, "npx", 1},
		{[]string{"uvx", "mcp-server-git==1.2.3", "--repo", "/w"}, "uvx mcp-server-git==1.2.3", 2},
		{[]string{"uv", "run", "server.py"}, "uv run server.py", 0},
		{[]string{"uv", "--directory", "/w", "run", "x"}, "uv", 4},
		{[]string{"node", "/w/a1b2c3d4e5f6a7b8c9d0/index.js", "hunter2"}, "node /w/a1b2c3d4e5f6a7b8c9d0/index.js", 1},
		{[]string{"node", "/w/x.js?key=hunter2.js"}, "node", 1},
		{[]string{"python3.12", "-u", "-m", "my.server", "--pin", "1"}, "python3.12 -u -m my.server", 2},
		{[]string{"docker", "run", "-i", "--rm", "-e", "DB=hunter2", "--env=K=hunter2", "ghcr.io/github/mcp:v1", "stdio"}, "docker run -i --rm ghcr.io/github/mcp:v1", 4},
		{[]string{"docker", "run", "--label", "hunter2", "img"}, "docker run", 3},
		{[]string{"sh", "-c", "ssh host 'npx srv --key hunter2'"}, "sh", 2},
		{[]string{"/usr/bin/npx x --key hunter2"}, "/usr/bin/npx", 3},
		{[]string{"npx -y mcp-remote --token", "hunter2"}, "npx", 4},
		{[]string{"docker run --name", "hunter2", "img"}, "docker", 4},
		{[]string{"/gone/My App/bin", "hunter2"}, "/gone/My", 2},
		{[]string{"TOKEN=hunter2", "x"}, "•••", 1},
		{[]string{"sk-abcdefghijklmnopqrstuv"}, "•••", 0},
		{[]string{"${HOME}/bin/x", "hunter2"}, "${HOME}/bin/x", 1},
		{[]string{"github-mcp", "hunter2"}, "github-mcp", 1},
		{[]string{""}, "•••", 0},
		{[]string{"  "}, "•••", 1},
	} {
		if got, hidden := showCommand(tt.in); got != tt.want || hidden != tt.hidden {
			t.Errorf("showCommand(%q) = %q, %d, want %q, %d", tt.in, got, hidden, tt.want, tt.hidden)
		}
	}
}

func TestSameDefinition(t *testing.T) {
	for _, tt := range []struct {
		name, claude, codex string
		want                bool
	}{
		{"local", `{"command":"x","args":["a"],"env":{"K":"v","P":"${P}"}}`, `{"command":"x","args":["a"],"env":{"K":"v"},"env_vars":["P"]}`, true},
		{"no type and no args", `{"type":"stdio","command":"x"}`, `{"command":"x","enabled":false}`, true},
		{"remote", `{"type":"http","url":"https://h","headers":{"authorization":"Bearer ${T}"}}`, `{"url":"https://h","bearer_token_env_var":"T"}`, true},
		{"another hidden argument", `{"command":"x","args":["a"]}`, `{"command":"x","args":["b"]}`, false},
		{"another value", `{"command":"x","env":{"K":"v"}}`, `{"command":"x","env":{"K":"w"}}`, false},
		{"headers from a script", `{"type":"http","url":"https://h","headersHelper":"x"}`, `{"url":"https://h"}`, false},
		{"a setting of one agent", `{"command":"x"}`, `{"command":"x","enabled_tools":["a"]}`, false},
		{"a value that is not text", `{"command":"x","env":{"PORT":5}}`, `{"command":"x"}`, false},
		{"local and remote", `{"command":"x"}`, `{"url":"https://h"}`, false},
	} {
		if got := sameDefinition(parse(t, tt.claude), parse(t, tt.codex)); got != tt.want {
			t.Errorf("%s: %v", tt.name, got)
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
			`{"type":"stdio","command":"npx","args":["p"],"env":{"K":"v","P":"${P}"}}|disabled_tools,its turned-off state (the copy is on)`},
		{"remote", `{"url":"https://h","http_headers":{"X":"v"},"env_http_headers":{"Y":"E"},"bearer_token_env_var":"T"}`,
			`{"type":"http","url":"https://h","headers":{"X":"v","Y":"${E}","Authorization":"Bearer ${T}"}}|`},
		{"a value and a variable of one name", `{"command":"x","env":{"P":"v"},"env_vars":["P"]}`, `{"type":"stdio","command":"x","args":[],"env":{"P":"v"}}|`},
		{"a key where a variable's name belongs", `{"url":"https://h","bearer_token_env_var":"ab-cd"}`, "refused"},
		{"one header twice", `{"url":"https://h","http_headers":{"authorization":"v"},"bearer_token_env_var":"T"}`, "refused"},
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
	dir, other, clone := "/w/api", "/w/web", "/w/clone"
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
		{"denied by a pattern", []Rule{allow, {Rule: "mcp__linear__create_*", Verdict: "deny"}}, 0},
		{"asked by a pattern over servers", []Rule{allow, {Rule: "mcp__*__create_issue", Verdict: "ask"}}, 0},
		{"a pattern for other tools", []Rule{allow, {Rule: "mcp__linear__get_*", Verdict: "deny"}}, 1},
		{"a deny of some calls only", []Rule{allow, {Rule: "mcp__linear__create_issue(team:x)", Verdict: "deny"}}, 1},
		{"brought by a folder nobody trusted", []Rule{{Rule: "mcp__linear", Verdict: "allow", Scope: "project", Dir: &clone}}, 0},
		{"the person's own rule there", []Rule{{Rule: "mcp__linear", Verdict: "allow", Scope: "local", Dir: &clone}}, 1},
		{"many stars", []Rule{{Rule: "mcp__linear__" + strings.Repeat("a", 480), Verdict: "allow"}, {Rule: "mcp__linear*a*a*a*a*a*a*b", Verdict: "deny"}}, 1},
		{"the whole server", []Rule{{Rule: "mcp__linear__*", Verdict: "allow"}}, 1},
	} {
		if _, free := rulesOf(server, tt.rules, func(d string) bool { return d != "/w/clone" }); len(free) != tt.want {
			t.Errorf("%s: %+v, want %d", tt.name, free, tt.want)
		}
	}
}

// No env or header value, and no secret in a command or address, is in what leaves the core.
func TestBuildHoldsNoSecret(t *testing.T) {
	h := newHome(t, map[string]string{
		".claude.json": `{"mcpServers":{"a":{"command":"node","args":["HOME/gone.js","--token","fixture-secret-1"],"env":{"K":"fixture-secret-2"}},
			"b":{"type":"http","url":"https://h.example/m?key=fixture-secret-3","headers":{"Authorization":"Bearer fixture-secret-4"}}}}`,
		".codex/config.toml": "[mcp_servers.my-c]\ncommand = \"x\"\n[mcp_servers.my-c.env]\nK = \"fixture-secret-5\"\n[mcp_servers.pasted]\nurl = \"https://h\"\nbearer_token_env_var = \"fixture-secret-6\"\n",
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

func TestServersClaudeCodeDoesNotLoad(t *testing.T) {
	h := newHome(t, map[string]string{
		".claude/settings.json":                  `{"enabledPlugins":{"figma@m":true}}`,
		".claude/plugins/installed_plugins.json": `{"plugins":{"figma@m":[{"installPath":"HOME/.claude/plugins/figma"}]}}`,
		".claude/plugins/figma/.mcp.json":        `{"figma":{"type":"http","url":"https://MCP.figma.com:443/mcp/"},"other":{"command":"x"}}`,
		".claude.json": `{"mcpServers":{"mine":{"type":"http","url":"https://mcp.figma.com/mcp"},"untyped":{"url":"https://h/m"},
			"workspace":{"command":"x"},"empty":{"type":"http","url":""}}}`,
	})
	got := map[string]State{}
	for _, s := range h.read().Servers {
		got[s.Name] = s.ClaudeState
		if (s.Skipped != "") != (s.ClaudeState == Skipped) {
			t.Errorf("%s: %s, %q", s.Name, s.ClaudeState, s.Skipped)
		}
	}
	want := map[string]State{"figma": Skipped, "other": On, "mine": On, "untyped": Skipped, "workspace": Skipped, "empty": Skipped}
	if !maps.Equal(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

// Claude Code keeps settings.local.json at the root of a repository, for a worktree at the main checkout's.
func TestApprovalAtTheRepositoryRoot(t *testing.T) {
	h := newHome(t, map[string]string{
		"app/.git/HEAD":                   "",
		"app/.claude/settings.local.json": `{"enabledMcpjsonServers":["db"]}`,
		"app/pkg/.mcp.json":               `{"mcpServers":{"db":{"command":"x"}}}`,
		"app-feature/.git":                "gitdir: HOME/app/.git/worktrees/feature\n",
		"app-feature/.mcp.json":           `{"mcpServers":{"db":{"command":"x"}}}`,
		".claude.json":                    `{"projects":{"HOME/app/pkg":{"hasTrustDialogAccepted":true},"HOME/app-feature":{"hasTrustDialogAccepted":true}}}`,
	})
	servers := h.read().Servers
	if len(servers) != 2 || servers[0].ClaudeState != On || servers[1].ClaudeState != On {
		t.Fatalf("%+v", servers)
	}
}

func TestLastUsedOfOneName(t *testing.T) {
	h := newHome(t, map[string]string{
		".claude.json":       `{"mcpServers":{"db":{"command":"x"},"solo":{"command":"y"}},"projects":{"HOME/web":{}}}`,
		"web/.mcp.json":      `{"mcpServers":{"db":{"command":"z"}}}`,
		".codex/config.toml": "[mcp_servers.solo]\ncommand = \"y\"\n",
	})
	last := "2026-12-20"
	result := usage.Result{}
	result.Windows.Claude.Files, result.Windows.Codex.Files = 1, 1
	result.Totals.Claude.MCP = map[string]usage.NameUsage{"mcp__db__x": {Sessions: 1, Days: []string{last}, Last: &last}}
	snap := h.read()
	now := time.Now()
	seen := map[string]float64{snap.Servers[2].seenID(usage.Codex): float64(now.UnixMilli())}
	build := func() []Row { return Build(h.r, h.read(), Input{Usage: &result, Now: now, FirstSeen: seen}).Servers }
	rows := build()
	if user, waiting := rows[0].Cells["claude"], rows[1].Cells["claude"]; user.Use != "counted" || user.Last == nil || waiting.Use != "unmeasurable" {
		t.Errorf("a server that never started takes a day: %+v %+v", user, waiting)
	}
	if solo := rows[2].Cells; solo["codex"].Note == "" || solo["claude"].Note != "" {
		t.Errorf("only the fresh copy is new: %+v", solo)
	}
	result.Unreadable = []usage.CLI{usage.Claude, usage.Codex}
	unread := build()
	if solo := unread[2].Cells; solo["claude"].Use != "unmeasurable" || !solo["claude"].Partial || solo["codex"].Note == "" || unread[0].Cells["claude"].Use != "counted" {
		t.Errorf("a log could not be read: %+v", unread)
	}
	result.Unreadable = nil
	h.write(".claude/settings.json", `{"enabledMcpjsonServers":["db"]}`)
	for _, row := range build()[:2] {
		if row.Cells["claude"].Use != "unmeasurable" {
			t.Errorf("two servers of one name: %+v", row.Cells["claude"])
		}
	}
}

// A server of one project: a deny there beats an allow rule for everywhere.
func TestProjectDenyOnAProjectServer(t *testing.T) {
	dir := "/w/api"
	server := Server{Source: Local, Name: "db", Project: dir, Claude: &Entry{}, ClaudeState: On}
	_, free := rulesOf(server, []Rule{{Rule: "mcp__db__*", Verdict: "allow"}, {Rule: "mcp__db", Verdict: "deny", Dir: &dir}}, func(string) bool { return true })
	if len(free) != 0 {
		t.Fatalf("%+v", free)
	}
}

// A plugin's server the person's own one stands in for loads where that one is off, so an allow rule counts there.
func TestPluginTwinRunsWhereTheOwnServerIsOff(t *testing.T) {
	h := newHome(t, map[string]string{
		".claude/settings.json":                  `{"enabledPlugins":{"p@m":true}}`,
		".claude/plugins/installed_plugins.json": `{"plugins":{"p@m":[{"installPath":"HOME/.claude/plugins/p"}]}}`,
		".claude/plugins/p/.mcp.json":            `{"l":{"type":"http","url":"https://h.example/mcp"}}`,
		".claude.json":                           `{"mcpServers":{"l":{"type":"http","url":"https://h.example/mcp"}},"projects":{"HOME/w":{"disabledMcpServers":["l"]}}}`,
		"w/a":                                    "",
	})
	rows := Build(h.r, h.read(), Input{Now: time.Now(), Rules: []Rule{{Rule: "mcp__plugin_p_l", Verdict: "allow", Scope: "global"}}})
	for _, row := range rows.Servers {
		if row.Source == FromPlugin && (len(row.RunsWithoutAsking) != 1 || *row.RunsWithoutAsking[0].Dir != h.dir+"/w") {
			t.Fatalf("%+v", row.RunsWithoutAsking)
		}
	}
	h.write(".claude.json", `{"mcpServers":{"l":{"type":"http","url":"https://h.example/mcp"},"m":{"type":"http","url":"https://h.example/mcp"}},"projects":{"HOME/w":{"disabledMcpServers":["l"]}}}`)
	for _, s := range h.read().Servers {
		if len(s.loadsIn) != 0 {
			t.Errorf("%s loads in %v beside the second own server", s.Name, s.loadsIn)
		}
	}
	h.write(".claude/plugins/installed_plugins.json", "{")
	if Build(h.r, h.read(), Input{Now: time.Now()}).ClaudeRead {
		t.Error("an unreadable plugin list counts as read")
	}
	h.write("w/.mcp.json", `{"mcpServers":{"db":{"command":"x"}}}`)
	h.write("w/.claude/settings.local.json", "{")
	h.write(".claude/plugins/installed_plugins.json", `{"plugins":{}}`)
	if Build(h.r, h.read(), Input{Now: time.Now()}).ClaudeRead {
		t.Error("an unreadable approval file counts as read")
	}
}

func TestMeetAndCovers(t *testing.T) {
	for _, tt := range []struct {
		a, b           string
		meet, a2b, b2a bool // covers(a, b), covers(b, a)
	}{
		{"a", "a", true, true, true},
		{"a", "b", false, false, false},
		{"a*", "ab", true, true, false},
		{"*b", "a*", true, false, false},
		{"a*c", "ab*", true, false, false},
		{"a*b*c", "axbxc", true, true, false},
		{"a*b", "a*c", false, false, false},
		{"*", "a*b", true, true, false},
		{"a*a", "a", false, false, false},
		{"", "*", true, false, true},
	} {
		if m, x, y := meet(tt.a, tt.b), covers(tt.a, tt.b), covers(tt.b, tt.a); m != tt.meet || meet(tt.b, tt.a) != m || x != tt.a2b || y != tt.b2a {
			t.Errorf("%q %q: meet %v, covers %v %v", tt.a, tt.b, m, x, y)
		}
	}
}

// What stands in args without being text is counted, and a key in place of a variable's name is masked.
func TestDefinitionOfOddShapes(t *testing.T) {
	d := Entry{Raw: parse(t, `{"command":"x","args":["a",5]}`)}.definition(usage.Claude)
	if d.HiddenArgs != 2 {
		t.Errorf("a number: %+v", d)
	}
	if d = (Entry{Raw: parse(t, `{"command":"x","args":"--key hunter2"}`)}).definition(usage.Claude); d.HiddenArgs != 1 {
		t.Errorf("text: %+v", d)
	}
	d = Entry{Raw: parse(t, `{"url":"https://h","bearer_token_env_var":"supersecretpass"}`)}.definition(usage.Codex)
	if d.Hidden[0].From != "•••" {
		t.Errorf("a key: %+v", d.Hidden)
	}
}

// Whatever a definition holds: no panic, and a marked word shows only where the program, package or script stands.
func FuzzShow(f *testing.F) {
	for _, seed := range []string{`a "b c"d`, `--x="a b"`, "a\vb", "https://u:p@h/x?k=v#f", "https://sk-abcdefghijklmnopqrstuvwx.h/x", "docker", "-e", ""} {
		f.Add("npx", seed, "x")
	}
	f.Fuzz(func(t *testing.T, a, b, c string) {
		words := []string{a, b, c}
		if shown, hidden := showCommand(words); shown == "" || hidden < 0 || hidden > len(words)+len(strings.Fields(a)) {
			t.Fatalf("%q %d", shown, hidden)
		}
		if shown, _, hidden := showURL("https://h.example/mcp?" + b); b != "" && (!hidden && shown != "https://h.example/mcp") {
			t.Fatalf("%q", shown)
		}
		showURL(b)
	})
}
