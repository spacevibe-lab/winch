package cliswitch

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/mutate"
	"winch.spacevibe.dev/core/internal/roots"
)

// TestMain arms the real-home write guard: every test here writes only under t.TempDir() (S-R1).
func TestMain(m *testing.M) {
	fsx.InstallWriteGuard(config.Config{Test: true})
	os.Exit(m.Run())
}

func newService(t *testing.T) (*Service, roots.Roots) {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{Test: true, UserHome: root, ClaudeConfigDir: root + "/.claude", CodexHome: root + "/.codex", Home: root + "/.spacevibe"}
	r, err := roots.Resolve(cfg, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return NewService(r), r
}

func wantOff(t *testing.T, s *Service, want ...string) {
	t.Helper()
	off, problem := s.Off()
	if problem != "" || off == nil || !slices.Equal(off, want) {
		t.Fatalf("off = %#v (%q), want %q", off, problem, want)
	}
}

func wantStatus(t *testing.T, err error, want int) {
	t.Helper()
	if e, ok := coreerr.As(err); !ok || e.Status != want {
		t.Fatalf("error %v, want status %d", err, want)
	}
}

func TestTurnOffAndOnAndUndo(t *testing.T) {
	s, r := newService(t)
	wantOff(t, s)
	res, err := s.SetOn(t.Context(), SetParams{CLI: "codex"})
	if err != nil {
		t.Fatal(err)
	}
	if res.Entry.Label != "Turned off Codex" || res.Entry.Count != 1 {
		t.Fatalf("entry %+v", res.Entry)
	}
	wantOff(t, s, "codex")
	if info, err := os.Stat(filepath.Join(r.Data, OffFile)); err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("the list file: %v %v, want 0600", info, err)
	}

	// Refusals write nothing and record nothing.
	_, err = s.SetOn(t.Context(), SetParams{CLI: "codex"})
	wantStatus(t, err, coreerr.StatusConflict)
	_, err = s.SetOn(t.Context(), SetParams{CLI: "claude", On: true})
	wantStatus(t, err, coreerr.StatusConflict)
	for _, id := range []string{"", "cursor", "../codex"} {
		_, err = s.SetOn(t.Context(), SetParams{CLI: id})
		wantStatus(t, err, coreerr.StatusBadRequest)
	}

	on, err := s.SetOn(t.Context(), SetParams{CLI: "codex", On: true})
	if err != nil || on.Entry.Label != "Turned on Codex" {
		t.Fatalf("%+v %v", on, err)
	}
	wantOff(t, s)
	j := mutate.NewService(r)
	if hist, err := j.History(t.Context()); err != nil || len(hist.Entries) != 2 {
		t.Fatalf("history %+v %v, want the two changes", hist, err)
	}
	if _, err := j.Undo(t.Context(), mutate.IDParams{ID: on.Entry.ID}); err != nil {
		t.Fatal(err)
	}
	wantOff(t, s, "codex")
	if _, err := j.Undo(t.Context(), mutate.IDParams{ID: res.Entry.ID}); err != nil {
		t.Fatal(err)
	}
	wantOff(t, s)
}

// An agent that only a newer version reads stays off when this one changes the list.
func TestAnUnknownIDIsKept(t *testing.T) {
	s, r := newService(t)
	if err := os.MkdirAll(r.Data, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(r.Data, OffFile), []byte(`{"version":1,"off":["droid"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SetOn(t.Context(), SetParams{CLI: "claude"}); err != nil {
		t.Fatal(err)
	}
	wantOff(t, s, "droid", "claude")
}

func TestABrokenListTurnsNothingOffAndIsNeverReplaced(t *testing.T) {
	for name, text := range map[string]string{
		"no JSON": "off", "newer": `{"version":2,"off":[]}`, "no list": `{"version":1}`, "more": `{"version":1,"off":[]} x`,
		"other key": `{"version":1,"off":[],"pins":[]}`, "bad id": `{"version":1,"off":["../x"]}`, "empty": "",
	} {
		t.Run(name, func(t *testing.T) {
			s, r := newService(t)
			path := filepath.Join(r.Data, OffFile)
			if err := os.MkdirAll(r.Data, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
				t.Fatal(err)
			}
			off, problem := s.Off()
			if len(off) != 0 || !strings.HasPrefix(problem, path) {
				t.Fatalf("off = %q, problem %q", off, problem)
			}
			_, err := s.SetOn(t.Context(), SetParams{CLI: "codex"})
			wantStatus(t, err, coreerr.StatusConflict)
			if now, _ := os.ReadFile(path); string(now) != text {
				t.Fatalf("the file now holds %q", now)
			}
		})
	}
}

func TestALinkInPlaceOfTheListIsLeftAlone(t *testing.T) {
	s, r := newService(t)
	target := filepath.Join(r.Home, "elsewhere.json")
	if err := os.MkdirAll(r.Data, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(target, []byte(`{"version":1,"off":["codex"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(r.Data, OffFile)); err != nil {
		t.Fatal(err)
	}
	if off, problem := s.Off(); len(off) != 0 || problem == "" {
		t.Fatalf("off = %q, problem %q", off, problem)
	}
	_, err := s.SetOn(t.Context(), SetParams{CLI: "codex", On: true})
	wantStatus(t, err, coreerr.StatusConflict)
}
