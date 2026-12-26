package activity

import (
	"context"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"testing"

	"winch.spacevibe.dev/core/internal/goldentest"
	"winch.spacevibe.dev/core/internal/logs"
	"winch.spacevibe.dev/core/internal/pricing"
)

// The read for tokens alone skips most lines unparsed. It must report the same additions, folder and models as the whole
// fold, or a token history would change without a new FoldVersion.
func TestTokensOnlyAgreesWithTheWholeFold(t *testing.T) {
	type file struct {
		cli  CLI
		path string
	}
	var files []file
	home, err := goldentest.Materialize()
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range logs.Walk(filepath.Join(home, ".claude", "projects")) {
		files = append(files, file{CLIClaude, path})
	}
	for _, path := range logs.Walk(filepath.Join(home, ".codex", "sessions")) {
		files = append(files, file{CLICodex, path})
	}
	if len(files) < 5 {
		t.Fatalf("the fixture home has only %d logs", len(files))
	}
	dir := t.TempDir()
	for name, log := range map[string]struct {
		cli  CLI
		text string
	}{
		"claude": {CLIClaude, `{"type":"assistant","timestamp":"2026-12-22T10:00:00Z","message":{"id":"a","model":"m1","usage":{"input_tokens":5,"output_tokens":1},"content":[{"type":"tool_use","id":"t1","name":"Read","input":{}}]}}
{"type":"user","cwd":"/not/this/one","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"x"}]}}
{"type":"user","cwd":"/work/app","message":{"content":"hello"}}
{"type":"user","cwd":"/work/other","message":{"content":"the first folder stays"}}
{"type":"assistant","timestamp":"2026-12-22T10:00:01Z","message":{"id":"a","model":"m1","usage":{"input_tokens":5,"output_tokens":9}}}
{"type":"assistant","message":{"id":"b","model":"m2","content":[{"type":"text","text":"a model with no usage"}]}}
{"type":"assistant","timestamp":"2026-12-22T10:00:02Z","message":{"id":"c","model":"<synthetic>","usage":{"input_tokens":7}}}
{"type":"assistant","message":{"id":"broken","model":"m3","usage":{"input_tokens":7}}
{"type":"assistant","uuid":"u1","message":{"usage":{"input_tokens":3,"cache_creation_input_tokens":4,"cache_creation":{"ephemeral_1h_input_tokens":2}}}}
{"type":"worktree-state","worktreeSession":{"originalCwd":"/work/original"}}
`},
		"claude folder in a tracked result": {CLIClaude, `{"type":"assistant","message":{"id":"a","model":"m1","usage":{"input_tokens":5},"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"ls"}}]}}
{"type":"user","cwd":"/work/app","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"x"}]}}
{"type":"assistant","cwd":"/work/other","message":{"id":"b","model":"m1","usage":{"input_tokens":5}}}
`},
		"codex": {CLICodex, `{"timestamp":"2026-12-22T10:00:00Z","type":"session_meta","payload":{"id":"x"}}
{"timestamp":"2026-12-22T10:00:01Z","type":"turn_context","payload":{"model":"g1","cwd":"/work/app"}}
{"timestamp":"2026-12-22T10:00:02Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":9,"cached_input_tokens":4,"output_tokens":2}}}}
{"timestamp":"2026-12-22T10:00:03Z","type":"response_item","payload":{"type":"function_call","name":"exec_command","call_id":"c","arguments":"{\"cmd\":\"echo '\\\"type\\\":\\\"token_count\\\"'\"}"}}
{"timestamp":"2026-12-22T10:00:04Z","type":"turn_context","payload":{"model":"g2","cwd":"/work/other"}}
{"timestamp":"2026-12-22T10:00:05Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":19,"cached_input_tokens":4,"output_tokens":3}}}}
`},
	} {
		path := filepath.Join(dir, name+".jsonl")
		if err := os.WriteFile(path, []byte(log.text), 0o600); err != nil {
			t.Fatal(err)
		}
		files = append(files, file{log.cli, path})
	}

	read := func(f file, tokensOnly bool) string {
		st := newLogState(f.cli)
		st.tokensOnly = tokensOnly
		out := ""
		st.onUsage = func(model, id string, at float64, added pricing.Usage) {
			out += fmt.Sprintln(model, id, at, added)
		}
		ok, err := foldWhole(context.Background(), st, f.path, math.Inf(1))
		return out + fmt.Sprintln(st.metrics.Entries(), st.cwd, st.worktreeOriginal, ok, err)
	}
	used := 0
	for _, f := range files {
		whole := read(f, false)
		if got := read(f, true); got != whole {
			t.Errorf("%s: tokens only\n%swhole\n%s", filepath.Base(f.path), got, whole)
		}
		if len(whole) > 0 && whole[0] != '[' {
			used++
		}
	}
	if used < 4 {
		t.Fatalf("only %d logs had tokens", used)
	}
}
