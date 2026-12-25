package detect

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"winch.spacevibe.dev/core/internal/cliregistry"
	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/roots"
)

type machine struct {
	t    *testing.T
	home string
	cfg  config.Config
}

func newMachine(t *testing.T) *machine {
	home := t.TempDir()
	return &machine{t: t, home: home, cfg: config.Config{Test: true, UserHome: home}}
}

func (m *machine) folder(path string) {
	m.t.Helper()
	if err := os.MkdirAll(filepath.Join(m.home, path), 0o755); err != nil {
		m.t.Fatal(err)
	}
}

func (m *machine) file(path string, mode os.FileMode) {
	m.t.Helper()
	m.folder(filepath.Dir(path))
	if err := os.WriteFile(filepath.Join(m.home, path), []byte("#!/bin/sh\n"), mode); err != nil {
		m.t.Fatal(err)
	}
}

func (m *machine) link(path, target string) {
	m.t.Helper()
	m.folder(filepath.Dir(path))
	if err := os.Symlink(filepath.Join(m.home, target), filepath.Join(m.home, path)); err != nil {
		m.t.Fatal(err)
	}
}

func (m *machine) read() map[cliregistry.ID]Agent {
	m.t.Helper()
	r, err := roots.Resolve(m.cfg, "/nonexistent-real-home")
	if err != nil {
		m.t.Fatal(err)
	}
	out := map[cliregistry.ID]Agent{}
	for _, a := range Read(m.cfg, r) {
		out[a.ID] = a
	}
	return out
}

func (m *machine) want(id cliregistry.ID, state State, program string) {
	m.t.Helper()
	if program != "" {
		program = filepath.Join(m.home, program)
	}
	if a := m.read()[id]; a.State != state || a.Program != program {
		m.t.Errorf("%s: state %q, program %q; want %q, %q", id, a.State, a.Program, state, program)
	}
}

// The spec's acceptance row: the folders of three agents and the program of a fourth on a fake PATH.
func TestFindsExactlyWhatIsThere(t *testing.T) {
	m := newMachine(t)
	m.folder(".claude")
	m.folder(".codex")
	m.folder(".qwen")
	m.file("tools/opencode", 0o755)
	m.cfg.Path = "relative:" + filepath.Join(m.home, "tools")
	for id, a := range m.read() {
		want := Absent
		switch id {
		case "claude", "codex", "qwen":
			want = FolderOnly
		case "opencode":
			want = Program
		}
		if a.State != want {
			t.Errorf("%s: %q, want %q", id, a.State, want)
		}
	}
}

func TestListsTheRegistryFirst(t *testing.T) {
	r, err := roots.Resolve(newMachine(t).cfg, "/nonexistent-real-home")
	if err != nil {
		t.Fatal(err)
	}
	found := Read(config.Config{Test: true}, r)
	if len(found) != 10 {
		t.Fatalf("%d agents, want the ten of MC4", len(found))
	}
	for i, c := range cliregistry.All() {
		if found[i].ID != c.ID || found[i].Name != c.Name {
			t.Errorf("place %d is %s %q, the registry has %s %q", i, found[i].ID, found[i].Name, c.ID, c.Name)
		}
	}
}

func TestWhatIsNoProgram(t *testing.T) {
	m := newMachine(t)
	m.folder(".claude")
	m.link(".local/bin/claude", ".local/share/claude/versions/1") // its target was deleted
	m.want("claude", FolderOnly, "")
	m.file(".bun/bin/claude", 0o644)
	m.folder(".volta/bin/claude")
	m.want("claude", FolderOnly, "")
	m.file(".local/share/claude/versions/1", 0o755)
	m.want("claude", Program, ".local/bin/claude")
}

func TestLooksWhereAShortPATHDoesNot(t *testing.T) {
	m := newMachine(t)
	m.cfg.Path = "/usr/bin:/bin"
	m.file(".nvm/versions/node/v24.1.0/bin/codex", 0o755)
	m.want("codex", Program, ".nvm/versions/node/v24.1.0/bin/codex")
}

func TestANameAnotherToolUsesNeedsTheFolder(t *testing.T) {
	m := newMachine(t)
	m.file(".local/bin/goose", 0o755)
	m.want("goose", Absent, "")
	m.folder(".config/goose")
	m.want("goose", Program, ".local/bin/goose")
}

func TestAFolderOfAnotherProductIsNoSign(t *testing.T) {
	m := newMachine(t)
	m.folder(".cursor/extensions")
	m.folder(".gemini")
	m.want("cursor", Absent, "")
	m.want("antigravity", Absent, "")
	m.file(".cursor/cli-config.json", 0o600)
	m.want("cursor", FolderOnly, "")
}

func TestACommandThatLeadsToGrokBuildIsNotCursor(t *testing.T) {
	m := newMachine(t)
	m.file(".grok/bin/agent-host", 0o755)
	m.link(".local/bin/cursor-agent", ".grok/bin/agent-host")
	m.want("cursor", Absent, "")
	if err := os.Remove(filepath.Join(m.home, ".local/bin/cursor-agent")); err != nil {
		t.Fatal(err)
	}
	m.file(".local/share/cursor-agent/versions/1/cursor-agent", 0o755)
	m.link(".local/bin/cursor-agent", ".local/share/cursor-agent/versions/1/cursor-agent")
	m.want("cursor", Program, ".local/bin/cursor-agent")
}

// A test must give the same answer on every machine, and must not look into the real home (S-R1).
func TestUnderTestOnlyTheTestsHomeIsSearched(t *testing.T) {
	m := newMachine(t)
	m.cfg.Path = "/usr/bin:" + m.home + "-other"
	r := roots.Roots{Home: m.home}
	for _, dir := range programDirs(m.cfg, r) {
		if rel, err := filepath.Rel(m.home, dir); err != nil || !filepath.IsLocal(rel) {
			t.Errorf("%s is outside the test's home", dir)
		}
	}
	m.cfg.Test = false
	if dirs := programDirs(m.cfg, r); !slices.Contains(dirs, "/opt/homebrew/bin") || !slices.Contains(dirs, "/usr/bin") {
		t.Errorf("the app searches only %v", dirs)
	}
}
