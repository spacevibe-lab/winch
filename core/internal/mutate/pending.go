package mutate

import (
	"os"
	"path/filepath"
	"strings"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/hashes"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/toml"
	"winch.spacevibe.dev/core/internal/usage"
)

// A change is several writes and its journal entry comes last, so a core that dies in between would leave a change
// nobody can undo, or an Undo that cannot go on. <data>/pending.json closes that gap. It is written before the first
// write and removed when the lock body ends, so one that exists when the lock is taken belongs to a dead core:
//
//   - {v, id, at, label, ops}: a change. The ops that stand on disk become the entry the dead core did not write.
//   - {v, undo}: an Undo of that entry. The ops that no longer stand leave the entry, so a second Undo does the rest;
//     with none left the entry is undone.
//
// Recovery reads the configuration and writes only the journal: whatever happened to the files since is left alone.
// Clean's moves have their own list and recovery (clean-list.go).

const (
	pendingName    = "pending.json"
	pendingVersion = 1
	// interruptedSuffix ends the label of a recovered entry: some of what it names may not have happened.
	interruptedSuffix = "; Winch stopped before it finished"
)

func pendingPath(r roots.Roots) string { return filepath.Join(r.Data, pendingName) }

// Name sets the label of the entry this lock body is going to record. It is asked before each write, for the case
// that the core dies before RecordMutation.
func (tx *Tx) Name(label func() string) { tx.label = label }

func (tx *Tx) named(label string) { tx.Name(func() string { return label }) }

// intend notes ops that are about to happen. A body that never called PrepareMutation has no entry to lose.
func (tx *Tx) intend(ops ...Op) error {
	if tx.entryID == "" {
		return nil
	}
	tx.intended = append(tx.intended, ops...)
	label := "Changed the configuration"
	if tx.label != nil {
		label = tx.label()
	}
	e := Entry{ID: tx.entryID, At: tx.entryAt, Label: label, Ops: tx.intended}
	members, _ := e.value().ObjectValue()
	return tx.writePending(members...)
}

func (tx *Tx) intendUndo(e Entry) error {
	for _, op := range e.Ops {
		if t := op.Type(); t == opUsageArchived || t == opSystemTrashMoved {
			return nil
		}
	}
	return tx.writePending(member("undo", ojson.String(e.ID)))
}

func (tx *Tx) writePending(members ...ojson.Member) error {
	if tx.stuck {
		return fail("Winch could not record a change that was cut short, so nothing was changed. Check the disk space and try again.", coreerr.StatusInternalFailure)
	}
	if err := ensureDataFolders(tx.r); err != nil {
		return err
	}
	all := append([]ojson.Member{member("v", ojson.Number(itoa(pendingVersion)))}, members...)
	text, err := ojson.Pretty(ojson.Object(all...))
	if err != nil {
		return fail("Could not note the change.", coreerr.StatusInternalFailure)
	}
	if err := fsx.AtomicWrite(pendingPath(tx.r), []byte(text), 0o600, fsx.AtomicWriteOptions{}); err != nil {
		return err
	}
	tx.pending = true
	return nil
}

// settle ends the note once the body is over. After a rollback that failed it stays, for the next lock to record.
func (tx *Tx) settle() {
	if tx.pending && !tx.broken {
		_ = fsx.RemoveFile(pendingPath(tx.r))
	}
}

// recoverPending records what a dead core left unrecorded. While the journal cannot be read or written the note stays,
// and stuck keeps this body from replacing it.
func (tx *Tx) recoverPending() {
	path := pendingPath(tx.r)
	if !pathExists(path) {
		return
	}
	data, err := readRegular(path, maxJournalBytes)
	if info, serr := os.Lstat(path); err != nil && serr == nil && info.Mode().IsRegular() && info.Size() <= maxJournalBytes {
		tx.stuck = true // it may be readable next time
		return
	}
	doc, perr := ojson.Parse(data)
	if err != nil || perr != nil || !knownNote(doc.Root()) {
		// Never made by an interrupted write, which is atomic. Out of the way, but kept.
		if name, ok := stampedName(); !ok || fsx.Move(path, path+"."+name) != nil {
			tx.stuck = true
		}
		return
	}
	entries, err := entriesForWriting(tx.r)
	if err != nil {
		tx.stuck = true
		return
	}
	if next, changed := tx.recovered(entries, doc.Root()); changed {
		if tx.writeJournal(next) != nil {
			tx.stuck = true
			return
		}
	}
	_ = fsx.RemoveFile(path)
}

func knownNote(note ojson.Value) bool {
	v, _ := note.Member("v")
	n, _ := v.NumberText()
	_, isUndo := note.StringMember("undo")
	_, isChange := entryFromValue(note)
	return n == itoa(pendingVersion) && (isUndo || isChange)
}

// recovered is the journal with the interrupted change or Undo in it, and whether that differs from entries.
func (tx *Tx) recovered(entries []Entry, note ojson.Value) ([]Entry, bool) {
	undo, isUndo := note.StringMember("undo")
	id := undo
	e, _ := entryFromValue(note)
	if !isUndo {
		id = e.ID
	}
	at := -1
	for i := range entries {
		if entries[i].ID == id {
			at = i
		}
	}
	if !isUndo {
		e.Ops = tx.standing(e.Ops)
		if at >= 0 || len(e.Ops) == 0 {
			return nil, false
		}
		e.Label += interruptedSuffix
		e.At = timestamp() // now, or an old note would leave the history as it enters it, its saved copies too
		return append([]Entry{e}, entries...), true
	}
	if at < 0 || entries[at].Undone {
		return nil, false
	}
	left := tx.standing(entries[at].Ops)
	if len(left) == len(entries[at].Ops) {
		return nil, false
	}
	next := append([]Entry{}, entries...)
	if len(left) == 0 {
		// Nothing left, except what is in neither place: that was not put back, so the entry is not undone.
		for _, op := range entries[at].Ops {
			from, moved := op.str("from")
			if moved && !pathExists(from) {
				left = append(left, op)
			}
		}
	}
	if len(left) == 0 {
		next[at] = next[at].markedUndone()
	} else {
		next[at].Ops = left
	}
	return next, true
}

func (tx *Tx) standing(ops []Op) []Op {
	var out []Op
	for _, op := range ops {
		if tx.stands(op) {
			out = append(out, op)
		}
	}
	return out
}

// stands says whether the op's change is on disk now. What cannot be told stands: an Undo that refuses later loses
// nothing, a dropped op would.
func (tx *Tx) stands(op Op) bool {
	switch op.Type() {
	case "created":
		path, _ := op.str("path")
		return pathExists(path)
	case "moved":
		to, _ := op.str("to")
		return pathExists(to)
	case "link-removed":
		path, _ := op.str("path")
		target, _ := op.str("target")
		now, err := os.Readlink(path)
		return err != nil || now != target
	case "file-edited":
		stands, _ := editStands(op)
		return stands
	case "hook-added", "hook-removed", opMCP:
		restore, ok := op.restoreOp()
		if !ok {
			return true
		}
		stands, known := editStands(restore)
		if known {
			return stands
		}
		file, _ := restore.str("file")
		data, err := readRegular(file, -1)
		if err != nil {
			return true
		}
		if op.Type() == opMCP {
			return mcpStands(op, data)
		}
		doc, err := ojson.Parse(data)
		if err != nil {
			return true
		}
		event, _ := op.str("event")
		matcher, _ := op.str("matcher")
		hook, _ := op.JSON.Member("hook")
		command, _ := commandOf(hook)
		// Counted against the file before the edit, because the same hook can stand in it twice.
		now, before := countHooks(doc, event, matcher, command), 0
		if backup, ok := restore.str("backup"); ok {
			old, err := readRegular(backup, -1)
			if err != nil {
				return true
			}
			if doc, err := ojson.Parse(old); err == nil {
				before = countHooks(doc, event, matcher, command)
			}
		}
		return (now > before) == (op.Type() == "hook-added") && (now != before)
	}
	return true
}

// editStands compares the file with what the edit wrote and with what it replaced. known is false when it is neither.
func editStands(op Op) (stands, known bool) {
	file, _ := op.str("file")
	after, _ := op.str("after")
	now, err := readRegular(file, -1)
	backup, had := op.str("backup")
	if err != nil {
		return had || pathExists(file), !had && !pathExists(file)
	}
	if hashes.SHA256Hex(now) == after {
		return true, true
	}
	if had {
		if old, err := readRegular(backup, -1); err == nil && string(old) == string(now) {
			return false, true
		}
	}
	return true, false
}

// mcpStands looks for the one server or switch in a file that has changed since.
func mcpStands(op Op, data []byte) bool {
	var path []string
	value, _ := op.JSON.Member("path")
	items, _ := value.ArrayValue()
	for _, item := range items {
		key, _ := item.StringValue()
		path = append(path, key)
	}
	agent, _ := op.str("agent")
	change, _ := op.str("change")
	if agent == string(usage.Codex) {
		if change == mcpSwitch {
			now, _ := op.JSON.Member("now")
			wrote, _ := now.BoolValue()
			v, ok := toml.Read(strings.TrimPrefix(string(data), "\ufeff")).Value(path, "enabled")
			return ok && v.Kind == toml.KindBool && v.Bool == wrote
		}
		_, err := toml.ExtractTable(data, path)
		if err != nil && err != toml.ErrTableMissing {
			return true
		}
		return (err == nil) == (change == mcpAdded)
	}
	doc, err := ojson.Parse(data)
	if err != nil {
		return true
	}
	now, there := doc.Get(steps(path)...)
	if change == mcpAdded || change == mcpRemoved {
		return there == (change == mcpAdded)
	}
	token, _ := op.str("token")
	listed := false
	tokens, _ := now.ArrayValue()
	for _, item := range tokens {
		s, _ := item.StringValue()
		listed = listed || s == token
	}
	return listed == (change == mcpOff)
}

// recoverUnrecorded is recoverPending for a read of the history, so the change shows without waiting for a write. A
// note of a write in progress is left to it.
func recoverUnrecorded(r roots.Roots) {
	if pathExists(pendingPath(r)) {
		fsx.TryWithWriteLock(r.Data, func() { (&Tx{r: r}).recoverPending() })
	}
}

// claudeStateLock is the lock Claude Code takes beside its state file, by the name of the link when it is one.
func claudeStateLock(r roots.Roots) string { return r.ClaudeState + ".lock" }

// withFileLock runs one read, change and write of file, under Claude Code's own lock when file is its state file.
func (tx *Tx) withFileLock(file string, fn func() error) error {
	if file != tx.r.ClaudeState && roots.ResolvedPath(file) != roots.ResolvedPath(tx.r.ClaudeState) {
		return fn()
	}
	ran := false
	err := fsx.WithFolderLock(claudeStateLock(tx.r), func() error { ran = true; return fn() })
	tx.stateBusy = !ran
	return err
}
