package methods

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/proc"
	"winch.spacevibe.dev/core/internal/roots"
)

// Claude Code keeps settings.local.json at the root of a repository, so a rule there holds in a project under it, and
// only there when the root itself is no project.
func TestMCPRowsReadsRulesAtTheRepositoryRoot(t *testing.T) {
	dir := t.TempDir()
	for name, text := range map[string]string{
		"repo/.git/HEAD":                   "",
		"repo/.claude/settings.local.json": `{"permissions":{"allow":["mcp__db__*"]}}`,
		"repo/sub/README":                  "",
		".claude/settings.json":            "{}",
		".claude.json":                     `{"mcpServers":{"db":{"command":"x"}},"projects":{"HOME/repo/sub":{}}}`,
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
	if len(runs) != 1 || runs[0].Dir == nil || *runs[0].Dir != filepath.Join(dir, "repo/sub") {
		t.Fatalf("%+v", runs)
	}
}
