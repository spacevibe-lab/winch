//go:build darwin || linux

package goldentest

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
)

const raceRootEnv = "GOLDENTEST_RACE_ROOT"

// Go addition: go test starts one process per package at once, and on a clean machine none of them finds a tree. All
// of them must end up with the same one; a second tree means the first was pulled away from a process reading it.
func TestFixtureMaterializeOnceAcrossProcesses(t *testing.T) {
	if root := os.Getenv(raceRootEnv); root != "" { // one of the processes started below
		if _, err := materializeAt(root); err != nil {
			t.Fatal(err)
		}
		info, err := os.Stat(root)
		if err != nil {
			t.Fatal(err)
		}
		fmt.Printf("tree=%d\n", info.Sys().(*syscall.Stat_t).Ino)
		return
	}
	const starts, processes = 2, 8
	for start := range starts {
		root := filepath.Join(t.TempDir(), "home")
		outputs := make([]string, processes)
		var wg sync.WaitGroup
		for i := range processes {
			wg.Go(func() {
				cmd := exec.Command(os.Args[0], "-test.run=^"+t.Name()+"$")
				cmd.Env = append(os.Environ(), raceRootEnv+"="+root)
				out, err := cmd.CombinedOutput()
				if err != nil {
					t.Errorf("start %d: %v\n%s", start, err, out)
				}
				outputs[i], _, _ = strings.Cut(string(out), "\n")
			})
		}
		wg.Wait()
		for _, tree := range outputs {
			if !strings.HasPrefix(tree, "tree=") || tree != outputs[0] {
				t.Fatalf("start %d: the processes were given different trees: %v", start, outputs)
			}
		}
	}
}
