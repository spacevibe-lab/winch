# Token history and cost

How the core remembers the tokens Claude Code and Codex used and answers what they would cost at API rates. The Usage page draws the answer ([shell-data-flow.md](shell-data-flow.md)). The count of one log is Activity's fold ([usage.md](usage.md#rules-that-are-easy-to-get-wrong)); this page is about keeping it and asking it. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

Code: [`core/internal/tokens`](../../core/internal/tokens): [`ledger.go`](../../core/internal/tokens/ledger.go) (the file, how two reads of one log combine), [`scan.go`](../../core/internal/tokens/scan.go) and [`query.go`](../../core/internal/tokens/query.go).

## Runtime path

1. The shell calls `tokens.scan` ([core-protocol.md](core-protocol.md)) after each finished log scan, whatever page is open, because the agents delete old logs. A second scan while one runs is a 409.
2. The scan lists the logs with `logs.Walk` and groups the files that are one log by `logKey`. A log whose stamp (size and mtime of its files) and `FoldVersion` match the ledger is not read.
3. The others are folded whole by `activity.EachUsage`, which gives each addition with the time of its record. The additions go into buckets of a quarter of an hour per model.
4. `publish` takes the write lock, reads the ledger again, combines what was read with it and writes the file once, atomically, mode 0600. A scan with nothing new writes nothing.
5. `tokens.query` reads the ledger, picks the buckets whose local day is in the period, and adds them up by day, project and model. The logs Clean moved that the ledger does not know come from `<data>/usage-archive.json`.

## Rules that are easy to get wrong

- **The ledger is not a cache.** `<data>/token-ledger.json` is the only copy of what deleted logs held. A log that is gone, or cannot be read to the end, keeps its entry. A ledger that cannot be read answers 409 for the scan and the query and is never replaced. Do not add a rebuild.
- **A longer read replaces, a shorter one only adds.** `combine` compares the length of the log's text (the same for a log and its `.zst`). A log grows, so a read at least as long holds all the earlier one did. A shorter one was cut: each bucket then keeps the larger count, so nothing is lost and nothing counts twice. A read by a newer `FoldVersion` replaces the entry whatever its length; bump it whenever the fold changes what a log yields.
- **A log is known by its session id, not by its path.** `logKey` is the path from the last part that ends in a UUID on, without the log suffix, so a compressed, moved or copied log is the same log. A path without a UUID is its own key, so two logs named `main.jsonl` stay apart.
- **Buckets are a quarter of an hour in UTC, and days are made at query time.** Every time zone in use is a whole number of quarters from UTC, so a bucket lies in one local day in any zone and across clock changes. Do not store days. `timeZone` is a name, not an offset, because the offset changes with the date; the zone data is linked into the binary.
- **A record without a time is in no period.** Its tokens are counted in `undatedTokens` and never dated by the file's mtime.
- **Tokens without a price are never $0.** `usd` is null when no token of a row has a price, else it covers the priced part and `unpricedTokens` says what it leaves out. Prices are today's table applied to the whole history.
- **A log Clean moved before any scan has no times.** The archive keeps its tokens per model and the day it began, so it counts whole on that day, with no project, and `datedByStart` says how many there are. Once the ledger knows a log, its archive record is ignored.
- **The days before `since` are unknown, not empty.** The shell says so.
- **The project is resolved when a log is read.** `activity.ProjectFolder` needs the worktree on disk, and a worktree is often gone later, so the ledger keeps the answer and a later read that no longer finds it does not overwrite it.
- **A session that Claude Code copies into a new log on resume counts in both.** The message ids are compared within one log only, as in Activity.
- **The ledger holds no log text (S-R3):** counts, times, model names, session ids and project folders.

## Verification

`cd core && SPACEVIBE_TEST=1 go test -count=1 ./internal/tokens`. The contract case `tokens_scan_then_query` drives both methods over the wire, and `cd app && npx playwright test usage` the page on a synthetic home.
