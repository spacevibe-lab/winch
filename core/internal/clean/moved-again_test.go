package clean

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/usage"
)

var claudeLogs = MoveParams{Logs: []LogPick{{CLI: "claude", OlderThanDays: 90}}}

const again = ".claude/projects/p/a.jsonl"

// movedAndResumed moves one log, puts it back by hand from the Trash and writes more into it. It returns the archive
// after that first move.
func movedAndResumed(t *testing.T) (*home, map[string]usage.ArchivedLog) {
	t.Helper()
	h := newHome(t)
	h.write(again, claudeLog("first"), 200)
	res := h.move(claudeLogs)
	first, err := usage.ArchivedLogs(h.r.Data)
	if err != nil || len(first) != 1 {
		t.Fatalf("archive %v %v", first, err)
	}
	if err := os.Rename(filepath.Join(*res.Trash, "claude/projects/p/a.jsonl"), h.path(again)); err != nil {
		t.Fatal(err)
	}
	h.write(again, claudeLog("first")+strings.Replace(claudeLog("second"), "m1", "m2", 1), 100)
	return h, first
}

func (h *home) sameArchive(want map[string]usage.ArchivedLog, when string) {
	h.t.Helper()
	if got, err := usage.ArchivedLogs(h.r.Data); err != nil || !reflect.DeepEqual(want, got) {
		h.t.Fatalf("the archive %s: %v %v", when, got, err)
	}
}

// BL-CLEAN-12: a log put back by hand, resumed and moved again keeps the usage written since, and Undo brings the older
// record back.
func TestLogMovedTwiceKeepsItsNewerUsage(t *testing.T) {
	h, first := movedAndResumed(t)
	before := h.usage()
	if len(before.Totals.Claude.Skill) != 2 {
		t.Fatalf("the resumed log counts %v; the test proves nothing", before.Totals.Claude.Skill)
	}
	res := h.move(claudeLogs)
	if got := h.usage(); !reflect.DeepEqual(before, got) {
		t.Fatalf("usage written since the first move is lost: %v", got.Totals.Claude.Skill)
	}
	if err := h.undo(res.Entry.ID); err != nil {
		t.Fatal(err)
	}
	h.sameArchive(first, "after Undo")
	if got := h.usage(); !reflect.DeepEqual(before, got) {
		t.Fatalf("usage after Undo: %v", got.Totals.Claude.Skill)
	}
}

// The older record also comes back when the second move does not end: refused at its last step, or its core died.
func TestSecondMoveThatFailsBringsTheOlderRecordBack(t *testing.T) {
	t.Run("rolled back", func(t *testing.T) {
		h, first := movedAndResumed(t)
		journal := filepath.Join(h.r.Data, "journal.json")
		_, err := h.svc.Move(context.Background(), claudeLogs, func(p ProgressParams) {
			if p.Phase == "moving" {
				_ = os.Remove(journal)
				_ = os.Mkdir(journal, 0o700)
			}
		})
		if statusOf(err) != 409 || !h.exists(again) {
			t.Fatalf("err %v", err)
		}
		h.sameArchive(first, "after the rollback")
	})
	t.Run("crashed", func(t *testing.T) {
		h, first := movedAndResumed(t)
		h.crashAfterStaging("claude")
		h.anyWrite()
		if !h.exists(again) {
			t.Fatal("the log did not go back")
		}
		h.sameArchive(first, "after the recovery")
	})
	t.Run("the log stayed", func(t *testing.T) {
		h, first := movedAndResumed(t)
		h.write(".claude/projects/p/b.jsonl", claudeLog("b"), 100)
		h.write(again+".zst", string(zstdBytes(t, claudeLog("first"))), 100)
		_, err := h.svc.Move(context.Background(), claudeLogs, func(p ProgressParams) {
			if p.Phase == "reading" {
				h.write(again+".zst", "changed", 0)
			}
		})
		if err != nil || !h.exists(again) || h.exists(".claude/projects/p/b.jsonl") {
			t.Fatalf("err %v", err)
		}
		got, _ := usage.ArchivedLogs(h.r.Data)
		if len(got) != 2 || !reflect.DeepEqual(got[h.path(again)], first[h.path(again)]) {
			t.Fatalf("archive %v", got)
		}
	})
}

// The Undo of the first move takes out only that move's record, never the one a later move wrote for the same path.
func TestUndoOfTheFirstMoveKeepsTheLaterRecord(t *testing.T) {
	h := newHome(t)
	h.write(again, claudeLog("first"), 200)
	one := h.move(claudeLogs)
	h.write(again, claudeLog("first")+claudeLog("second"), 100) // a copy, resumed: the Trash still holds the first one
	h.move(claudeLogs)
	later, _ := usage.ArchivedLogs(h.r.Data)
	if err := h.undo(one.Entry.ID); err != nil {
		t.Fatal(err)
	}
	h.sameArchive(later, "after the Undo of the first move")
	// The older version is in place now; moving it again must not write over the later record either.
	h.move(claudeLogs)
	h.sameArchive(later, "after the older version moved again")
}

// A new log at the path of a moved one is not its continuation, so the only copy of the old usage stays.
func TestNewLogAtAnArchivedPathKeepsTheOldRecord(t *testing.T) {
	other := strings.Replace(claudeLog("tail"), "2026-01-02", "2026-02-03", 1)
	for name, body := range map[string]string{"another first day": other + other, "smaller": "{}\n"} {
		t.Run(name, func(t *testing.T) {
			h := newHome(t)
			h.write(again, claudeLog("old"), 200)
			h.move(claudeLogs)
			first, _ := usage.ArchivedLogs(h.r.Data)
			h.write(again, body, 100)
			h.move(claudeLogs)
			h.sameArchive(first, "after another log moved")
		})
	}
}

// A list written before stamps were kept still undoes.
func TestUndoOfAListWithoutStamps(t *testing.T) {
	h := newHome(t)
	h.write(again, claudeLog("x"), 100)
	res := h.move(claudeLogs)
	lists, _ := filepath.Glob(filepath.Join(h.r.Data, "clean", "*.json"))
	raw, err := os.ReadFile(lists[0])
	if err != nil {
		t.Fatal(err)
	}
	at := strings.Index(string(raw), `,"stamps"`)
	if at < 0 {
		t.Fatalf("no stamps in %s", raw)
	}
	if err := os.WriteFile(lists[0], append(raw[:at], '}'), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := h.undo(res.Entry.ID); err != nil {
		t.Fatal(err)
	}
	h.sameArchive(map[string]usage.ArchivedLog{}, "after Undo")
}

// BL-CLEAN-13: a memory folder or a database made inside a cache entry after the plan keeps that entry in place.
func TestCacheEntryIsCheckedAgainBeforeItMoves(t *testing.T) {
	for _, made := range []string{"memory/m.md", "deep/state.sqlite"} {
		t.Run(made, func(t *testing.T) {
			h := newHome(t)
			h.write(".claude/projects/p/a.jsonl", claudeLog("x"), 100)
			h.write(".claude/cache/one/c", "c", 1)
			h.write(".claude/cache/two/c", "c", 1)
			res, err := h.svc.Move(context.Background(), MoveParams{Logs: claudeLogs.Logs, Caches: []string{"claude:cache"}}, func(p ProgressParams) {
				if p.Phase == "reading" {
					h.write(".claude/cache/one/"+made, "keep", 0)
				}
			})
			if err != nil {
				t.Fatal(err)
			}
			g := res.Groups[1]
			if g.Moved.Files != 1 || g.Stayed != 1 || g.Reason == nil || !strings.Contains(*g.Reason, "memory folder or a database") {
				t.Fatalf("group %+v", g)
			}
			if !h.exists(".claude/cache/one/"+made) || h.exists(".claude/cache/two") {
				t.Fatal("the wrong entry moved")
			}
		})
	}
}

const rollout = ".codex/sessions/2026/01/02/rollout-2026-01-02T10-00-00-u1.jsonl"

// BL-CLEAN-14: a session is as old as the newest of its forms.
func TestTwinNewerThanItsRolloutCounts(t *testing.T) {
	h := newHome(t)
	h.write(rollout, codexLog("tdd"), 100)
	h.write(rollout+".zst", string(zstdBytes(t, codexLog("tdd"))), 40)
	scan := h.scan().cli("codex")
	if scan.bucket(90).Files != 0 || scan.bucket(30).Files != 2 {
		t.Fatalf("buckets %+v", scan.Logs.Buckets)
	}
	if _, err := h.svc.Move(context.Background(), MoveParams{Logs: []LogPick{{CLI: "codex", OlderThanDays: 90}}}, nil); statusOf(err) != 409 {
		t.Fatalf("err %v", err)
	}
}

// The other form of a session made after the plan keeps both in place, whichever form was picked.
func TestFormMadeAfterThePlanKeepsBoth(t *testing.T) {
	for name, c := range map[string]struct{ picked, made string }{
		"zst beside a rollout":        {rollout, rollout + ".zst"},
		"zstd beside a rollout":       {rollout, rollout + ".zstd"},
		"rollout beside a compressed": {rollout + ".zst", rollout},
	} {
		t.Run(name, func(t *testing.T) {
			h := newHome(t)
			body := func(rel string) string {
				if rel == rollout {
					return codexLog("tdd")
				}
				return string(zstdBytes(t, codexLog("tdd")))
			}
			h.write(c.picked, body(c.picked), 100)
			_, err := h.svc.Move(context.Background(), MoveParams{Logs: []LogPick{{CLI: "codex", OlderThanDays: 90}}}, func(p ProgressParams) {
				if p.Phase == "reading" {
					h.write(c.made, body(c.made), 0)
				}
			})
			if statusOf(err) != 409 || !strings.Contains(err.Error(), "appeared after") {
				t.Fatalf("err %v", err)
			}
			if !h.exists(c.picked) || !h.exists(c.made) {
				t.Fatal("one form moved alone")
			}
		})
	}
}
