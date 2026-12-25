package clean

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/mutate"
	"winch.spacevibe.dev/core/internal/usage"
)

// crashUndo runs the Undo of id and ends it at the first write to a path that at accepts, what a core that died there
// leaves on disk.
func (h *home) crashUndo(id string, at func(path string) bool) {
	h.t.Helper()
	crashed := false
	fsx.SetWriteGuard(func(p string) error {
		if at(p) {
			crashed = true
			crashHere()
		}
		return nil
	})
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = mutate.Undo(h.r, id)
	}()
	<-done
	fsx.InstallWriteGuard(config.Config{Test: true})
	if !crashed {
		h.t.Fatal("the Undo never reached the crash; the test proves nothing")
	}
}

func (h *home) isUndone(id string) bool {
	h.t.Helper()
	hist, err := mutate.History(h.r)
	if err != nil {
		h.t.Fatal(err)
	}
	for _, e := range hist {
		if e.ID == id {
			return e.Undone
		}
	}
	h.t.Fatal("the entry left the journal")
	return false
}

func (h *home) stagingFolders() int {
	h.t.Helper()
	n := 0
	entries, _ := os.ReadDir(filepath.Join(h.r.Data, "clean"))
	for _, e := range entries {
		if e.IsDir() {
			n++
		}
	}
	return n
}

// BL-CLEAN-10: an Undo cut short anywhere is ended by the next write, its entry reads undone, and asking for the Undo
// again answers that it is done.
func TestInterruptedUndoIsFinished(t *testing.T) {
	stages := map[string]func(path string) bool{
		"part way through the files": func(p string) bool { return strings.HasSuffix(p, ".claude/projects/p/b.jsonl") },
		"before the usage archive":   func(p string) bool { return filepath.Base(p) == usage.ArchiveFileName },
		"before the journal":         func(p string) bool { return filepath.Base(p) == "journal.json" },
	}
	for name, at := range stages {
		for _, next := range []string{"undo", "put back", "another write"} {
			t.Run(name+", then "+next, func(t *testing.T) {
				h := newHome(t)
				h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
				h.write(".claude/projects/p/b.jsonl", claudeLog("y"), 100)
				before, counts := h.tree(), h.usage()
				res := h.move(MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}})
				h.crashUndo(res.Entry.ID, at)
				if h.isUndone(res.Entry.ID) {
					t.Fatal("the entry was undone before the crash; the test proves nothing")
				}
				switch next {
				case "undo":
					if err := h.undo(res.Entry.ID); err != nil {
						t.Fatalf("the Undo asked for again: %v", err)
					}
				case "put back":
					if _, err := h.svc.PutBack(context.Background()); err != nil {
						t.Fatal(err)
					}
				default:
					h.anyWrite()
				}
				if !h.isUndone(res.Entry.ID) {
					t.Fatal("the entry still reads as not undone")
				}
				sameFiles(t, before, h.tree())
				if got := h.usage(); !reflect.DeepEqual(counts, got) {
					t.Fatalf("usage changed: %+v", got.Totals.Claude.Skill)
				}
				if paths, _ := usage.ArchivedPaths(h.r.Data); len(paths) != 0 || h.stagingFolders() != 0 {
					t.Errorf("left behind: archive %v, %d staging folders", paths, h.stagingFolders())
				}
				if err := h.undo(res.Entry.ID); statusOf(err) != 409 || !strings.Contains(err.Error(), "already undone") {
					t.Fatalf("one more Undo: %v", err)
				}
			})
		}
	}
}

// A file whose place was taken while the Undo lay cut short goes to the Trash, so the entry is not called undone.
func TestInterruptedUndoWithAFileInTheWayIsNotUndone(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	h.write(".claude/projects/p/b.jsonl", claudeLog("y"), 100)
	res := h.move(MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}})
	h.crashUndo(res.Entry.ID, func(p string) bool { return strings.HasSuffix(p, ".claude/projects/p/b.jsonl") })
	h.write(".claude/projects/p/b.jsonl", "a new b", 0)
	h.anyWrite()
	if h.isUndone(res.Entry.ID) {
		t.Fatal("an Undo that left a file in the Trash reads as undone")
	}
	if len(h.trashItems()) != 1 {
		t.Fatalf("trash %v", h.trashItems())
	}
}

// Files written again at every old path are not an Undo: with the Trash emptied, the entry stays as it is.
func TestFilesWrittenAgainAreNotAnUndo(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	res := h.move(MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}})
	if err := os.RemoveAll(*res.Trash); err != nil {
		t.Fatal(err)
	}
	h.write(".claude/projects/p/a.jsonl", claudeLog("new"), 0)
	h.anyWrite()
	if err := h.undo(res.Entry.ID); statusOf(err) != 409 || h.isUndone(res.Entry.ID) {
		t.Fatalf("err %v", err)
	}
}

// While the usage archive cannot be read, the records are not settled, so the entry is not called undone yet.
func TestInterruptedUndoWaitsForTheArchive(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	res := h.move(MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}})
	archive := usage.ArchivePath(h.r.Data)
	h.crashUndo(res.Entry.ID, func(p string) bool { return p == archive })
	good, err := os.ReadFile(archive)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(archive, []byte("not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	h.anyWrite()
	if h.isUndone(res.Entry.ID) {
		t.Fatal("undone with its usage record still archived")
	}
	if err := os.WriteFile(archive, good, 0o600); err != nil {
		t.Fatal(err)
	}
	h.anyWrite()
	if paths, _ := usage.ArchivedPaths(h.r.Data); !h.isUndone(res.Entry.ID) || len(paths) != 0 {
		t.Fatalf("not finished once the archive is back: %v", paths)
	}
}

// An empty cache folder that cannot go back while its CLI folder is away waits with the rest, and the Undo then ends.
func TestInterruptedUndoKeepsAnEmptyFolderWhileTheCLIFolderIsAway(t *testing.T) {
	h := newHome(t)
	empty := h.path(".claude/session-env/id")
	if err := os.MkdirAll(empty, 0o700); err != nil {
		t.Fatal(err)
	}
	h.write(".claude/session-env/file", "f", 1)
	res := h.move(MoveParams{Caches: []string{"claude:session-env"}})
	h.crashUndo(res.Entry.ID, func(p string) bool { return strings.HasSuffix(p, ".claude/session-env/file") })
	for _, step := range [][2]string{{".claude", "away"}, {"away", ".claude"}} {
		if err := os.Rename(h.path(step[0]), h.path(step[1])); err != nil {
			t.Fatal(err)
		}
		h.anyWrite()
	}
	if !h.exists(".claude/session-env/id") || !h.exists(".claude/session-env/file") || !h.isUndone(res.Entry.ID) {
		t.Fatal("the empty folder was lost, or the entry is not undone")
	}
}
