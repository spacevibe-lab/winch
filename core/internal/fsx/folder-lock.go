package fsx

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
	"time"

	"winch.spacevibe.dev/core/internal/coreerr"
)

// The lock another program keeps on one of its own files: a folder beside the file, made with mkdir and removed with
// rmdir (npm's proper-lockfile). Claude Code takes ~/.claude.json.lock around each read and rewrite of ~/.claude.json.
// A holder that lives touches the folder every few seconds, so one untouched for folderLockStale belongs to a dead
// process and may be taken over, which is the rule Claude Code itself follows.

const folderLockStale = 10 * time.Second

// folderLockWait is a little over folderLockStale, so a lock left by a dead holder is outwaited. A test shortens it.
var folderLockWait = 12 * time.Second

// WithFolderLock runs fn while holding the lock folder at path. When it stays taken, fn does not run and the error is
// a 409. The lock is held for as long as fn runs and is never touched again, so fn must be short.
func WithFolderLock(path string, fn func() error) error {
	if err := checkWrite(path); err != nil {
		return err
	}
	deadline := time.Now().Add(folderLockWait)
	for delay := lockPollFirst; ; delay = min(delay*2, lockPollMax) {
		err := os.Mkdir(path, 0o755)
		if err == nil {
			break
		}
		if !errors.Is(err, fs.ErrExist) {
			return coreerr.NewStatus("Could not lock "+filepath.Base(path)+" ("+reason(err)+"). Nothing was changed.", coreerr.StatusInternalFailure)
		}
		info, err := os.Lstat(path)
		if errors.Is(err, fs.ErrNotExist) {
			continue // released since
		}
		// Rmdir takes only an empty folder, so nothing but a lock can go here.
		if err == nil && info.IsDir() && time.Since(info.ModTime()) > folderLockStale && syscall.Rmdir(path) == nil {
			continue
		}
		if time.Now().After(deadline) {
			return coreerr.NewStatus("Another program holds "+path+", so "+trimLock(path)+" was left alone. Try again.", coreerr.StatusConflict)
		}
		time.Sleep(delay)
	}
	mine, _ := os.Lstat(path)
	defer func() {
		// Not when it was taken over meanwhile, as after the Mac slept.
		if now, err := os.Lstat(path); err == nil && mine != nil && os.SameFile(mine, now) {
			_ = syscall.Rmdir(path)
		}
	}()
	return fn()
}

func trimLock(path string) string { return path[:len(path)-len(filepath.Ext(path))] }
