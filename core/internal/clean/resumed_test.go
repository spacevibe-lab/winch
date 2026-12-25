package clean

import (
	"context"
	"os"
	"strconv"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/usage"
)

// BL-CLEAN-11: a session resumed after the plan and before its log is read has a fresh log, and it stays.
func TestLogResumedWhileOthersAreReadStays(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	h.write(".claude/projects/p/b.jsonl", claudeLog("x"), 100)
	res, err := h.svc.Move(context.Background(), MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}}, func(p ProgressParams) {
		if p.Phase == "reading" && p.Done == p.Total {
			h.write(".claude/projects/p/b.jsonl", claudeLog("x")+claudeLog("y"), 0)
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	checkOnlyBStayed(t, h, res)
}

// The same when the log is written before its own reading, so that its archive record already matches the new content.
func TestLogResumedBeforeItIsReadStays(t *testing.T) {
	h := newHome(t)
	for i := 0; i < progressEvery; i++ {
		h.write(".claude/projects/p/a"+strconv.Itoa(i)+".jsonl", claudeLog("x"), 100)
	}
	h.write(".claude/projects/p/z.jsonl", claudeLog("x"), 100)
	res, err := h.svc.Move(context.Background(), MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}}, func(p ProgressParams) {
		if p.Phase == "reading" && p.Done == progressEvery {
			h.write(".claude/projects/p/z.jsonl", claudeLog("x")+claudeLog("y"), 0)
		}
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.Moved.Files != progressEvery || res.Groups[0].Stayed != 1 || !h.exists(".claude/projects/p/z.jsonl") {
		t.Fatalf("the resumed log moved: %+v", res.Groups[0])
	}
}

func checkOnlyBStayed(t *testing.T, h *home, res MoveResult) {
	t.Helper()
	g := res.Groups[0]
	if g.Moved.Files != 1 || g.Stayed != 1 || g.Reason == nil || !strings.Contains(*g.Reason, "changed after it was read") {
		t.Fatalf("group %+v", g)
	}
	if h.exists(".claude/projects/p/a.jsonl") || !h.exists(".claude/projects/p/b.jsonl") {
		t.Fatal("the resumed log left its place, or the old one stayed")
	}
	if paths, _ := usage.ArchivedPaths(h.r.Data); len(paths) != 1 || !strings.HasSuffix(paths[0], "a.jsonl") {
		t.Errorf("archive %v, want only a", paths)
	}
}

// A changed rollout keeps its compressed twin, and a changed twin keeps its rollout.
func TestRolloutAndTwinStayTogether(t *testing.T) {
	const plain = ".codex/sessions/2026/01/02/rollout-2026-01-02T10-00-00-u1.jsonl"
	for name, changed := range map[string]string{"rollout": plain, "twin": plain + ".zst"} {
		t.Run(name, func(t *testing.T) {
			h := newHome(t)
			h.write(plain, codexLog("tdd"), 100)
			h.write(plain+".zst", string(zstdBytes(t, codexLog("tdd"))), 100)
			_, err := h.svc.Move(context.Background(), MoveParams{Logs: []LogPick{{CLI: "codex", OlderThanDays: 90}}}, func(p ProgressParams) {
				if p.Phase == "reading" {
					h.write(changed, codexLog("tdd")+codexLog("new"), 0)
				}
			})
			if statusOf(err) != 409 {
				t.Fatalf("err %v, want the refusal of a move that moved nothing", err)
			}
			if !h.exists(plain) || !h.exists(plain+".zst") {
				t.Fatal("one of the pair moved alone")
			}
		})
	}
}

// BL-CLEAN-8: the scan names what a dead core left staged, and clean.putBack brings it back.
func TestInterruptedMoveIsNamedAndPutBack(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	h.write(".claude/projects/p/b.jsonl", claudeLog("y"), 100)
	before := h.tree()
	if h.scan().Interrupted != nil {
		t.Fatal("a clean home names an interrupted move")
	}
	staging := h.crashAfterStaging("claude")
	scan := h.scan()
	if len(scan.Interrupted) != 1 || scan.Interrupted[0].Path != staging || scan.Interrupted[0].Files != 2 || scan.Problems != nil {
		t.Fatalf("interrupted %+v, problems %v", scan.Interrupted, scan.Problems)
	}
	if _, err := os.Lstat(staging); err != nil {
		t.Fatal("the scan moved the staging folder")
	}
	res, err := h.svc.PutBack(context.Background())
	if err != nil || res.Files != 2 || res.Trashed != 0 || res.Left != 0 {
		t.Fatalf("put back %+v %v", res, err)
	}
	sameFiles(t, before, h.tree())
	if h.scan().Interrupted != nil {
		t.Fatal("still named after the put-back")
	}
}

// A file whose place was taken again is counted as sent on to the Trash.
func TestPutBackCountsWhatWentToTheTrash(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	h.write(".claude/projects/p/b.jsonl", claudeLog("y"), 100)
	h.crashAfterStaging("claude")
	h.write(".claude/projects/p/b.jsonl", "a new b", 0)
	res, err := h.svc.PutBack(context.Background())
	if err != nil || res.Files != 1 || res.Trashed != 1 || res.Left != 0 {
		t.Fatalf("put back %+v %v", res, err)
	}
}

// An unreadable journal stops the recovery, so the put-back says so instead of answering that nothing was there.
func TestPutBackRefusesAnUnreadableJournal(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	h.crashAfterStaging("claude")
	if err := os.WriteFile(h.r.Data+"/journal.json", []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := h.svc.PutBack(context.Background()); statusOf(err) != 409 {
		t.Fatalf("err %v", err)
	}
	if len(h.scan().Interrupted) != 1 {
		t.Fatal("the scan stopped naming the staged file")
	}
}

// The staging folder of a move that still runs is that move's own: another core's scan must not name it.
func TestScanDuringAMoveNamesNothing(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	seen := false
	_, err := h.svc.Move(context.Background(), MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}}, func(p ProgressParams) {
		if p.Phase == "moving" {
			seen = true
			if got := h.scan().Interrupted; got != nil {
				t.Errorf("a running move is named as interrupted: %+v", got)
			}
		}
	})
	if err != nil || !seen {
		t.Fatalf("move %v, scanned during it: %v", err, seen)
	}
}

// A move sent after a crash takes the staged files too, instead of answering that nothing is left.
func TestMoveAfterACrashTakesTheStagedFiles(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	h.crashAfterStaging("claude")
	if res := h.move(MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}}); res.Moved.Files != 1 {
		t.Fatalf("moved %+v", res.Moved)
	}
}

// A file that cannot go back for now, with its place free, stays staged for the next try and never goes to the Trash.
func TestPutBackKeepsWhatHasNoFolderYet(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	before := h.tree()
	h.crashAfterStaging("claude")
	if err := os.Rename(h.path(".claude"), h.path("away")); err != nil {
		t.Fatal(err)
	}
	res, err := h.svc.PutBack(context.Background())
	if err != nil || res.Files != 0 || res.Trashed != 0 || res.Left != 1 || len(h.trashItems()) != 0 {
		t.Fatalf("put back %+v %v, trash %v", res, err, h.trashItems())
	}
	if err := os.Rename(h.path("away"), h.path(".claude")); err != nil {
		t.Fatal(err)
	}
	if res, err = h.svc.PutBack(context.Background()); err != nil || res.Files != 1 {
		t.Fatalf("second try %+v %v", res, err)
	}
	sameFiles(t, before, h.tree())
}

// An empty cache folder whose place was taken again leaves nothing behind, so nothing is counted as left.
func TestPutBackOfAnEmptyFolderLeavesNothing(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
	staging := h.crashAfterStaging("claude")
	list := `{"v":1,"groups":[{"cli":"claude","root":"` + h.r.Claude.Root + `","files":["projects/p/a.jsonl","session-env/e"]}],"archived":[]}`
	if err := os.WriteFile(staging+".json", []byte(list), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{staging + "/claude/session-env/e", h.path(".claude/session-env/e")} {
		if err := os.MkdirAll(dir, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	res, err := h.svc.PutBack(context.Background())
	if err != nil || res.Files != 1 || res.Trashed != 0 || res.Left != 0 || h.scan().Interrupted != nil {
		t.Fatalf("put back %+v %v", res, err)
	}
}
