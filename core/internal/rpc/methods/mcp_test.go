package methods

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/proc"
	"winch.spacevibe.dev/core/internal/roots"
)

// Claude Code keeps settings.local.json at the root of a repository, so a rule there holds in a project under it, and
// only there when the root itself is no project. The same rule in both files counts once, and a folder without session
// logs counts too.
func TestMCPRowsReadsRulesAtTheRepositoryRoot(t *testing.T) {
	dir := t.TempDir()
	for name, text := range map[string]string{
		"repo/.git/HEAD":                       "",
		"repo/.claude/settings.local.json":     `{"permissions":{"allow":["mcp__db__*"]}}`,
		"repo/sub/README":                      "",
		".claude/settings.json":                "{}",
		".claude.json":                         `{"mcpServers":{"db":{"command":"x"}},"projects":{"HOME/repo/sub":{},"HOME/solo/":{},"HOME/repo/sub/README":{}}}`,
		"solo/.claude/settings.local.json":     `{"permissions":{"allow":["mcp__db__solo"]}}`,
		"repo/sub/.claude/settings.local.json": `{"permissions":{"allow":["mcp__db__*"]}}`,
	} {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(strings.ReplaceAll(text, "HOME", dir)), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	cfg := config.Config{Test: true, UserHome: dir}
	r, err := roots.Resolve(cfg, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := New(cfg, r, proc.NewFixture(nil, nil, nil, 0), nil)
	defer s.Close()
	rows, err := s.mcpRows(context.Background(), none{})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows.Servers) != 1 || len(rows.Problems) != 0 || !rows.RulesRead || !rows.ClaudeRead {
		t.Fatalf("%+v", rows)
	}
	runs := rows.Servers[0].RunsWithoutAsking
	if len(runs) != 2 || len(rows.Servers[0].Rules) != 2 || *runs[0].Dir != filepath.Join(dir, "repo/sub") || *runs[1].Dir != filepath.Join(dir, "solo") {
		t.Fatalf("%+v", runs)
	}
}

// A settings file that could have approved a shared server is named, also where the rules accept it.
func TestMCPRowsNamesAnUnreadApprovalFile(t *testing.T) {
	dir := t.TempDir()
	for name, text := range map[string]string{
		".claude/settings.json":         "{}",
		".claude.json":                  `{"projects":{"HOME/w":{}}}`,
		"w/.mcp.json":                   `{"mcpServers":{"db":{"command":"x"}}}`,
		"w/.claude/settings.local.json": "",
	} {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(strings.ReplaceAll(text, "HOME", dir)), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	cfg := config.Config{Test: true, UserHome: dir}
	r, err := roots.Resolve(cfg, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := New(cfg, r, proc.NewFixture(nil, nil, nil, 0), nil)
	defer s.Close()
	rows, err := s.mcpRows(context.Background(), none{})
	if err != nil {
		t.Fatal(err)
	}
	if rows.ClaudeRead || len(rows.Problems) != 1 || !strings.Contains(rows.Problems[0], "settings.local.json") {
		t.Fatalf("%+v", rows)
	}
}

// A credential in a rule stays in the core (S-R3), while the raw text still finds the server.
func TestMCPRowsMasksCredentialsInRules(t *testing.T) {
	dir := t.TempDir()
	for name, text := range map[string]string{
		".claude/settings.json": `{"permissions":{"allow":["mcp__db__query(password=hunter2one)","mcp__db__query(password=hunter2two)"],"deny":["mcp__*(--password hunter2deny)"]}}`,
		".claude.json":          `{"mcpServers":{"db":{"command":"x"}}}`,
	} {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	cfg := config.Config{Test: true, UserHome: dir}
	r, err := roots.Resolve(cfg, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := New(cfg, r, proc.NewFixture(nil, nil, nil, 0), nil)
	defer s.Close()
	rows, err := s.mcpRows(context.Background(), none{})
	if err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(rows)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(data), "hunter2") {
		t.Fatalf("a credential is on the wire: %s", data)
	}
	if db := rows.Servers[0]; len(db.Rules) != 2 || len(db.RunsWithoutAsking) != 1 {
		t.Fatalf("%+v", db)
	}
}
