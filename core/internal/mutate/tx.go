package mutate

import (
	"context"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/roots"
)

// Tx is the handle of a held write lock. It exists only inside WithLock, and its methods assume the lock
// is held and never take it, so a body cannot nest a locking call (fsx.WithWriteLock is not re-entrant).
type Tx struct {
	r roots.Roots
	// putBack is what recoverClean did when the lock was taken.
	putBack PutBackResult
	// finished are the entries whose Undo a dead core had begun and recoverClean ended when the lock was taken.
	finished map[string]bool
	// emptied are the staging folders an Undo in this lock emptied; dropEmptied removes them once the journal is written.
	emptied []string

	// The note of the change in progress (pending.go). entryID and entryAt are set by PrepareMutation.
	entryID, entryAt string
	label            func() string
	intended         []Op
	pending          bool // the note is on disk
	broken           bool // a rollback failed, so the note stays
	stateBusy        bool // another program kept the lock of ~/.claude.json
	stuck            bool // a dead core's note could not be recorded yet
}

// WithLock runs fn under the one write lock (in-process mutex plus the flock on <data>/write.lock) with a
// handle for the locked steps. If the lock cannot be taken, fn does not run.
func WithLock(r roots.Roots, fn func(tx *Tx) error) error {
	return fsx.WithWriteLock(r.Data, func() error { return run(r, fn) })
}

// WithLockContext is WithLock for a request that can be cancelled: while it waits for the lock, a cancelled ctx ends
// the wait with context.Canceled and fn does not run (fsx.WithWriteLockContext).
func WithLockContext(ctx context.Context, r roots.Roots, fn func(tx *Tx) error) error {
	return fsx.WithWriteLockContext(ctx, r.Data, func() error { return run(r, fn) })
}

// locked is WithLock for a body that returns a value.
func locked[T any](r roots.Roots, fn func(tx *Tx) (T, error)) (T, error) {
	return fsx.WithWriteLockValue(r.Data, func() (T, error) {
		tx := begin(r)
		out, err := fn(tx)
		tx.settle()
		return out, err
	})
}

func run(r roots.Roots, fn func(tx *Tx) error) error {
	tx := begin(r)
	err := fn(tx)
	tx.settle()
	return err
}

// begin is the handle of a lock just taken. Before any write body runs, it puts back what a core that died part way
// through a Clean move left in <data>/clean (clean-list.go, recoverClean): the next write of any kind sees the CLI
// folders whole. A change or an Undo such a core left unrecorded is recorded first (pending.go).
func begin(r roots.Roots) *Tx {
	tx := &Tx{r: r}
	tx.recoverPending()
	tx.recoverClean()
	return tx
}

// lockedContext is locked for a request that can be cancelled. The wait for the lock ends as soon as ctx does, and ctx
// is looked at again as the first step inside the lock, so a request that was cancelled while it waited for the lock
// never changes anything.
func lockedContext[T any](ctx context.Context, r roots.Roots, fn func(tx *Tx) (T, error)) (T, error) {
	return fsx.WithWriteLockValueContext(ctx, r.Data, func() (T, error) {
		tx := begin(r)
		if err := ctx.Err(); err != nil {
			var zero T
			return zero, err
		}
		out, err := fn(tx)
		tx.settle()
		return out, err
	})
}
