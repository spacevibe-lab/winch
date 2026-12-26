package mutate

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/mcp"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/usage"
)

// dieAtMove runs fn and stops it before the n-th file move, as a killed core would: nothing after that point runs, no
// rollback either.
func dieAtMove(t *testing.T, n int, fn func()) {
	t.Helper()
	old := renameFile
	renameFile = func(from, to string) error {
		if n--; n == 0 {
			panic("killed")
		}
		return os.Rename(from, to)
	}
	defer func() {
		renameFile = old
		if recover() == nil {
			t.Fatal("the core was not killed")
		}
	}()
	fn()
}

// loseEntry makes the newest journal entry one the core died before writing: only the note of the change is left.
func loseEntry(t *testing.T, h tempHome, r roots.Roots) {
	t.Helper()
	must(locked(r, func(tx *Tx) (bool, error) {
		all := must(entriesForWriting(r))
		if err := tx.writeJournal(all[1:]); err != nil {
			return false, err
		}
		members, _ := all[0].value().ObjectValue()
		if err := tx.writePending(members...); err != nil {
			return false, err
		}
		tx.pending = false
		return true, nil
	}))
}

func noNote(t *testing.T, r roots.Roots) {
	t.Helper()
	if exists(pendingPath(r)) {
		t.Error("the note is still there")
	}
}

func TestInterruptedRemovalIsRecordedAndUndone(t *testing.T) {
	for n := 1; n <= 4; n++ {
		h, r := mixedHome(t)
		before := tree(t, h.path(".claude"))
		beforeCodex := tree(t, h.path(".codex"))
		beforeShared := tree(t, h.path(".agents"))
		ids := []string{
			memberID(t, r, h.path(".claude/skills/foo")), memberID(t, r, h.path(".codex/skills/foo")),
			memberID(t, r, h.path(".agents/skills/foo")), memberID(t, r, h.path(".codex/agents/rev.toml")),
		}
		dieAtMove(t, n, func() { _, _ = NewService(r).RemoveMany(context.Background(), IDsParams{IDs: ids}) })

		got := historyOf(t, r)
		noNote(t, r)
		if n == 1 {
			if len(got) != 0 {
				t.Errorf("nothing was removed, yet the history has %v", got)
			}
			continue
		}
		if len(got) != 1 || got[0].Count != n-1 || !strings.HasSuffix(got[0].Label, interruptedSuffix) || !strings.HasPrefix(got[0].Label, "Removed ") {
			t.Fatalf("killed before move %d: history %+v", n, got)
		}
		must(Undo(r, got[0].ID))
		wantSameTree(t, before, tree(t, h.path(".claude")))
		wantSameTree(t, beforeCodex, tree(t, h.path(".codex")))
		wantSameTree(t, beforeShared, tree(t, h.path(".agents")))
	}
}

func TestInterruptedUndoGoesOn(t *testing.T) {
	for n := 1; n <= 3; n++ {
		h, r := mixedHome(t)
		before := tree(t, h.path(".claude"))
		beforeCodex := tree(t, h.path(".codex"))
		beforeShared := tree(t, h.path(".agents"))
		ids := []string{
			memberID(t, r, h.path(".claude/skills/foo")), memberID(t, r, h.path(".codex/skills/foo")),
			memberID(t, r, h.path(".agents/skills/foo")),
			hookID(t, r, inventory.Claude, "echo one"), hookID(t, r, inventory.Claude, "echo two"),
			hookID(t, r, inventory.Codex, "echo codex"),
		}
		entry := must(NewService(r).RemoveMany(context.Background(), IDsParams{IDs: ids})).Entry
		dieAtMove(t, n, func() { _, _ = Undo(r, entry.ID) })
		// The hook files came back before the first move.
		if got := historyOf(t, r); len(got) != 1 || got[0].Undone || got[0].Count != 4-n || got[0].Label != entry.Label {
			t.Fatalf("killed before move %d: history %+v", n, got)
		}
		noNote(t, r)
		must(Undo(r, entry.ID))
		wantSameTree(t, before, tree(t, h.path(".claude")))
		wantSameTree(t, beforeCodex, tree(t, h.path(".codex")))
		wantSameTree(t, beforeShared, tree(t, h.path(".agents")))
	}
}

// An Undo that had finished everything but the journal is marked undone, not offered again.
func TestInterruptedUndoWithNothingLeft(t *testing.T) {
	h, r := mixedHome(t)
	id := memberID(t, r, h.path(".claude/skills/foo"))
	entry := must(NewService(r).RemoveMany(context.Background(), IDsParams{IDs: []string{id}})).Entry
	all := must(entriesForWriting(r))
	must(Undo(r, entry.ID))
	must(locked(r, func(tx *Tx) (bool, error) {
		if err := tx.writeJournal(all); err != nil {
			return false, err
		}
		err := tx.intendUndo(all[0])
		tx.pending = false
		return true, err
	}))
	if got := historyOf(t, r); len(got) != 1 || !got[0].Undone {
		t.Errorf("history %+v", got)
	}
}

// Each kind of edit, when the file has other changes by the time the note is read: only what is on disk is recorded.
func TestInterruptedMCPRemoval(t *testing.T) {
	h := newMCPHome(t)
	r := h.roots()
	codexBefore := h.read(".codex/config.toml")
	must(h.s.MCPRemove(context.Background(), MCPRemoveParams{ID: h.id(mcp.User, "memory"), Agents: []usage.CLI{usage.Claude, usage.Codex}}))
	loseEntry(t, h.tempHome, r)
	// Codex's file was never written, and Claude Code has written its own since.
	h.write(".codex/config.toml", codexBefore+"# later\n")
	h.write(claudeState, strings.Replace(h.read(claudeState), `"numStartups": 3`, `"numStartups": 4`, 1))

	got := historyOf(t, r)
	if len(got) != 1 || got[0].Count != 1 {
		t.Fatalf("history %+v", got)
	}
	must(Undo(r, got[0].ID))
	if now := h.read(claudeState); !strings.Contains(now, `"memory"`) || !strings.Contains(now, `"numStartups": 4`) {
		t.Errorf("state %s", now)
	}
	if h.read(".codex/config.toml") != codexBefore+"# later\n" {
		t.Error("config.toml changed")
	}
}

// stands for the switches and an added server, before the change and after it, with another edit in the file.
func TestStandsForEditedFiles(t *testing.T) {
	ctx := context.Background()
	for name, change := range map[string]func(h mcpHome) (string, error){
		"add to Claude Code": func(h mcpHome) (string, error) {
			_, err := h.s.MCPCopy(ctx, MCPCopyParams{h.id(mcp.User, "exa"), usage.Claude})
			return claudeState, err
		},
		"add to Codex": func(h mcpHome) (string, error) {
			_, err := h.s.MCPCopy(ctx, MCPCopyParams{h.id(mcp.User, "linear"), usage.Codex})
			return ".codex/config.toml", err
		},
		"off in Claude Code": func(h mcpHome) (string, error) {
			_, err := h.s.MCPSetEnabled(ctx, MCPEnabledParams{h.id(mcp.User, "linear"), usage.Claude, h.web, on(false)})
			return claudeState, err
		},
		"off in Codex": func(h mcpHome) (string, error) {
			_, err := h.s.MCPSetEnabled(ctx, MCPEnabledParams{ID: h.id(mcp.User, "exa"), Agent: usage.Codex, Enabled: on(false)})
			return ".codex/config.toml", err
		},
	} {
		h := newMCPHome(t)
		state, config := h.read(claudeState), h.read(".codex/config.toml")
		file, err := change(h)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		tx := &Tx{r: h.roots()}
		op := must(entriesForWriting(h.roots()))[0].Ops[0]
		pad := map[bool]string{true: "\n", false: "# later\n"}[file == claudeState]
		if !tx.stands(op) {
			t.Errorf("%s: does not stand", name)
		}
		h.write(file, h.read(file)+pad)
		if !tx.stands(op) {
			t.Errorf("%s: does not stand after a later edit", name)
		}
		h.write(file, map[bool]string{true: state, false: config}[file == claudeState]+pad)
		if tx.stands(op) {
			t.Errorf("%s: stands in a file without it", name)
		}
	}
}

// A failure that was rolled back leaves no note and no entry; one that could not be rolled back is recorded next time.
func TestNoteAfterARollback(t *testing.T) {
	h, r := mixedHome(t)
	ids := []string{memberID(t, r, h.path(".claude/skills/foo")), memberID(t, r, h.path(".codex/skills/foo")), memberID(t, r, h.path(".agents/skills/foo"))}
	for _, broken := range []bool{false, true} {
		old, n := renameFile, 0
		renameFile = func(from, to string) error {
			if n++; n == 3 || (broken && n > 3) {
				return os.ErrPermission
			}
			return os.Rename(from, to)
		}
		_, err := NewService(r).RemoveMany(context.Background(), IDsParams{IDs: ids})
		renameFile = old
		wantErr(t, err, 500)
		if exists(pendingPath(r)) != broken {
			t.Errorf("broken %v, note %v", broken, !broken)
		}
	}
	got := historyOf(t, r)
	if len(got) != 1 || got[0].Count != 2 {
		t.Fatalf("history %+v", got)
	}
	must(Undo(r, got[0].ID))
	if !exists(h.path(".claude/skills/foo/SKILL.md")) || !exists(h.path(".codex/skills/foo/SKILL.md")) {
		t.Error("a skill did not come back")
	}
}

func TestNoteThatCannotBeUsed(t *testing.T) {
	h, r := mixedHome(t)
	id := memberID(t, r, h.path(".claude/skills/foo"))
	for _, text := range []string{"{", "[]", `{"v":2,"id":"x"}`, `{"v":1}`, `{"v":1,"undo":5}`} {
		h.write(".spacevibe/pending.json", text)
		if got := historyOf(t, r); len(got) != 0 {
			t.Errorf("%s: history %+v", text, got)
		}
		noNote(t, r)
	}
	if left, _ := filepath.Glob(pendingPath(r) + ".*"); len(left) != 5 {
		t.Errorf("kept %v", left)
	}

	// While the journal cannot be read the note waits, and no change replaces it.
	h.write(".spacevibe/journal.json", "{")
	note := `{"v":1,"undo":"x"}`
	h.write(".spacevibe/pending.json", note)
	_, err := NewService(r).RemoveMany(context.Background(), IDsParams{IDs: []string{id}})
	wantErr(t, err, coreerr.StatusConflict)
	if h.read(".spacevibe/pending.json") != note {
		t.Error("the note was replaced")
	}
}

// Claude Code's lock on ~/.claude.json: waited for, taken for the write, and gone after it.
func TestClaudeStateLock(t *testing.T) {
	h := newMCPHome(t)
	lock := claudeStateLock(h.roots())
	if err := os.Mkdir(lock, 0o755); err != nil {
		t.Fatal(err)
	}
	before := h.read(claudeState)
	id := h.id(mcp.User, "linear")
	done := make(chan error)
	go func() {
		_, err := h.s.MCPRemove(context.Background(), MCPRemoveParams{ID: id, Agents: []usage.CLI{usage.Claude}})
		done <- err
	}()
	// The holder writes the file, then lets go: Winch's change goes on top of it. Winch may read the file
	// while it waits, so the write is a rename: it never sees half a file.
	for !exists(h.path(".spacevibe/write.lock")) {
	}
	next := h.write(claudeState+".new", strings.Replace(before, `"numStartups": 3`, `"numStartups": 4`, 1))
	if err := os.Rename(next, h.path(claudeState)); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(lock); err != nil {
		t.Fatal(err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if now := h.read(claudeState); !strings.Contains(now, `"numStartups": 4`) || strings.Contains(now, "linear") {
		t.Errorf("state %s", now)
	}
	must(Undo(h.roots(), historyOf(t, h.roots())[0].ID))
	if !strings.Contains(h.read(claudeState), "linear") || exists(lock) {
		t.Error("undo, or the lock left behind")
	}
}

// What the person did between the crash and the next start does not block the rest of the entry.
func TestInterruptedRemovalSkipsWhatNeverMoved(t *testing.T) {
	h, r := mixedHome(t)
	ids := []string{memberID(t, r, h.path(".claude/skills/foo")), memberID(t, r, h.path(".claude/skills/keep"))}
	dieAtMove(t, 2, func() { _, _ = NewService(r).RemoveMany(context.Background(), IDsParams{IDs: ids}) })
	left := ".claude/skills/keep"
	if !exists(h.path(left)) {
		left = ".claude/skills/foo"
	}
	if err := os.Rename(h.path(left), h.path(".claude/skills/renamed")); err != nil {
		t.Fatal(err)
	}
	got := historyOf(t, r)
	if len(got) != 1 || got[0].Count != 1 {
		t.Fatalf("history %+v", got)
	}
	must(Undo(r, got[0].ID))
}

// One of two equal hooks is gone: that is a removal, although the hook still stands in the file.
func TestInterruptedRemovalOfADoubleHook(t *testing.T) {
	h := newHome(t)
	r := h.roots()
	one := `{ "hooks": [ { "type": "command", "command": "echo one" } ] }`
	h.write(".claude/settings.json", `{ "hooks": { "Stop": [ `+one+`, `+one+` ] } }`)
	must(RemoveItem(r, hookID(t, r, inventory.Claude, "echo one")))
	loseEntry(t, h, r)
	h.write(".claude/settings.json", h.read(".claude/settings.json")+"\n")
	if got := historyOf(t, r); len(got) != 1 || got[0].Count != 1 {
		t.Errorf("history %+v", got)
	}
}

// An Undo that was cut short never calls an item undone when it is in neither place.
func TestInterruptedUndoKeepsWhatIsLost(t *testing.T) {
	h, r := mixedHome(t)
	ids := []string{memberID(t, r, h.path(".claude/skills/foo")), memberID(t, r, h.path(".codex/skills/foo")), memberID(t, r, h.path(".agents/skills/foo"))}
	entry := must(NewService(r).RemoveMany(context.Background(), IDsParams{IDs: ids})).Entry
	first, _ := must(entriesForWriting(r))[0].Ops[0].str("to")
	dieAtMove(t, 2, func() { _, _ = Undo(r, entry.ID) })
	if err := os.RemoveAll(first); err != nil {
		t.Fatal(err)
	}
	if got := historyOf(t, r); len(got) != 1 || got[0].Count != 2 {
		t.Fatalf("history %+v", got)
	}
	_, err := Undo(r, entry.ID)
	wantErr(t, err, 409)
}
