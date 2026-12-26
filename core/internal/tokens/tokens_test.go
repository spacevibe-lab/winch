package tokens

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"winch.spacevibe.dev/core/internal/activity"
	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/pricing"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/usage"
)

const (
	uuidA = "11111111-1111-4111-8111-111111111111"
	uuidB = "22222222-2222-4222-8222-222222222222"
)

type home struct {
	t    *testing.T
	root string
	s    *Service
}

// newHome is a synthetic home whose clock reads 2026-12-24 05:00 UTC. The price of "priced" is 1 USD for a million
// tokens of any kind, and nothing else has one.
func newHome(t *testing.T) *home {
	t.Helper()
	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	r, err := roots.Resolve(config.Config{Test: true, UserHome: root, ClaudeConfigDir: filepath.Join(root, ".claude"), CodexHome: filepath.Join(root, ".codex"), Home: filepath.Join(root, ".spacevibe")}, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	s := NewService(r)
	s.now = func() time.Time { return time.Date(2026, 12, 24, 5, 0, 0, 0, time.UTC) }
	s.prices = pricing.Table{"priced": {Input: 1, Output: 1, CacheWrite: 1, CacheWriteLong: 1, CacheRead: 1}}
	return &home{t, root, s}
}

func (h *home) write(rel, text string) string {
	h.t.Helper()
	path := filepath.Join(h.root, rel)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		h.t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		h.t.Fatal(err)
	}
	return path
}

func (h *home) scan() ScanResult {
	h.t.Helper()
	res, err := h.s.Scan(context.Background(), nil)
	if err != nil {
		h.t.Fatal(err)
	}
	return res
}

func (h *home) query(days int, zone string, without ...usage.CLI) QueryResult {
	h.t.Helper()
	res, err := h.s.Query(context.Background(), QueryParams{Days: days, TimeZone: zone, Without: without})
	if err != nil {
		h.t.Fatal(err)
	}
	return res
}

func (h *home) ledger() string {
	h.t.Helper()
	data, err := os.ReadFile(ledgerPath(h.s.roots.Data))
	if err != nil {
		h.t.Fatal(err)
	}
	return string(data)
}

// said is one Claude reply of n input tokens.
func said(at, id, model string, n int) string {
	return fmt.Sprintf(`{"type":"assistant","timestamp":"%s","cwd":"/work/acme","message":{"id":"%s","model":"%s","usage":{"input_tokens":%d,"output_tokens":0}}}`+"\n", at, id, model, n)
}

func claudeLog(id string) string { return ".claude/projects/-work-acme/" + id + ".jsonl" }

func dayTokens(res QueryResult) map[string]float64 {
	out := map[string]float64{}
	for _, d := range res.Days {
		if d.Tokens > 0 {
			out[d.Key] = d.Tokens
		}
	}
	return out
}

func wantDays(t *testing.T, res QueryResult, want map[string]float64) {
	t.Helper()
	if got := dayTokens(res); fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("days %v, want %v", got, want)
	}
}

func TestQueryBeforeAnyScanSaysSo(t *testing.T) {
	h := newHome(t)
	res := h.query(7, "UTC")
	if res.ScannedAt != nil || len(res.Days) != 7 || res.From != "2026-12-18" || res.To != "2026-12-24" {
		t.Fatalf("%+v", res)
	}
	h.scan()
	if got := h.query(7, "UTC"); got.ScannedAt == nil || got.Since != nil {
		t.Fatal("a scan that found no logs is still a scan")
	}
}

func TestDaysFollowTheAskedTimeZone(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-22T16:59:00Z", "a", "priced", 1)+said("2026-12-22T17:00:00Z", "b", "priced", 10)+
		said("2026-12-22T18:14:00Z", "c", "priced", 100)+said("2026-12-22T18:15:00Z", "d", "priced", 1000))
	h.scan()
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 1111})
	if got := h.query(1, "UTC").Since; got == nil || *got != "2026-12-22" {
		t.Fatalf("since %v", got)
	}
	wantDays(t, h.query(7, "Asia/Ho_Chi_Minh"), map[string]float64{"2026-12-22": 1, "2026-12-23": 1110})
	wantDays(t, h.query(7, "Asia/Kathmandu"), map[string]float64{"2026-12-22": 111, "2026-12-23": 1000}) // +05:45
}

func TestDaysAcrossAClockChange(t *testing.T) {
	h := newHome(t)
	h.s.now = func() time.Time { return time.Date(2026, 11, 3, 12, 0, 0, 0, time.UTC) }
	// New York went from -4 to -5 on 2026-11-01.
	h.write(claudeLog(uuidA), said("2026-11-01T03:59:00Z", "a", "priced", 1)+said("2026-11-01T04:00:00Z", "b", "priced", 10)+said("2026-11-02T04:59:00Z", "c", "priced", 100))
	h.scan()
	res := h.query(7, "America/New_York")
	wantDays(t, res, map[string]float64{"2026-10-31": 1, "2026-11-01": 110})
	if len(res.Days) != 7 || res.Days[0].Key != "2026-10-28" {
		t.Fatalf("days from %s, %d of them", res.Days[0].Key, len(res.Days))
	}
}

func TestHistoryOutlivesTheLog(t *testing.T) {
	h := newHome(t)
	path := h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 5))
	h.scan()
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if res := h.scan(); res.Logs != 0 || res.Read != 0 {
		t.Fatalf("%+v", res)
	}
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 5})
}

func TestARepeatedReplyAndAGrowingLogCountOnce(t *testing.T) {
	h := newHome(t)
	first := said("2026-12-22T10:00:00Z", "a", "priced", 10) + said("2026-12-22T10:00:01Z", "a", "priced", 20)
	h.write(claudeLog(uuidA), first)
	h.scan()
	if res := h.scan(); res.Read != 0 {
		t.Fatalf("an unchanged log was read again: %+v", res)
	}
	h.write(claudeLog(uuidA), first+said("2026-12-23T10:00:00Z", "b", "priced", 3))
	h.scan()
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 20, "2026-12-23": 3})
}

func TestACutLogLosesNoHistory(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-21T10:00:00Z", "a", "priced", 10)+said("2026-12-22T10:00:00Z", "b", "priced", 20))
	h.scan()
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "b", "priced", 20))
	h.scan()
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-21": 10, "2026-12-22": 20})
	// It grows past its first length: still nothing is lost.
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "b", "priced", 20)+said("2026-12-23T10:00:00Z", "c", "priced", 5)+said("2026-12-23T10:00:00Z", "d", "priced", 1))
	h.scan()
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-21": 10, "2026-12-22": 20, "2026-12-23": 6})
}

func TestACutInAStreamedReplyDoesNotDoubleIt(t *testing.T) {
	h := newHome(t)
	last := said("2026-12-22T10:20:00Z", "a", "priced", 20)
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 10)+last)
	h.scan()
	h.write(claudeLog(uuidA), last)
	h.scan()
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 20})
}

func TestOneSessionInTwoFoldersKeepsBothParts(t *testing.T) {
	h := newHome(t)
	first := h.write(claudeLog(uuidA), said("2026-12-21T10:00:00Z", "a", "priced", 100))
	h.write(".claude/projects/-work-other/"+uuidA+".jsonl", said("2026-12-21T10:01:00Z", "b", "priced", 70)+said("2026-12-22T10:00:00Z", "c", "priced", 1))
	h.scan()
	want := map[string]float64{"2026-12-21": 170, "2026-12-22": 1}
	wantDays(t, h.query(7, "UTC"), want)
	if err := os.Remove(first); err != nil {
		t.Fatal(err)
	}
	h.scan()
	wantDays(t, h.query(7, "UTC"), want)
}

// Claude Code copies replies into the log of a resumed session and of a compaction.
func TestAReplyCopiedToAnotherLogCountsOnce(t *testing.T) {
	h := newHome(t)
	copied := said("2026-12-22T10:00:00Z", "a", "priced", 1000)
	h.write(claudeLog(uuidA), copied)
	h.write(claudeLog(uuidB), copied+said("2026-12-22T11:00:00Z", "b", "priced", 1))
	h.write(".claude/projects/-work-acme/"+uuidA+"/subagents/agent-acompact-1.jsonl", copied+said("2026-12-22T12:00:00Z", "c", "priced", 1))
	h.write(".claude/projects/-work-acme/"+uuidA+" copy.jsonl", copied)
	h.scan()
	res := h.query(7, "UTC")
	if res.Total.Tokens != 1002 || res.Total.Sessions != 2 {
		t.Fatalf("%+v", res.Total)
	}
}

// A scan that meets a fork while Codex still copies the parent into it must not save the parent's counts as the child's.
func TestAForkReadDuringItsCopyCountsItsParentOnce(t *testing.T) {
	h := newHome(t)
	h.s.now = func() time.Time { return time.Date(2026, 12, 22, 10, 0, 0, 10e6, time.UTC) }
	line := func(at, kind, payload string) string {
		return fmt.Sprintf(`{"timestamp":"2026-12-22T%sZ","type":"%s","payload":%s}`+"\n", at, kind, payload)
	}
	count := func(at string, total, last int) string {
		return line(at, "event_msg", fmt.Sprintf(`{"type":"token_count","info":{"total_token_usage":{"input_tokens":%d},"last_token_usage":{"input_tokens":%d}}}`, total, last))
	}
	meta := func(at, id, from string) string {
		return line(at, "session_meta", `{"id":"`+id+`"`+from+`,"cwd":"/work/docs"}`)
	}
	model, settings := `{"model":"priced"}`, `{"type":"thread_settings_applied"}`
	h.write(".codex/sessions/rollout-"+uuidA+".jsonl", meta("09:00:00", uuidA, "")+line("09:00:01", "turn_context", model)+count("09:01:00", 1000, 1000))
	fork := ".codex/sessions/rollout-" + uuidB + ".jsonl"
	head := meta("10:00:00.000", uuidB, `,"forked_from_id":"`+uuidA+`"`) + meta("10:00:00.001", uuidA, "") + line("10:00:00.002", "event_msg", settings) +
		line("10:00:00.003", "turn_context", model) + count("10:00:00.004", 1000, 1000)
	h.write(fork, head)
	h.scan()
	h.write(fork, head+line("10:00:00.005", "event_msg", settings)+count("10:05:00", 1007, 7))
	h.s.now = func() time.Time { return time.Date(2026, 12, 22, 11, 0, 0, 0, time.UTC) }
	h.scan()
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 1007})
}

func TestAPartReadByANewerFoldDropsNothing(t *testing.T) {
	h := newHome(t)
	name := "rollout-" + uuidA + ".jsonl"
	h.write(".codex/sessions/a/"+name, codexLog(1000))
	other := ".codex/sessions/b/" + name + ".zst"
	h.write(other, zstdRaw(strings.ReplaceAll(codexLog(9000), "10:01", "10:02")))
	h.scan()
	want := dayTokens(h.query(7, "UTC"))
	h.write(".spacevibe/"+LedgerFileName, strings.Replace(h.ledger(), `{"v":1,"cli"`, `{"v":0,"cli"`, 1))
	h.write(other, "junk")
	h.scan()
	wantDays(t, h.query(7, "UTC"), want)
}

func TestAnAbsurdCountStopsOnlyItsOwnLog(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), strings.Replace(said("2026-12-22T10:00:00Z", "a", "priced", 7), ":7,", ":1e308,", 1))
	h.write(claudeLog(uuidB), said("2026-12-22T10:00:00Z", "b", "priced", 5))
	if res := h.scan(); res.Unreadable != 1 {
		t.Fatalf("%+v", res)
	}
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 5})
}

func TestABrokenCopyDoesNotHideTheGoodOne(t *testing.T) {
	h := newHome(t)
	name := "rollout-2026-12-22T10-00-00-" + uuidA + ".jsonl"
	h.write(".codex/sessions/a/"+name, codexLog(1000))
	broken := h.write(".codex/sessions/b/"+name+".zst", "junk")
	if res := h.scan(); res.Unreadable != 1 {
		t.Fatalf("%+v", res)
	}
	want := map[string]float64{"2026-12-22": 1050}
	wantDays(t, h.query(7, "UTC"), want)
	before := h.ledger()
	if h.scan(); h.ledger() != before {
		t.Fatal("a scan with nothing new wrote the ledger")
	}
	if err := os.Remove(broken); err != nil {
		t.Fatal(err)
	}
	if res := h.scan(); res.Unreadable != 0 {
		t.Fatalf("%+v", res)
	}
	wantDays(t, h.query(7, "UTC"), want)
}

func TestAnArchivedCodexSessionIsTheSameSession(t *testing.T) {
	h := newHome(t)
	name := "rollout-2026-12-22T10-00-00-" + uuidA + ".jsonl"
	path := h.write(".codex/sessions/2026/12/22/"+name, codexLog(1000))
	h.scan()
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	h.write(".codex/archived_sessions/"+name, codexLog(1000)+strings.ReplaceAll(codexLog(1500), "10:01:00", "10:02:00"))
	if res := h.scan(); res.Logs != 1 {
		t.Fatalf("%+v", res)
	}
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 1550})
}

// A CLI the person turned off is in no figure, and its models and projects are in no list.
func TestQueryWithoutACLI(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-21T10:00:00Z", "a", "claude-only", 1))
	h.write(".codex/sessions/2026/12/22/rollout-2026-12-22T10-00-00-"+uuidB+".jsonl", codexLog(1000))
	h.scan()
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-21": 1, "2026-12-22": 1050})
	res := h.query(7, "UTC", usage.Claude)
	wantDays(t, res, map[string]float64{"2026-12-22": 1050})
	if res.Total.Tokens != 1050 || res.Total.Sessions != 1 || len(res.Projects) != 1 || len(res.Models) != 1 || len(res.UnpricedModels) != 0 || *res.Since != "2026-12-22" {
		t.Fatalf("%+v", res)
	}
}

func codexLog(total int) string {
	return `{"timestamp":"2026-12-22T10:00:00Z","type":"session_meta","payload":{"id":"x","cwd":"/work/docs"}}` + "\n" +
		`{"timestamp":"2026-12-22T10:00:01Z","type":"turn_context","payload":{"model":"priced"}}` + "\n" +
		fmt.Sprintf(`{"timestamp":"2026-12-22T10:01:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":%d,"cached_input_tokens":400,"output_tokens":50,"reasoning_output_tokens":10}}}}`, total) + "\n"
}

// zstdRaw is a zstd frame of one uncompressed block.
func zstdRaw(payload string) string {
	out := binary.LittleEndian.AppendUint32([]byte{0x28, 0xB5, 0x2F, 0xFD, 0xA0}, uint32(len(payload)))
	header := uint32(len(payload))<<3 | 1
	return string(append(out, byte(header), byte(header>>8), byte(header>>16))) + payload
}

func TestACompressedMovedOrCopiedLogIsTheSameLog(t *testing.T) {
	h := newHome(t)
	name := "rollout-2026-12-22T10-00-00-" + uuidA
	plain := h.write(".codex/sessions/2026/12/22/"+name+".jsonl", codexLog(1000))
	h.scan()
	want := map[string]float64{"2026-12-22": 1050} // 600 new input, 400 cached, 50 output with its reasoning
	wantDays(t, h.query(7, "UTC"), want)
	if err := os.Remove(plain); err != nil {
		t.Fatal(err)
	}
	h.write(".codex/sessions/2026/12/22/"+name+".jsonl.zst", zstdRaw(codexLog(1000)))
	if res := h.scan(); res.Read != 1 {
		t.Fatalf("%+v", res)
	}
	wantDays(t, h.query(7, "UTC"), want)
	h.write(".codex/sessions/other/"+name+".jsonl", codexLog(1000))
	h.scan()
	res := h.query(7, "UTC")
	wantDays(t, res, want)
	if res.Total.Sessions != 1 {
		t.Fatalf("%d sessions", res.Total.Sessions)
	}
}

func TestLogsWithoutASessionIDAreNotMixedUp(t *testing.T) {
	h := newHome(t)
	h.write(".claude/projects/one/main.jsonl", said("2026-12-22T10:00:00Z", "a", "priced", 1))
	h.write(".claude/projects/two/main.jsonl", said("2026-12-22T10:00:00Z", "b", "priced", 2))
	h.scan()
	res := h.query(7, "UTC")
	wantDays(t, res, map[string]float64{"2026-12-22": 3})
	if res.Total.Sessions != 2 {
		t.Fatalf("%d sessions", res.Total.Sessions)
	}
}

func TestASubagentBelongsToItsSession(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 1))
	h.write(".claude/projects/-work-acme/"+uuidA+"/subagents/agent-1.jsonl", said("2026-12-22T10:00:00Z", "b", "priced", 2))
	h.write(".claude/projects/-work-acme/"+uuidB+"/subagents/agent-1.jsonl", said("2026-12-22T10:00:00Z", "c", "priced", 4))
	h.scan()
	res := h.query(7, "UTC")
	if res.Total.Tokens != 7 || res.Total.Sessions != 2 {
		t.Fatalf("%+v", res.Total)
	}
}

func TestCostNeverGuessesAPrice(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 2_000_000)+said("2026-12-22T10:00:00Z", "b", "strange", 7)+said("2026-12-23T10:00:00Z", "c", "strange", 1))
	h.write(".codex/sessions/2026/12/22/rollout-"+uuidB+".jsonl", codexLog(1000))
	h.scan()
	res := h.query(7, "UTC")
	if got := *res.Total.USD; math.Abs(got-2.00105) > 1e-9 || res.Total.UnpricedTokens != 8 || res.Total.Sessions != 2 {
		t.Fatalf("total %v %+v", got, res.Total)
	}
	if fmt.Sprint(res.UnpricedModels) != "[strange]" || res.Models[1].USD != nil {
		t.Fatalf("models %+v", res.Models)
	}
	if day := res.Days[5]; day.Key != "2026-12-23" || day.USD != nil || day.Tokens != 1 {
		t.Fatalf("a day nobody can price: %+v", day)
	}
	if p := res.Projects; len(p) != 2 || *p[0].Name != "acme" || *p[0].Path != "/work/acme" || *p[1].Name != "docs" || p[1].CLIs[0].CLI != usage.Codex {
		t.Fatalf("projects %+v", p)
	}
	if last := *res.Projects[0].LastAt; last != float64(time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC).UnixMilli()) {
		t.Fatalf("last %v", last)
	}
}

func TestARecordWithNoTimeIsInNoPeriod(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("not a time", "a", "priced", 9)+said("2026-12-22T10:00:00Z", "b", "priced", 1))
	h.scan()
	if res := h.query(366, "UTC"); res.UndatedTokens != 9 || res.Total.Tokens != 1 {
		t.Fatalf("%v undated, %v in all", res.UndatedTokens, res.Total.Tokens)
	}
}

// A worktree is counted for its repository, also after the worktree is gone.
func TestAWorktreeKeepsItsProject(t *testing.T) {
	h := newHome(t)
	tree := filepath.Join(h.root, "trees", "feature")
	h.write("trees/feature/.git", "gitdir: "+filepath.Join(h.root, "work", "acme")+"/.git/worktrees/feature\n")
	line := strings.Replace(said("2026-12-22T10:00:00Z", "a", "priced", 1), "/work/acme", tree, 1)
	h.write(claudeLog(uuidA), line)
	h.scan()
	if p := h.query(7, "UTC").Projects; len(p) != 1 || *p[0].Name != "acme" || *p[0].Path != filepath.Join(h.root, "work", "acme") {
		t.Fatalf("%+v", p)
	}
	if err := os.RemoveAll(filepath.Join(h.root, "trees")); err != nil {
		t.Fatal(err)
	}
	h.write(claudeLog(uuidA), line+said("2026-12-22T11:00:00Z", "b", "priced", 1))
	h.scan()
	if p := h.query(7, "UTC").Projects; len(p) != 1 || *p[0].Name != "acme" || *p[0].Path != filepath.Join(h.root, "work", "acme") {
		t.Fatalf("%+v", p)
	}
}

// Logs are read several at once, so the order they finish in must not show in the ledger or in the progress.
func TestManyLogsMakeTheSameLedgerEveryTime(t *testing.T) {
	const count = 3*ProgressEvery + 7
	scan := func() (string, float64) {
		h := newHome(t)
		for i := range count {
			id := fmt.Sprintf("%08d-1111-4111-8111-111111111111", i)
			h.write(claudeLog(id), said("2026-12-22T10:00:00Z", id, "priced", 1)+said("2026-12-22T11:00:00Z", "copied into every log", "priced", i))
		}
		var seen []Progress
		res, err := h.s.Scan(context.Background(), func(p Progress) { seen = append(seen, p) })
		if err != nil || res.Logs != count || res.Read != count || res.Unreadable != 0 {
			t.Fatalf("%+v %v", res, err)
		}
		if want := []Progress{{20, count}, {40, count}, {60, count}, {count, count}}; fmt.Sprint(seen) != fmt.Sprint(want) {
			t.Fatalf("progress %v, want %v", seen, want)
		}
		doc, _, err := loadLedger(h.s.roots.Data)
		if err != nil {
			t.Fatal(err)
		}
		for key, e := range doc.Logs {
			e.Stamp = "" // the time of the file
			doc.Logs[key] = e
		}
		text, err := json.Marshal(doc)
		if err != nil {
			t.Fatal(err)
		}
		return string(text), h.query(7, "UTC").Total.Tokens
	}
	first, tokens := scan()
	if tokens != count+count-1 { // the copied reply counts once, at its largest
		t.Fatalf("%v tokens, want %d", tokens, 2*count-1)
	}
	for range 3 {
		if again, _ := scan(); again != first {
			t.Fatal("the same logs made another ledger")
		}
	}
}

func TestAPanicInAReaderReachesTheCaller(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("the panic was lost")
		}
	}()
	_ = readChanged(context.Background(), make([]source, 9), ledgerFile{}, 0, func(source, entry, bool) { panic("x") })
}

func TestTheHistoryAgreesWithActivity(t *testing.T) {
	h := newHome(t)
	path := h.write(".codex/sessions/2026/12/22/rollout-"+uuidA+".jsonl", codexLog(1000)+codexLog(1300)+codexLog(1100))
	h.scan()
	models, ok, err := activity.LogTokens(context.Background(), path, activity.CLICodex)
	if !ok || err != nil || len(models) != 1 {
		t.Fatal(models, ok, err)
	}
	if got := h.query(7, "UTC").Total.Tokens; got != tokensOf(models[0].Usage) {
		t.Fatalf("history %v, Activity %v", got, tokensOf(models[0].Usage))
	}
}

func TestLogsCleanMovedAreCountedOnceEach(t *testing.T) {
	h := newHome(t)
	path := h.write(claudeLog(uuidA), said("2026-12-21T10:00:00Z", "a", "priced", 1)+said("2026-12-22T10:00:00Z", "b", "priced", 10))
	scanner := usage.NewScanner(h.s.roots)
	records, err := scanner.ArchiveRecords(context.Background(), []usage.LogRef{{Path: path, CLI: usage.Claude}}, func(ctx context.Context, path string, cli usage.CLI) ([]usage.ModelTokens, bool, error) {
		models, ok, err := activity.LogTokens(ctx, path, activity.CLI(cli))
		out := []usage.ModelTokens{}
		for _, m := range models {
			out = append(out, usage.ModelTokens{Model: m.Model, Input: m.Usage.Input})
		}
		return out, ok, err
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := usage.AddToArchive(h.s.roots.Data, records); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(path, filepath.Join(h.root, "gone")); err != nil {
		t.Fatal(err)
	}
	// Moved before any scan: whole, on the day it began.
	h.scan()
	res := h.query(7, "UTC")
	wantDays(t, res, map[string]float64{"2026-12-21": 11})
	if res.DatedByStart != 1 || res.Projects[0].Name != nil {
		t.Fatalf("%+v", res)
	}
	if res = h.query(7, "UTC", usage.Claude); res.Total.Tokens != 0 || res.DatedByStart != 0 || res.Since != nil {
		t.Fatalf("without Claude Code: %+v", res)
	}
	// Undo puts the log back: its own times win, and the archive adds nothing.
	if err := os.Rename(filepath.Join(h.root, "gone"), path); err != nil {
		t.Fatal(err)
	}
	h.scan()
	res = h.query(7, "UTC")
	wantDays(t, res, map[string]float64{"2026-12-21": 1, "2026-12-22": 10})
	if res.DatedByStart != 0 {
		t.Fatalf("%+v", res)
	}
}

func TestABrokenLedgerIsNeverReplaced(t *testing.T) {
	for _, text := range []string{"{", `{"v":2,"logs":{}}`, `{"v":1,"logs":{"x":null}}`, `{"v":1,"logs":{"x":{"cli":"claude","models":[],"rows":[[1,3,0,0,0,0,0]],"ids":"AAAAAAAAAAA="}}}`,
		`{"v":1,"logs":{"x":{"cli":"claude","models":["m"],"rows":[[1,0,-5,0,0,0,0]],"ids":"AAAAAAAAAAA="}}}`, `{"v":1,"logs":{"x":{"cli":"claude","models":["m"],"rows":[[1,0,5,0,0,0,0]],"ids":""}}}`} {
		h := newHome(t)
		h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 1))
		h.write(".spacevibe/"+LedgerFileName, text)
		_, scanErr := h.s.Scan(context.Background(), nil)
		_, queryErr := h.s.Query(context.Background(), QueryParams{Days: 7, TimeZone: "UTC"})
		for _, err := range []error{scanErr, queryErr} {
			if e, ok := coreerr.As(err); !ok || e.Status != coreerr.StatusConflict || e.Message != LedgerUnreadableMessage {
				t.Fatalf("%q: %v", text, err)
			}
		}
		if h.ledger() != text {
			t.Fatalf("%q was replaced", text)
		}
	}
}

func TestAnUnreadableLogKeepsItsHistory(t *testing.T) {
	h := newHome(t)
	rel := ".codex/sessions/2026/12/22/rollout-" + uuidA + ".jsonl.zst"
	h.write(rel, zstdRaw(codexLog(1000)))
	h.scan()
	before := h.ledger()
	h.write(rel, zstdRaw(codexLog(1000))[:60])
	if res := h.scan(); res.Unreadable != 1 || res.Read != 0 {
		t.Fatalf("%+v", res)
	}
	if h.ledger() != before {
		t.Fatal("the ledger changed")
	}
}

func TestACancelledScanChangesNothing(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 1))
	ctx, cancel := context.WithCancel(context.Background())
	if _, err := h.s.Scan(ctx, func(Progress) { cancel() }); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	if _, err := os.Stat(ledgerPath(h.s.roots.Data)); !os.IsNotExist(err) {
		t.Fatal("a cancelled scan wrote the ledger")
	}
}

// Another Winch published while this one read: both are kept.
func TestPublishAddsToTheLedgerAsItIsNow(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 1))
	other := NewService(h.s.roots)
	other.now, other.prices = h.s.now, h.s.prices
	if _, err := h.s.Scan(context.Background(), func(Progress) {
		h.write(claudeLog(uuidB), said("2026-12-23T10:00:00Z", "b", "priced", 2))
		if _, err := other.Scan(context.Background(), nil); err != nil {
			t.Error(err)
		}
	}); err != nil {
		t.Fatal(err)
	}
	wantDays(t, h.query(7, "UTC"), map[string]float64{"2026-12-22": 1, "2026-12-23": 2})
}

func TestTheLedgerIsPrivateAndHoldsNoText(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), `{"type":"user","timestamp":"2026-12-22T09:00:00Z","message":{"content":"my secret prompt"}}`+"\n"+said("2026-12-22T10:00:00Z", "msg-id", "priced", 1))
	h.scan()
	info, err := os.Stat(ledgerPath(h.s.roots.Data))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatal(info.Mode(), err)
	}
	if text := h.ledger(); strings.Contains(text, "secret") || strings.Contains(text, "msg-id") || !json.Valid([]byte(text)) {
		t.Fatal(text)
	}
}

func TestQueryRefusesBadParams(t *testing.T) {
	h := newHome(t)
	for _, p := range []QueryParams{{Days: 0, TimeZone: "UTC"}, {Days: 367, TimeZone: "UTC"}, {Days: 7}, {Days: 7, TimeZone: "Local"}, {Days: 7, TimeZone: "Mars/Base"}, {Days: 7, TimeZone: "../etc/passwd"}} {
		if _, err := h.s.Query(context.Background(), p); err == nil {
			t.Errorf("%+v was accepted", p)
		}
	}
}

func TestASecondScanIsRefused(t *testing.T) {
	h := newHome(t)
	h.write(claudeLog(uuidA), said("2026-12-22T10:00:00Z", "a", "priced", 1))
	_, err := h.s.Scan(context.Background(), func(Progress) {
		if _, err := h.s.Scan(context.Background(), nil); err == nil {
			t.Error("two scans ran at once")
		}
	})
	if err != nil {
		t.Fatal(err)
	}
}
