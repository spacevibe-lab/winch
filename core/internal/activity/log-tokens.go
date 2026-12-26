package activity

import (
	"context"
	"math"

	"winch.spacevibe.dev/core/internal/logs"
	"winch.spacevibe.dev/core/internal/pricing"
)

// tokenLineCap is the longest line LogTokens folds, the cap the engine's tail reads use.
const tokenLineCap = 16 << 20

// tokenCancelLines is how many lines LogTokens reads between looks at the context.
const tokenCancelLines = 4096

// ModelTokens is one model's tokens in one log.
type ModelTokens struct {
	Model string
	Usage pricing.Usage
}

// LogTokens folds a whole log from its first line, the same fold a session read uses, and returns its tokens per model
// in the order the models first appeared. Clean archives them before the log moves (CL-R3). ok is false when the log
// cannot be read to the end; the error is only the context's. The log text never leaves this function (S-R3).
func LogTokens(ctx context.Context, path string, cli CLI) (tokens []ModelTokens, ok bool, err error) {
	st := newLogState(cli)
	st.tokensOnly = true
	if ok, err := foldWhole(ctx, st, path, math.Inf(1)); !ok {
		return nil, false, err
	}
	for _, m := range st.metrics.Entries() {
		tokens = append(tokens, ModelTokens{Model: m.Key, Usage: m.Value})
	}
	return tokens, true, nil
}

// LogUse is what the token history keeps of one log beside its usage.
type LogUse struct {
	// CWD is the first working directory the log names, or "".
	CWD string
	// Worktree is the original folder Claude Code records for a session in a worktree, or "".
	Worktree string
	// Forking is true while Codex may still be copying the parent into this log: the uses that may be the parent's were
	// not reported, and a later read says whose they are.
	Forking bool
}

// EachUsage is LogTokens with the times: it calls each for every addition to a model's tokens, in log order, with the
// id of the reply ("" when the log gives none, as in Codex) and the time of its record in ms, 0 when it has none. The additions of a model sum to what LogTokens returns for it.
func EachUsage(ctx context.Context, path string, cli CLI, nowMs float64, each func(model, id string, at float64, added pricing.Usage)) (use LogUse, ok bool, err error) {
	st := newLogState(cli)
	st.tokensOnly = true
	st.onUsage = each
	ok, err = foldWhole(ctx, st, path, nowMs)
	return LogUse{CWD: st.cwd, Worktree: st.worktreeOriginal, Forking: st.cli == CLICodex && st.forkCopy.Holding()}, ok, err
}

// foldWhole folds a log from its first line to its last. Lines a fork's copy still holds then are the log's own, unless
// nowMs is so close to them that the copy may still be running.
func foldWhole(ctx context.Context, st *logState, path string, nowMs float64) (ok bool, err error) {
	lines := 0
	_, readErr := logs.ForEachLine(path, tokenLineCap, func(line []byte) error {
		if lines++; lines%tokenCancelLines == 0 {
			if err := ctx.Err(); err != nil {
				return err
			}
		}
		fold(st, line)
		return nil
	})
	if readErr != nil {
		return false, ctx.Err()
	}
	if st.cli == CLICodex {
		codexReleaseHeld(st, nowMs, math.IsInf(nowMs, 1))
	}
	return true, nil
}
