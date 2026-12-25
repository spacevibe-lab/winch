package clean

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A folder the scan could not read, or does not follow, is named; it never looks like an empty one.
func TestScanNamesFoldersItDidNotCount(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root reads every folder")
	}
	h := newHome(t)
	log := h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 40)
	cache := h.write(".claude/debug/a.txt", "x", 1)
	h.write(".codex/real/a.txt", "x", 1)
	codex := filepath.Dir(filepath.Dir(h.write(".codex/real/b.txt", "x", 1)))
	if err := os.Symlink(filepath.Join(codex, "real"), filepath.Join(codex, "cache")); err != nil {
		t.Fatal(err)
	}
	if got := h.scan().Problems; len(got) != 1 || !strings.Contains(got[0], "/.codex/cache is a link") {
		t.Fatalf("problems %q, want only the linked cache", got)
	}
	for _, dir := range []string{filepath.Dir(log), filepath.Dir(cache)} {
		if err := os.Chmod(dir, 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = os.Chmod(dir, 0o755) })
	}
	got := strings.Join(h.scan().Problems, "\n")
	for _, want := range []string{filepath.Dir(log) + " could not be read", filepath.Dir(cache) + " could not be read"} {
		if !strings.Contains(got, want) {
			t.Errorf("problems %q do not name %q", got, want)
		}
	}
}
