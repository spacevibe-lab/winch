package fsx

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"winch.spacevibe.dev/core/internal/coreerr"
)

func TestFolderLock(t *testing.T) {
	old := folderLockWait
	folderLockWait = 60 * time.Millisecond
	defer func() { folderLockWait = old }()
	lock := filepath.Join(t.TempDir(), "state.json.lock")
	present := func() bool { _, err := os.Lstat(lock); return err == nil }

	boom := errors.New("boom")
	if err := WithFolderLock(lock, func() error {
		if !present() {
			t.Error("not held during the body")
		}
		return boom
	}); !errors.Is(err, boom) || present() {
		t.Errorf("error %v, still held %v", err, present())
	}

	refused := func(what string) {
		t.Helper()
		err := WithFolderLock(lock, func() error { t.Error("ran without the lock"); return nil })
		ce, ok := coreerr.As(err)
		if !ok || ce.Status != coreerr.StatusConflict || !strings.Contains(ce.Message, "state.json was left alone") {
			t.Errorf("%s: %v", what, err)
		}
		if !present() {
			t.Errorf("%s: removed", what)
		}
	}
	long := time.Now().Add(-time.Minute)
	if err := os.Mkdir(lock, 0o755); err != nil {
		t.Fatal(err)
	}
	refused("a live lock")
	if err := os.WriteFile(filepath.Join(lock, "mine"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(lock, long, long)
	refused("an old folder with files in it")
	if err := os.RemoveAll(lock); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(lock, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(lock, long, long)
	refused("a file")

	// A dead holder's lock is taken over.
	_ = os.Remove(lock)
	_ = os.Mkdir(lock, 0o755)
	_ = os.Chtimes(lock, long, long)
	ran := false
	if err := WithFolderLock(lock, func() error { ran = true; return nil }); err != nil || !ran || present() {
		t.Errorf("stale: %v, ran %v, still held %v", err, ran, present())
	}
}
