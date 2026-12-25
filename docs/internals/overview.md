# Overview

How the app is split between a Go core and an Electron shell, how a request travels, and the traps of Go code that must behave like the Swift and JavaScript code the goldens were recorded from. Read this first, then the page for the code you touch ([index](README.md)). Terms follow [GLOSSARY.md](../../GLOSSARY.md).

Requirements: [spec](../specs/2026-11-02-spacevibe.md) and [decision ledger](../specs/2026-11-07-core-port-and-spacevibe-identity-decisions.md) (SV1 to SV17). Execution and progress: [plan](../plans/2026-11-07-go-core-and-spacevibe-identity.md). The Electron shell: [spec](../specs/2026-12-12-electron-shell.md) (EL1 to EL6). The wire contract: [core-protocol.md](core-protocol.md).

## Shell and core

- **The core is the engine; the shell is only UI.** The Go binary `winch` ([`core/`](../../core)) reads the CLIs' files, counts usage, watches sessions and makes every write. The Electron app in [`app/`](../../app) draws state and asks for changes. Its main process owns the one core client, which spawns the core as a child with argv `["rpc"]` and speaks JSON-RPC 2.0 over stdio (SV3, SV4, EL2); the renderer reaches it only through the preload bridge ([shell-data-flow.md](shell-data-flow.md)). Nothing in the app links engine code.
- **Why a child process, not a library.** The same engine must serve the shell on Windows and Linux too (SV2, EL4). A stdio child also keeps the shell free of any listener: the core opens no socket (S-R5).
- **Names come from the core.** The product name, version, env prefix and data folder are one constant each in [`internal/identity`](../../core/internal/identity/identity.go). The shell reads them from `initialize` and hard-codes only the core's path inside the bundle, `Contents/Resources/core/winch` (SV12).

## Data flow

1. The main process spawns `winch rpc` on the first request and sends `initialize`. A protocol-version mismatch is refused and stored as a startup problem with a fixed sentence.
2. The renderer asks for data through the bridge (`clis.registry`, `loadout.rows`, `mcp.rows`, `rules.snapshot`, `limits.read`, `activity.read`, `journal.history` and more); which page asks for what is in [shell-data-flow.md](shell-data-flow.md). The core reads the disk synchronously and answers with plain DTOs; unreadable files become `problems`, never an empty result.
3. Usage is the slow read. `usage.scan` streams `usage/progress`, and the core keeps its result so `loadout.rows` can attach counts without the shell sending them back.
4. Activity is a subscription: one full report, then a full report only when it changed (resync, never deltas).
5. A write (the writing methods of `loadout.*`, `mcp.*` and `rules.*`, `findings.keep`, `findings.unkeep`, `clean.move`) takes the write lock, edits through the atomic-write path, records one journal entry and returns its reference. Undo is `journal.undo` on that id. The same write ends old history ([journal retention and the trash sweep](mutations.md#journal-retention-and-the-trash-sweep)). Stopping a session is not a journal write and cannot be undone ([what Stop checks first](activity.md#rules-that-are-easy-to-get-wrong)); nor is `clean.putBack`, which only finishes a move that was cut short.
6. On stdin EOF the core cancels every in-flight request, waits at most 5 s (a write inside the lock finishes regardless) and exits 0.

## Where the fixtures and goldens live

| What | Where |
| --- | --- |
| Frozen goldens | [`core/testdata/fixtures/golden/`](../../core/testdata/fixtures/golden), listed with their hashes in [`SHA256SUMS`](../../core/testdata/fixtures/SHA256SUMS) |
| Synthetic homes the goldens ran on | [`core/testdata/fixtures/`](../../core/testdata/fixtures): `home`, `activity-home`, `rules-home`, `zst` |
| Materializer, canonical writer, diff, leak guard, freeze check | [`core/internal/goldentest`](../../core/internal/goldentest); rules in [core-protocol.md](core-protocol.md#canonical-golden-writer) |
| Recorded request and response transcripts | [`core/testdata/rpc/*.jsonl`](../../core/testdata/rpc), recorded and compared by the contract tests in `core/cmd/winch` |

The materialized home sits at the fixed path `/private/tmp/spacevibe-fixture-home`, and the fixture keeps its own `.spacevibe` folder. Hook and project ids in the goldens are hashes of absolute paths under that root, and the Node generator that wrote them is gone. Moving the root or the folder therefore changes every such id. It was done once, on 2026-11-22: with the Go core green at the old root, each id was recomputed at the new root by `TestGoldenInventoryHookAndProjectIDs`, substituted in the goldens, and `manifest.json` (digest) and `SHA256SUMS` were refreshed; the golden diff held ids only. Parity means canonical bytes of a named projection, not the Node bytes; each package's `golden_test.go` builds its projection and compares it through the [canonical writer](core-protocol.md#canonical-golden-writer).

## Swift-to-Go traps

The goldens were recorded from the Swift engine and the Node core before it, both deleted. Go code that reads or writes the same data must reproduce their behaviour where Go's defaults differ.

- **JSON.** `encoding/json` reorders keys, escapes `<>&` and U+2028, and quotes input in its errors. Config files go through [`ojson`](../../core/internal/ojson) (byte round trip, splice edits, last duplicate wins, depth 256), not through a struct.
- **JavaScript text rules.** Trimming, splitting, lengths and sort order follow JS (UTF-16 units, U+FEFF counted as space). `strings.TrimSpace`, `strings.Fields` and `unicode.IsSpace` give different answers.
- **Regex.** ICU patterns become RE2: no lookaround (a lookaround word boundary becomes Go's ASCII `\b`), `\s` lacks `\v`, `$` does not match before a final newline. Every pattern gets vectors.
- **Paths.** `Roots.resolvedPath` resolves the deepest existing ancestor of a missing path; `filepath.EvalSymlinks` fails on it. The real home comes from the password database, never `HOME` or `os.UserHomeDir`, or the real-home guard (S-R1) is void.
- **Writes.** An atomic write is a `O_EXCL` temp file, `fchmod`, `fsync`, read-back, a byte re-check, rename, and `unlink` on failure ([`fsx`](../../core/internal/fsx)). A symlinked target stays a link. A trash move across volumes needs a copy fallback, because `os.Rename` returns EXDEV. Clean's move to the macOS Trash is the opposite: it refuses EXDEV and never copies ([clean.md](clean.md#rules-that-are-easy-to-get-wrong)).
- **Locks.** Go's mutex is not re-entrant: split each write into a locked entry and an unlocked body. Two processes write the same data folder, so the lock also takes `flock` on `<data>/write.lock`.
- **Lines and sizes.** `bufio.Scanner` stops at 64 KB; log lines go up to 32 MiB in the usage scan and 16 MiB in the tail readers that Activity and Limits use ([tail-reader.go](../../core/internal/logs/tail-reader.go)), and zstd streams are capped at 512 MiB.
- **Equality.** Swift compares strings by canonical equivalence; Go compares bytes. A decomposed file name can sort or match differently.
- **Numbers.** Swift and Go print floats differently. Bytes on disk differ; parsed values agree. Only the golden writer needs JavaScript's text.
