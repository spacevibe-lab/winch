package activity

import (
	"context"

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
	if _, ok, err := foldWhole(ctx, st, path); !ok {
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
	// Bytes is the size of the log's text, the same for a plain log and its compressed twin.
	Bytes int64
}

// EachUsage is LogTokens with the times: it calls each for every addition to a model's tokens, in log order, with the
// time of its record in ms, 0 when it has none. The additions of a model sum to what LogTokens returns for it.
func EachUsage(ctx context.Context, path string, cli CLI, each func(model string, at float64, added pricing.Usage)) (use LogUse, ok bool, err error) {
	st := newLogState(cli)
	st.onUsage = each
	bytes, ok, err := foldWhole(ctx, st, path)
	return LogUse{CWD: st.cwd, Worktree: st.worktreeOriginal, Bytes: bytes}, ok, err
}

// foldWhole folds a log from its first line to its last.
func foldWhole(ctx context.Context, st *logState, path string) (bytes int64, ok bool, err error) {
	lines := 0
	_, readErr := logs.ForEachLine(path, tokenLineCap, func(line []byte) error {
		if lines++; lines%tokenCancelLines == 0 {
			if err := ctx.Err(); err != nil {
				return err
			}
		}
		bytes += int64(len(line)) + 1
		fold(st, line)
		return nil
	})
	if readErr != nil {
		return 0, false, ctx.Err()
	}
	// The whole log has been read, so lines a fork's copy still holds are the log's own (logs.CodexForkCopy.Flush).
	if st.cli == CLICodex {
		codexReleaseHeld(st, 0, true)
	}
	return bytes, true, nil
}
