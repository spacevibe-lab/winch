# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

`AGENTS.md` above is the source of truth: commands, toolchain rules (B2–B11) and boundary rules (S-R1–S-R6). This file adds only what it does not say.

## Running one test

- **Go, one package or test:** `cd core && SPACEVIBE_TEST=1 go test -count=1 -run TestName ./internal/usage/`. Without `SPACEVIBE_TEST=1` the real-home guard is off (S-R1).
- **App, one unit test file:** `cd app && SPACEVIBE_CORE_BINARY=../.build/winch-core/winch npx vitest run test/unit/connection.test.ts`. Build the core first (`scripts/build-core.sh .build/winch-core/winch`); the tests fall back to that path when the variable is unset. The smoke test is `cd app && npm run build && npx playwright test`: it launches `app/out`, so skipping the build tests stale code.
- **Contract tests** (`core/cmd/winch/contract*_test.go`) build the core twice, as shipped and with `-tags contracttest` (debug methods), and compare against `core/testdata/rpc/*.jsonl`. `cd core && SPACEVIBE_TEST=1 go test -count=1 ./cmd/winch -update` rewrites those transcripts. `internal/inventory` and `internal/rules` have their own `-update-*` flags for a few golden files. `scripts/test.sh` checks the frozen goldens against `core/testdata/fixtures/SHA256SUMS` (SV5).
- **UI by hand or as screenshots:** `scripts/dev-fixture.sh` runs the app on a synthetic home; `--shots <dir>` writes one headless 1440x900 PNG per page, `SPACEVIBE_SHOT_SCREEN` is a comma list of page keys. Never test a write with `scripts/dev.sh`, which reads the real config.

## Architecture in one pass

Details: [docs/internals/overview.md](docs/internals/overview.md), then the page per subsystem in [docs/internals/README.md](docs/internals/README.md).

- **Three parts of the shell, one core child.** The Electron main process ([`app/src/main`](app/src/main)) owns the window and the only core child, `winch rpc` over JSON-RPC 2.0 on stdio, through one Electron-free client in `src/main/core` (`CoreConnection`, `CoreSession`, `LineFramer`). The preload ([`app/src/preload`](app/src/preload)) exposes `window.winch` (`call`, `identity`, `on`) and forwards only the methods in `CORE_METHODS` ([`app/src/shared/methods.ts`](app/src/shared/methods.ts)); the main process checks the name and the params again. The renderer ([`app/src/renderer`](app/src/renderer)) is sandboxed React with no Node access. The wire contract is [core-protocol.md](docs/internals/core-protocol.md).
- **Restarts never resend a write.** A read in flight when the core dies is sent once more on a new core; a write fails with the fixed "restarted" failure, because the dead core may have applied it. `READ_METHODS` in `methods.ts` is the read list; any method not in it counts as a write, so a new read method must be added there.
- **The core owns every read and write.** `core/cmd/winch` is the entry point and RPC wiring, and `core/internal/<subsystem>` holds the logic (`inventory`, `usage`, `activity`, `limits`, `rules`, `mutate`, `clean`, …). Unreadable files come back as `problems`, never as an empty result.
- **Every write is journaled.** It takes the write lock (an in-process mutex plus `flock` on `<data>/write.lock`), edits through the atomic-write path in `fsx` and returns a journal reference. Undo is `journal.undo` on that reference. Outside the journal are only Stop and `clean.putBack`, which finishes a move that was cut short.
- **Usage is streamed, Activity is a subscription.** `usage.scan` sends `usage/progress`, and the core keeps the result for `loadout.rows`. Activity sends one full report, then a new full report only when something changed.
- **One UI, mostly not built yet.** The renderer has the frame (sidebar, page header) and the Inbox, Skills, Subagents, Hooks, Rules, Limits, Activity, Storage, Agents and Settings pages; the other pages come back in the order of EP2 in the [equipment pages spec](docs/specs/2026-12-22-equipment-pages.md). How the shell holds core state: [shell-data-flow.md](docs/internals/shell-data-flow.md).
- **The Go code ports a deleted Swift/Node engine.** The goldens were recorded from that engine, so JSON, text trimming and sorting, regex, paths and float printing must match it, not Go's defaults. The list of traps is in [overview.md](docs/internals/overview.md). Config JSON goes through `ojson`, never a struct.

## Docs layout

Requirements are in `docs/specs/`, execution and handoffs in `docs/plans/`, and the backlog in `docs/BACKLOG.md` (B10). [docs/README.md](docs/README.md) names the one current page per topic. Owner decisions are cited by id (`D…`, `SV…`, `RD…`, `SK…`) and are never narrowed.
