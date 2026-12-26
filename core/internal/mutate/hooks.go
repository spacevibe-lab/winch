package mutate

import (
	"context"
	"slices"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/textjs"
	"winch.spacevibe.dev/core/internal/usage"
)

// Hook writes and their undo (MutateHooks.swift). A hook op keeps the shape the Node core writes (type, file, event,
// matcher, hook) plus restore: the file-edited op of the exact edit. Undo puts the old bytes back when the file still
// holds what that edit wrote, so the file comes back byte for byte; if the file changed since, it falls back to the
// logical reverse (remove or re-add the hook), which is all the Node core ever does. Node ignores the extra key.

// AddHook adds one hook to the hook file of each CLI. It is Go API only, never an RPC method (G-fix.16): a hook
// written for Codex is skipped by Codex until it is trusted.
func AddHook(r roots.Roots, clis []usage.CLI, event string, matcher *string, command string, timeout *float64) (Entry, error) {
	command = textjs.Trim(command)
	if matcher != nil {
		trimmed := textjs.Trim(*matcher)
		matcher = &trimmed
	}
	return locked(r, func(tx *Tx) (Entry, error) { return tx.addHook(clis, event, matcher, command, timeout) })
}

// addHook writes the command and matcher as they are: a copy must keep the exact text, which is the hook's identity.

func (tx *Tx) addHook(clis []usage.CLI, event string, matcher *string, command string, timeout *float64) (Entry, error) {
	if err := tx.PrepareMutation(); err != nil {
		return Entry{}, err
	}
	if err := need(textjs.Trim(command) != "", "Enter the command this hook runs."); err != nil {
		return Entry{}, err
	}
	if err := requireCLIs(clis); err != nil {
		return Entry{}, err
	}
	clis = dedupe(clis)
	for _, cli := range clis {
		if err := need(slices.Contains(events(cli), event), label(cli)+" has no "+event+" event."); err != nil {
			return Entry{}, err
		}
	}
	if matcher != nil && *matcher == "" {
		matcher = nil
	}
	hook, err := hookValue(command, timeout)
	if err != nil {
		return Entry{}, err
	}

	text := "Added " + event + " hook to " + labels(clis)
	tx.named(text)
	var ops []Op
	for _, cli := range clis {
		file := tx.cliRoots(cli).HookFile
		as := func(edit Op) []Op { return []Op{hookOp("hook-added", file, event, matcher, hook, edit)} }
		edit, err := tx.applyJSONAs(file, nil, func(doc *ojson.Document) (*ojson.Document, error) {
			return hookAdding(doc, file, event, matcher, hook)
		}, as)
		if err != nil {
			// A later CLI failed: put back the files already changed so no change is left without a journal entry.
			return Entry{}, tx.afterRollback(ops, err)
		}
		if edit == nil {
			continue
		}
		ops = append(ops, as(*edit)...)
	}
	return tx.RecordMutation(text, ops)
}

func (tx *Tx) removeHook(hook inventory.Hook) (Entry, error) {
	if err := tx.PrepareMutation(); err != nil {
		return Entry{}, err
	}
	file := tx.cliRoots(hook.CLI).HookFile
	var removed ojson.Value
	var found bool
	text := "Removed " + hook.Event + " hook from " + label(hook.CLI)
	tx.named(text)
	as := func(edit Op) []Op { return []Op{hookOp("hook-removed", file, hook.Event, hook.Matcher, removed, edit)} }
	edit, err := tx.applyJSONAs(file, nil, func(doc *ojson.Document) (*ojson.Document, error) {
		next, value, ok, err := hookRemoving(doc, file, hook.Event, hook.Matcher, hook.Command)
		if err != nil {
			return nil, err
		}
		if err := need(ok, "This hook has already changed. Refresh the list.", coreerr.StatusConflict); err != nil {
			return nil, err
		}
		removed, found = value, true
		return next, nil
	}, as)
	if err != nil {
		return Entry{}, err
	}
	if edit == nil || !found {
		return Entry{}, fail("This hook has already changed. Refresh the list.", coreerr.StatusConflict)
	}
	return tx.RecordMutation(text, as(*edit))
}

// RemoveDeadHooks removes every dead, user-level hook of one CLI in one file write and one journal entry.
func RemoveDeadHooks(r roots.Roots, cli usage.CLI) (Entry, error) {
	return removeDeadHooks(context.Background(), r, cli)
}

func removeDeadHooks(ctx context.Context, r roots.Roots, cli usage.CLI) (Entry, error) {
	return lockedContext(ctx, r, func(tx *Tx) (Entry, error) { return tx.removeDeadHooks(cli) })
}

func (tx *Tx) removeDeadHooks(cli usage.CLI) (Entry, error) {
	if err := tx.PrepareMutation(); err != nil {
		return Entry{}, err
	}
	var dead []inventory.Hook
	for _, h := range inventory.Read(tx.r).Hooks {
		if h.CLI == cli && h.Dead && h.Removable {
			dead = append(dead, h)
		}
	}
	if err := need(len(dead) > 0, "No dead hooks to remove.", coreerr.StatusConflict); err != nil {
		return Entry{}, err
	}
	file := tx.cliRoots(cli).HookFile
	var removed []hookRemoval
	text := func() string { return "Removed " + itoa(len(removed)) + " dead hooks from " + label(cli) }
	tx.Name(text)
	as := func(edit Op) []Op { return removedHookOps(file, removed, edit) }
	edit, err := tx.applyJSONAs(file, nil, func(doc *ojson.Document) (*ojson.Document, error) {
		for _, h := range dead {
			next, value, ok, err := hookRemoving(doc, file, h.Event, h.Matcher, h.Command)
			if err != nil {
				return nil, err
			}
			doc = next
			if ok {
				removed = append(removed, hookRemoval{h, value})
			}
		}
		return doc, nil
	}, as)
	if err != nil {
		return Entry{}, err
	}
	if edit == nil || len(removed) == 0 {
		return Entry{}, fail("No dead hooks to remove.", coreerr.StatusConflict)
	}
	return tx.RecordMutation(text(), as(*edit))
}

// hookRemoval is a hook and the object that left the file.
type hookRemoval struct {
	hook  inventory.Hook
	value ojson.Value
}

func removedHookOps(file string, removed []hookRemoval, edit Op) []Op {
	ops := make([]Op, len(removed))
	for i, rm := range removed {
		ops[i] = hookOp("hook-removed", file, rm.hook.Event, rm.hook.Matcher, rm.value, edit)
	}
	return ops
}

func hookOp(kind, file, event string, matcher *string, hook ojson.Value, restore Op) Op {
	m := ojson.Null()
	if matcher != nil {
		m = ojson.String(*matcher)
	}
	return Op{ojson.Object(
		member("type", ojson.String(kind)), member("file", ojson.String(file)), member("event", ojson.String(event)),
		member("matcher", m), member("hook", hook), member("restore", restore.JSON),
	)}
}

// isHookRemovalBatch: several hook removals of one file in one entry are one file write (RemoveDeadHooks), so undo
// reverses them together, not one by one. Removals from several files (loadout.removeMany) are not one batch: Undo
// groups them by their restore (hookEditGroup).
func isHookRemovalBatch(ops []Op) bool {
	if len(ops) < 2 {
		return false
	}
	file, _ := ops[0].str("file")
	return !slices.ContainsFunc(ops, func(op Op) bool {
		f, _ := op.str("file")
		return op.Type() != "hook-removed" || f != file
	})
}

// undoHooks reverses hook-added or hook-removed ops that share one file, and returns what puts things back.
func (tx *Tx) undoHooks(ops []Op) (putBack, error) {
	if len(ops) == 0 {
		return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
	}
	file, ok := ops[0].str("file")
	if !ok {
		return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
	}
	if restore, ok := ops[0].JSON.Member("restore"); ok {
		restoreOp := Op{restore}
		if kind, _ := restoreOp.str("type"); kind == "file-edited" {
			back, err := tx.undoFileEdit(restoreOp)
			if err == nil {
				return back, nil
			}
			// The file is not what that edit wrote any more (edited by hand, or by a later entry): reverse the hooks
			// only. Any other failure stops the undo.
			if statusOf(err) != coreerr.StatusConflict {
				return nil, err
			}
		}
	}
	return tx.undoByHooks(file, ops)
}

// reversible runs one edit and returns what puts the bytes it replaced back, while the file still holds what it wrote.
func (tx *Tx) reversible(edit func() (*Op, error)) (putBack, error) {
	done, err := edit()
	if err != nil {
		return nil, err
	}
	if done == nil {
		return nothingToPutBack, nil
	}
	return func() error {
		_, err := tx.undoFileEdit(*done)
		return err
	}, nil
}

func (tx *Tx) undoByHooks(file string, ops []Op) (putBack, error) {
	return tx.reversible(func() (*Op, error) {
		return tx.ApplyJSON(file, nil, func(doc *ojson.Document) (*ojson.Document, error) {
			// A removed hook that is back in the file (copied from the other CLI, or typed in) must not be added a second
			// time. Asked before the first is added, so a hook that was removed twice in one entry comes back twice.
			for _, op := range ops {
				event, _ := op.str("event")
				matcher, _ := op.str("matcher")
				hook, _ := op.JSON.Member("hook")
				if command, ok := commandOf(hook); ok && op.Type() == "hook-removed" && hasHook(doc, event, matcher, command) {
					return nil, fail("This hook is already back in "+file+". Undo the later change first.", coreerr.StatusConflict)
				}
			}
			for _, op := range ops {
				event, hasEvent := op.str("event")
				hook, hasHook := op.JSON.Member("hook")
				if !hasEvent || !hasHook {
					return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
				}
				var matcher *string
				if s, ok := op.str("matcher"); ok {
					matcher = &s
				}
				switch op.Type() {
				case "hook-added":
					command, _ := commandOf(hook)
					next, _, _, err := hookRemoving(doc, file, event, matcher, command)
					if err != nil {
						return nil, err
					}
					doc = next
				case "hook-removed":
					next, err := hookAdding(doc, file, event, matcher, hook)
					if err != nil {
						return nil, err
					}
					doc = next
				default:
					return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
				}
			}
			return doc, nil
		})
	})
}
