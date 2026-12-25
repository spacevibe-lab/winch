# Standalone Go core, stdio protocol and Winch identity

Record: Active task plan
Started: 2026-11-07
Status, checked 2026-11-20: active. Built and committed: the Go core, the protocol, the Swift shell's cut-over to it and the rename (phases P0, PR, G0 to G2, S, R1, R3 to R6, X1's workflow). Open, all the owner's: the Sparkle key (R2), the runtime checks A1 to A5, X2, F1 and the gates REL1, GH2 and WEB1 to WEB3 (D-1 was answered and GH1 ran on 2026-11-21); see "Next action" in the Handoff.
Base revision: 39ff3f5 (main, clean at survey time)
Open items of older plans that this plan now owns are listed in "What this plan takes over" and, for the launch plan, in the Handoff.

Rule ids: W16 to W18, W21 to W23, UX1 to UX4 and UP1 to UP8 cited in this plan were the owner's global rules until 2026-11-19, when the FE-rules (`~/.claude/rules/frontend.md`, skill `kyant-ui-rules`) replaced them; the old-to-new mapping is in the docs-normalization plan (record removed 2026-11-22, in git history). The citations below are left as written.

## Requirements reference and delivery scope

- Decisions: [decision ledger](../specs/2026-11-07-core-port-and-spacevibe-identity-decisions.md) SV1 to SV17. Its "Open (not assumed)" items appear below as owner decisions D-1 to D-7. None of them is decided here.
- Product requirements and acceptance: [spec](../specs/2026-11-02-spacevibe.md), acceptance criteria 1 to 5 (AC1 to AC5), plus AC6 (eye), AC7 (updater) and AC10 (Limits). Its Platform and Identity sections are superseded by SV1 to SV4 and SV9 to SV13. P0.1 rewrites them and adds the W20 traceability table that the ledger says is still owed.
- In scope: a Go core in this repo (SV1, SV6); the stdio JSON-RPC protocol (SV3); a SwiftUI shell that reaches the core only through `CoreClient` (SV4); deleting the Node oracle and then the Swift engine (SV5); the rename (SV9, SV11 to SV13, SV15); the runtime acceptance checks S0.5, S0.4, S0.3, S8.1 and S8.2, run once on the Go core (SV7, SV8). Release, GitHub, DNS and deploy steps appear only as gates (SV14, SV16).
- Out of scope (ledger): the Windows and Linux shells, the visual design of the `winch.spacevibe.dev` landing page, and any edit outside this repo. See "Out of this plan, hand off".

### What this plan takes over from 2026-11-02-spacevibe-swiftui.md (record removed 2026-11-22, in git history)

| Old task | Fate here |
| --- | --- |
| S0.1, S0.2 | Kept as history. CZstd (S0.2) is deleted in S.8; `klauspost/compress` replaces it in Go. |
| S0.3 TCC | Superseded by A3: Go core, `dev.spacevibe.winch` identity. |
| S0.4 process facts and Stop | Superseded by A2, plus G1.9 and G2.2 (ported tests). |
| S0.5 real-CLI check | Superseded by A1. |
| S0.6 Swift portability | Dropped (WinchCore is deleted). Replaced by X1 (cross-compile and Linux CI) and X2 (Windows hardware). |
| S1, S2 (Swift engine) | Kept as history. The Swift engine is the port source. |
| S7.3 updater | Re-verified with the new key in R2 (AC7). |
| S8.1, S8.2 | Superseded by A4 and A5. |
| S8.3 Node deletion | Superseded by P0.3. `scripts/fixture-home.mjs` stays: `scripts/dev-fixture.sh:53` and CI shots use it, and it imports only Node built-ins. |

When this plan is stored, replace those lines in the old plan with a pointer here, so there is one checklist (D0).

Affected sibling plans: [Agents](2026-11-05-spacevibe-agents.md) A1 to A6 and [Tokens](2026-11-03-spacevibe-tokens.md) T1 to T4 add engine modules to `Sources/WinchCore`. Under SV1 and SV4 they move to the Go core. D-5 decides when.

## Conflicts between the ledger and the repo (surfaced, not resolved)

- **C1. "Byte for byte" (SV5) is not what the oracle checked on 2026-11-07.**
  - Goldens are Node `JSON.stringify(v, null, 2)` output (`scripts/make-golden.mjs:49`). Swift compares parsed JSON: `FixtureHome.firstDifference` ignores key order and compares numbers as `NSNumber` (`Tests/WinchCoreTests/Support/FixtureHome.swift:113-136`).
  - Swift compares projections, not raw output: `RulesGoldenView` (`RulesGoldenTests.swift:73-226`) and the sorted views in `ActivityGoldenTests.swift:16-32`.
  - Rules writes are compared as parsed settings on purpose (`RulesGoldenTests.swift:7-8`).
  - Swift also departs from Node deliberately: Codex IDs bound to process start time are projected back to `pid:<pid>` (`ActivityGoldenTests.swift:18-23`), and `Journal` fails closed (`Journal.swift:88-89`).
  - A Go core that matched the Node goldens literally would undo those security fixes. Proposed definition (Q1): Go implements current Swift behavior. Each golden test builds the same named projection the Swift test builds. Both sides are serialized with one canonical writer (sorted keys, ES6 number text, 2-space indent, `$HOME` substituted in keys and values) and must be equal as bytes. The golden files themselves stay frozen (SHA256SUMS check, P0.4).
- **C2.** SV5 says a wrong golden is "fixed together with its Swift test". Swift tests are deleted at S.8; after that it should read "with its Go test" (Q8).
- **C3.** SV9 ("no reference to the former name remains") cannot hold for the frozen fixtures.
  - Hook and project ids in `inventory.json` and `mutate.json` are hashes of absolute paths under `/private/tmp/spacevibe-fixture-home` (B6, `FixtureHome.swift:12`). Renaming the root changes those hashes, and nothing can regenerate them once Node is gone.
  - Also affected: `/nonexistent-spacevibe-marker/` (`golden/activity.json:740`, `activity-home/.claude/projects/-work-app-a/aaaaaa81-….jsonl:16`) and `.spacevibe/activity-proc.json` (`manifest.json:219`).
  - The ledger already wants fixtures reported separately. Recommendation: keep them as named skipped sites (Q2). Alternative: re-root once, with Go, after Go has passed at the old root. The alternative was taken on 2026-11-22 on the owner's word (SV ledger).
- **C4.** SV8 puts S0.5 first in the review order, but SV7 requires S0.5 to run on the Go core. The split used here: P1 is an early read-only review of WinchCore in SV8 order; A1 to A5 are the runtime checks, run once on Go, in the same order.
- **C5.** The 2026-11-02 spec still describes a Swift engine, a separate CLI executable and a product subdomain (Platform and Identity). The W20 table is owed before code (P0.1).
- **C6.** AGENTS.md B8 says "never regenerate" the Sparkle key. SV13 replaces the key on purpose (new bundle id, and SV11 drops updates for v0.1.0). B8 is rewritten in R2, not silently broken.
- **C7.** The ledger lists "Spike" under Open, but the brief treats it as verified. Its evidence (commands and output) is not in the repo, so this plan marks it "reported verified" (see Handoff).

## Approach

### Shape

One Go binary, `winch`, is the engine. The SwiftUI app spawns it as a child with argv `["rpc"]` and talks JSON-RPC 2.0 over stdio (SV3). Other entry points:

- `winch <command> --json` for debugging; reads only (PR.3);
- `winch --version`;
- `winch statusline …`, only if D-3 says so.

The app links no engine code at the end (SV4). The core is bundled at `Contents/Helpers/winch`, not `Contents/MacOS`, because after the rename `Winch` (the app) and `winch` (the core) would collide on the default case-insensitive APFS.

### Directory and module (proposed; owner confirms in D-7)

`~/.claude/templates/project-structure.md` has no Go/Swift layout, so the repo convention applies: one top-level directory per toolchain with its own manifest (`site/` on 2026-11-07). Recommended: `core/`, created only after P0.3 deletes the Node `core/`, so the two never coexist. This keeps the ledger's word "core" for one thing (UX2). Cost: `git log -- core/` mixes Node history with Go. Alternative: `engine/`. The module path is `winch.spacevibe.dev/core`, which does not depend on the GitHub repo name (D-1 is open).

```
core/                         (new) go.mod, go.sum
  cmd/winch/              argv dispatch; contract tests run the built binary
  internal/identity/          Name "winch", EnvPrefix "SPACEVIBE_", DataDir ".spacevibe", Version (ldflags): the one constant each (SV12)
  internal/config/            the only env reader, fail-closed (workspace E5)
  internal/coreerr/           status + safe message (WinchError)
  internal/textjs/            ActivityText, OrderedMap
  internal/ojson/             JSONValue + JSONParser + OrderedJSON (one Swift cycle, so one package)
  internal/toml/              TOMLReader
  internal/logs/              ZstdStream, LogFiles, TailReader, LineSplitter
  internal/roots/             Roots, resolvedPath, real-home guard, refuseRealHomeUnderTest
  internal/fsx/               AtomicWrite, write lock (in-process + flock), modificationTime, managedDirectory
  internal/pricing/           table + pricing.json (go:embed)
  internal/proc/              ProcessAdapter, ps/lsof parsers, darwin adapter, fixture adapter
  internal/inventory/         Inventory* files + Frontmatter
  internal/usage/             UsageScan*
  internal/activity/          SessionTitles, ActivityFold, ActivityGroups, Activity + ActivityStop (one cycle)
  internal/mutate/            FileEdit, Journal, JournalTrash, Mutate, MutateHooks, MutateItems, MutateHookEdit, MutateText (one cycle)
  internal/rules/             Rules* (RulesParse and RulesTypes are one cycle)
  internal/limits/            Limits + LimitsClaudeCache + LimitsClaudeStatusline + LimitsCodexLogs (one cycle)
  internal/statusline/        install, undo, capture (D-3)
  internal/rpc/               framing, dispatcher, notifications, cancel
  internal/goldentest/        fixture materializer, canonical writer, diff, leak guard (test helpers)
  testdata/fixtures/          moved from Tests/WinchCoreTests/Fixtures, frozen, SHA256SUMS
  testdata/rpc/               recorded request/response transcripts (the shared contract)
```

Go forbids import cycles, so each of the seven Swift cycles the graph survey found becomes one package. Two Swift dependencies are cut by moving a helper:

- `InventoryFileIO` depends on `TailReader.modificationTime` (`InventoryFileIO.swift:82`). That helper moves to `fsx`.
- The Limits read path needs only `StatuslineSetup.managedDirectory`. It moves to `fsx`, so `limits` does not import `mutate`.

### Go version and dependencies

- Go: the version `go version` reports in P0.5, pinned by the `go` and `toolchain` lines in go.mod. This plan does not know the number.
- `github.com/klauspost/compress/zstd`: reported verified by the spike on the three `.zst` fixtures.
- `pelletier/go-toml/v2`: not added by default. `TOMLReader` is forgiving: it never throws, skips and counts bad lines, keeps raw tokens and lets the last duplicate win (`TOMLReader.swift:77-80`). go-toml is a strict parser, and its errors quote file text (an S-R3 problem). G1.3 runs the deciding check.
- Everything else comes from the standard library. `crypto/sha1` and `crypto/sha256` replace the hand-written `Sha1` and `ContentHash`, which existed only because CryptoKit is Apple-only (`InventoryHash.swift:18`).
- `CGO_ENABLED=0` everywhere (spike).

### Port order (derived from the dependency graph; confirmed by the owner as D-2)

Order inside each layer is free. Each domain package closes its golden only when the whole golden group is ported:

| Golden | Needs |
| --- | --- |
| `inventory.json` | inventory, usage, attach |
| `rules.json` | rules, mutate, toml, ojson |
| `mutate.json` | the whole `mutate` package |

1. **Layer 0 to 1 leaves (G1):** textjs, ojson, toml, logs, hashes, roots, fsx, pricing, proc, plus the golden harness.
2. **G2.1** inventory + usage (`inventory.json`, `usage.json`), in parallel with **G2.2** activity (`activity.json`, `activity-proc.json`).
3. **G2.3** mutate (`mutate.json`) → **G2.4** rules (`rules.json`).
4. **G2.5** limits (no golden on 2026-11-07: G0.1 creates one first) → **G2.6** statusline (D-3).

Modules with no golden on 2026-11-07:

| Module | First test to create |
| --- | --- |
| Limits (4 files) | Swift-recorded `limits.json`, G0.1 |
| StatuslineSetup and capture | `scripts/test-statusline.sh` becomes the end-to-end oracle |
| ActivityStop, SystemProcessAdapter | Ported unit tests and parser vectors |
| JSONParser | Ported `OrderedJSONTests` vectors |

### Parity method (C1, Q1)

`goldentest` materializes `testdata/fixtures/home` at `/private/tmp/spacevibe-fixture-home`. It uses the same staging + rename + stamp-digest protocol as `FixtureHome.swift:41-65`, so a Go test run and a Swift test run can share the tree safely.

Each golden test builds the named projection and compares canonical bytes. On failure it prints a unified diff; on success it logs the canonical sha256. The named projections:

| Projection | What it does |
| --- | --- |
| `home-token` | Root path → `$HOME`, in keys and values |
| `inventory-sorted` | `items` and `hooks` by id |
| `usage-cold-warm` | Encoded cold scan; warm scan must equal cold |
| `activity-oracle` | Sessions by `cli\|id`, failures by `cli\|kind\|key`, files by path, Codex `pid:<pid>:<start>` → `pid:<pid>`, stats `{logs, truncated}` |
| `rules-view` | `ruleObject`, `gridObject`, preview outcome, `{ok}\|{error:{status,message}}`, parsed `.json` files after each write excluding the data folder, Codex flag view |
| `mutate-tree` | Path → sha1 of text with the root replaced, trash listing, ≥37 scenarios |

Every golden test also asserts its case count, so an unloaded golden cannot pass with zero cases (as `MutateTests.swift:16-21` did on 2026-11-07).

### Protocol (SV3, SV12; full text in PR.1)

The protocol as built is documented in one place, [core-protocol.md](../internals/core-protocol.md): framing, handshake, errors, notifications, the Activity subscription, output discipline, lifecycle and the one-shot mode. The summary that stood here duplicated it and was removed on 2026-11-20 (in git history, last at `5dc4846`).

### Swift migration (SV4, W17)

1. **S.1, the seam.** `CoreService` (a protocol) plus Codable DTOs in a new folder, `Sources/Winch/Core/`.
   - Screens move from WinchCore types to DTOs, backed at first by `InProcessCore`, an adapter over WinchCore. No behavior change.
   - After S.1 the only UI file that imports WinchCore is `InProcessCore.swift`.
2. **S.2, the client.** `CoreClient` implements `CoreService` over RPC.
   - A per-screen switch, `SPACEVIBE_CORE_SCREENS`, is honored only in DEBUG builds and under `SPACEVIBE_TEST=1`, so release builds keep the old path until a screen cuts over.
3. **Cut-over order:**
   1. Activity: reads, plus Stop.
   2. Limits.
   3. Loadout reads.
   4. Loadout writes, with Undo moving to the core.
   5. Rules.
   - Reads come first, so no write is mixed between engines until the cross-process lock (X-lock) exists.
   - Each cut-over flips the default for that screen and deletes that screen's in-process path in the same commit.
   - The app is releasable at every step. A release still waits for A1 to A5 (SV7).
4. **No visual change.** Per-screen evidence is contract tests plus pixel-identical fixture shots of the old and new path, instead of a per-region eye gate. The one eye task is F1 (Q5).
5. **S.8.** Deletes WinchCore, CZstd, WinchCoreTests, `InProcessCore` and, per D-3, WinchStatusline. Only after every Go golden and the coverage ledger pass, and no UI path imports WinchCore.

### Rename (SV9, SV11 to SV13, W21)

Baseline at 39ff3f5: 1,520 matching lines in 275 tracked files (case-insensitive `winch`). Recount at execution.

| Step | When | What |
| --- | --- | --- |
| R1 | Early, one commit | Env names and data folder across Swift, scripts, CI and tests. No aliases: if the old test flag lived on beside `SPACEVIBE_TEST`, one engine's real-home guard would be off without anyone noticing (AC3). |
| R2 | After R1 | Bundle id, names, Sparkle key, AGENTS.md B3, B8, B9 |
| R3 | After S.8 | Swift type, target and file names. WinchCore is not renamed; it is deleted. |
| R4 | After R3 | Scripts and CI |
| R5 | After R2 | Site and living docs |
| R6 | Last | The "changed N of M" report |

Each name is one constant per language. Go `internal/identity` is the source. Swift learns the core's name, version, env prefix and data folder from `initialize` and hard-codes only the helper's path inside the bundle. A Swift test asserts its env-prefix constant equals the core's.

### Swift-to-Go traps seen in the code

Moved on 2026-11-20 to [overview.md](../internals/overview.md#swift-to-go-traps), which is kept current. The list that stood here carried line references into the Swift engine, deleted in S.8 (`359eab0`); it is in git history, last at `5dc4846`.

### Alternatives rejected

| Rejected | Reason |
| --- | --- |
| Literal Node byte order for goldens | Fragile, and key order is not part of the contract (Swift ignores it). Kept as the fallback for Q1. |
| LSP `Content-Length` framing | More parsing on both sides for no gain over NDJSON. |
| Generating Swift DTOs from a JSON Schema | Adds tooling. Shared transcripts in `core/testdata/rpc` plus the PR.1 doc keep the contract in one place. |
| Keeping pure helpers like `attachUsage` and `filterCounts` in Swift (`LoadoutRows.swift:44,161,168`) | Two copies of engine logic. They move behind RPC. |

## Owner decisions and gates

Six of the ledger's "Open" items map to D-1 and D-3 to D-7 (the spike item is C7). D-2 is the port order. Hub `/vote`, marketing and the workspace map belong to a workspace session.

| ID | Decision (ledger Open item) | Recommendation (not assumed) | Blocks |
| --- | --- | --- | --- |
| D-1 | Repo name | none; `mxrsv/winch` vs `winch-app`. Answered 2026-11-21: `mxrsv/winch` (ledger) | R4 (`release.sh:30`), R5 (`site/components/landing/content.ts:9`), GH1, REL1 |
| D-2 | Go port module order | the order above; answered by approving this plan | G2 |
| D-3 | `WinchStatusline` as a core subcommand | `winch statusline install\|undo\|capture`. A reinstall unwraps an old `…/.spacevibe/bin/reins-statusline --capture …` command, not double-wrapping it (`StatuslineSetup.swift:44` checks only its own prefix). | G2.6, S.8 |
| D-4 | May the core run `claude --version` and `codex --version` | no task here needs it; S-R4 lists only `ps`, `lsof`, signals and the D-3 capture | S-R4 wording in R5 |
| D-5 | Does new UI work pause until the review and first CLI exist | engine tasks of the Agents and Tokens plans move to Go after G1; UI-only work continues; R3 waits for a quiet `Sources/` | S.1, R3, sibling plans |
| D-6 | Windows tests on real hardware | yes | X2 |
| D-7 | Name of the Go directory and module path | `core/`, `winch.spacevibe.dev/core` | P0.3 (where `pricing.json` goes), P0.5 |

Outward-facing gates. Each needs the owner's explicit approval when it runs; none is scripted:

| Gate | Step |
| --- | --- |
| GH1 | Rename the GitHub repo. Done 2026-11-21 |
| REL1 | Notarized release and publish (tag, push, `gh release create`) |
| GH2 | Mark the v0.1.0 release description deprecated (SV14) |
| WEB1 | Vercel project and preview deploy for `site/` |
| WEB2 | Repoint `winch.spacevibe.dev` |
| WEB3 | DNS check for the retired product subdomain |

## Tasks

Commit rules for every task: run `git status --porcelain` before the first edit (W11). One conventional commit per task (`type(scope): …`, W5) with `git commit -- <paths>`. A `git mv` lists both the old and the new paths. Never `git add -A`.

Standard checks:

```
GO   = cd core && go vet ./... && SPACEVIBE_TEST=1 go test -count=1 ./...
       → every package `ok`, no `FAIL`
SW   = scripts/test.sh
       → `Test run with N tests in M suites passed`, N > 0; N recorded before and after; any change in N explained
XC   = cd core && for t in darwin/arm64 darwin/amd64 linux/amd64 linux/arm64 windows/amd64 windows/arm64; do
         CGO_ENABLED=0 GOOS=${t%/*} GOARCH=${t#*/} go build -o /dev/null ./cmd/winch || echo "FAIL $t"; done
       → no FAIL line
DOCS = bash ~/.claude/scripts/docs-compliance.sh && bash ~/.claude/scripts/docs-anchors.sh
       → exit 0, no violation reported
```

### Phase P0: preconditions (sequential, one session)

- [x] **P0.1 Spec rewrite and W20 traceability (gate before P0.3)**
  - Files: `docs/specs/2026-11-02-spacevibe.md` (Platform, Identity, a new traceability section)
  - Depends on: none
  - Build: rewrite Platform as Go core + SwiftUI shell + stdio protocol, and Identity as Winch / `winch.spacevibe.dev`. Add a table with one row per decision: SV1 to SV17, the quoted decision, a requirement ID, an acceptance check (this plan's tasks implement the checks). Show the table to the owner before code (W20). The ledger stays the source of decisions.
  - Verify: `grep -cE '^\| SV(1[0-7]\|[1-9]) ' docs/specs/2026-11-02-spacevibe.md` → 17; the date the owner saw the table is recorded; DOCS. (SV1 to SV17)
- [x] **P0.2 Owner decisions at plan approval**
  - Build: record the answers to D-2 and D-7 (needed now) and any of D-1 and D-3 to D-6 the owner gives, in the ledger (the decision source), not in the plan.
  - Verify: the ledger "Open" list shows which items closed and the owner's words.
- [x] **P0.3 Delete the Node oracle (S8.3, SV5)**
  - Files:
    - `git mv core/pricing.json core/internal/pricing/pricing.json` (or `engine/…` per D-7).
    - Update the path at `Tests/WinchCoreTests/ActivityPricingTests.swift:9`.
    - Delete `core/*.mjs` (15 files), `scripts/make-golden.mjs`, `scripts/golden/*.mjs` (4), `test.mjs`, `package.json`.
    - In `AGENTS.md`: delete the "Node core" section, the `make-golden` and `npm test` rows and the last sentence of S-R2's paragraph about Node; point the Known-traps link (`core/log-files.mjs`) at `Sources/WinchCore/LogFiles.swift`, and R6 at `Sources/WinchCore/ActivityStop.swift`.
    - Reword the Swift test comments that cite `make-golden` (`Support/Fixtures.swift:4`, `Support/FixtureHome.swift:3,11,100`, `RulesGoldenTests.swift:5,73`, `ActivityGoldenTests.swift:5`, `MutateTests.swift:41`, `RulesTests.swift:7`) to "frozen goldens (SV5), last generated at <sha>".
  - Depends on: P0.1, D-7
  - Build: first record `git log -1 --format=%H -- core/activity.mjs` in Handoff; that commit is the Node behavior reference. Keep `scripts/fixture-home.mjs`. SV5 approves the deletion; git history is the backup (W9).
  - Verify:
    - `git ls-files core scripts/golden scripts/make-golden.mjs test.mjs package.json` → only the moved `pricing.json`.
    - SW, with N unchanged.
    - `git grep -nE 'make-golden|core/[a-z-]+\.mjs' -- AGENTS.md Sources Tests scripts .github` → empty.
    - `node scripts/fixture-home.mjs "$(mktemp -d)"` → exit 0.
    - DOCS.
- [x] **P0.4 Move the frozen fixtures (SV5, B6)**
  - Files: `git mv Tests/WinchCoreTests/Fixtures core/testdata/fixtures`. Edit `Tests/WinchCoreTests/Support/Fixtures.swift:6-8` (new path from `#filePath`) and `Package.swift:44` (drop `exclude: ["Fixtures"]`). New: `core/testdata/fixtures/SHA256SUMS` over `golden/*.json`, `manifest.json`, `zst/*`. `scripts/test.sh` gains `(cd core/testdata/fixtures && shasum -a 256 -c --quiet SHA256SUMS)` before the tests.
  - Depends on: P0.3
  - Build: bytes do not change. The 2026-11-03 review found fixtures hidden by a global gitignore, so check every moved path stays tracked.
  - Verify:
    - `git diff --cached -M --name-status` → only `R100` renames plus the three edited files and `SHA256SUMS`.
    - `git ls-files core/testdata/fixtures | wc -l` equals `git ls-files Tests/WinchCoreTests/Fixtures | wc -l` taken before the move (record both; about 304 on disk).
    - `git status --porcelain --ignored core/testdata` → no `!!` lines.
    - SW, with N unchanged.
- [x] **R1 Env and data-folder rename, one commit (SV12, AC3)**
  - Files:
    - Swift sources: `Sources/WinchCore/Roots.swift:23,41,52-57`, `FileEdit.swift:187,191`, `FileEditAtomicWrite.swift:16` (temp prefix `.spacevibe-<pid>-<rand>.tmp`), `StatuslineSetup.swift:5`, `Sources/WinchStatusline/main.swift:64`, `Sources/Winch/App/AppEnvironment.swift:46-47`, `App/UpdateController.swift:108`, `App/LaunchMode.swift:13,16`, `Gallery/ShotRenderer.swift:26,45`, `Limits/LimitsShots.swift`, `Rules/RulesShots.swift`.
    - Tests: `Tests/WinchCoreTests/Support/TempHome.swift:20,28`, the env key in `Support/FixtureHome.swift:35`, and every `SPACEVIBE_*` in the test files.
    - Scripts and CI: `scripts/{test,dev,dev-fixture,build-app,release,test-update,rules-shots,test-statusline}.sh`, `scripts/fixture-home.mjs:86,89,224,242,345`, `.github/workflows/swift.yml`.
    - New: one Swift constant for prefix and folder in `Sources/WinchCore/WinchCore.swift`. It is deleted with WinchCore; after S.8 the app reads both from `initialize`.
  - Depends on: P0.3. Must land before G1.6.
  - Build: every `SPACEVIBE_*` becomes `SPACEVIBE_*`, and `.spacevibe` becomes `.spacevibe`, with no aliases. Unchanged: the fixture-tree internals (the canonical root, the `.spacevibe` folder `FixtureHome.swift:89` creates, the fixture's `.spacevibe/activity-proc.json`; see C3) and the bundle id (R2). SV15: no migration code.
  - Verify:
    - `git grep -nE 'SPACEVIBE_[A-Z_]+' -- Sources Tests scripts .github site` → empty.
    - `git grep -n '\.spacevibe' -- Sources scripts Tests` → only the `FixtureHome.swift` fixture line(s), named.
    - SW, with N unchanged, including `RootsTests` "real home throws".
    - `scripts/test-statusline.sh` → exit 0.
- [x] **P0.5 Go module scaffold and bundling (SV1, SV6, SV12)**
  - Files:
    - New: `core/go.mod`, `core/cmd/winch/main.go`, `core/internal/identity/identity.go`, `core/internal/config/config.go`.
    - Edits: `.gitignore` (Go build output), `scripts/test.sh` (runs GO, builds the core to `.build/winch-core/winch`, exports `SPACEVIBE_CORE_BINARY` for Swift tests), `scripts/build-app.sh` (see Build), `scripts/dev.sh` and `scripts/dev-fixture.sh` (same helper), `.github/workflows/swift.yml` (`actions/setup-go` with `go-version-file: core/go.mod`).
  - Depends on: D-7, P0.4
  - Build:
    - Record `go version`. `winch --version` prints `winch <version>`. No arguments → usage on stderr, exit 2.
    - `build-app.sh` builds with `CGO_ENABLED=0 GOARCH=$(go env GOHOSTARCH) go build -trimpath -ldflags "-X winch.spacevibe.dev/core/internal/identity.Version=<CFBundleShortVersionString>"` into `Contents/Helpers/winch`.
    - It signs the helper inside out with the same `SIGN_ARGS` (hardened runtime) before the app, and prints `vtool -show-build-version` for the helper too.
  - Verify:
    - GO.
    - XC.
    - `scripts/build-app.sh` → `minos 15.0` for the app; `codesign --verify --deep --strict` passes; `codesign -dv build/Winch.app/Contents/Helpers/winch 2>&1 | grep -E 'flags=.*runtime'` matches.
    - `build/Winch.app/Contents/Helpers/winch --version` → the plist version.
    - SW shows the Go `ok` lines and the Swift summary.

### Phase P1: SV8 core review (read-only; parallel with G1)

- [x] **P1 Severity-ranked review of WinchCore**
  - Files: read only: `Sources/WinchCore/**`, `core/testdata/fixtures/golden/*`, the spec's ACs and Known defects, and the "Debt accepted" line of the 2026-11-02 plan.
  - Depends on: P0.4
  - Build: run fresh-context reviewers (`code-reviewer`, `security-reviewer`, `silent-failure-hunter`) in SV8 order:
    1. What S0.5 exercises: the skill, agent, hook and permission formats written by `MutateItems`, `MutateText`, `MutateHooks` and `RulesSettingsFile`, checked against the CLIs' docs (UP6).
    2. Write safety and Stop: `FileEdit`, `AtomicWrite`, `Journal` (undo, rollback, fail-closed), `Trash`, `WriteLock`, `ActivityStop`, `ProcessAdapter`.
    3. TCC: denied must read as "not readable" (`InventoryFileIO.presence`, `RulesStore`).
    4. S8.1 offline and the S8.2 AC1 path.
    5. Feature gaps against the spec.
    - Findings are CRITICAL / HIGH / MEDIUM / LOW, with file:line, each labelled confirmed or "Hypothesis — unverified" (W13). The report goes to chat (D4).
    - Each finding maps to a "fix during port" task in G2 (with a new test), an SV5 golden fix, or a spec question. The caller adds these as tasks `G-fix.n` here.
  - Verify: every finding has a target task ID or an explicit "won't fix" from the owner. (SV8)

#### P1 findings (2026-11-07; reports in chat by `code-reviewer`, `security-reviewer`, `silent-failure-hunter`, all sonnet, all WARNING, 0 CRITICAL)

Sources: CR = code-reviewer, SE = security-reviewer, SF = silent-failure-hunter. Every finding below was labelled confirmed (code path) unless marked H (Hypothesis — unverified). Parity ports first (G2.x), then these tasks, each with a new test; a fix that changes a golden is a golden fix (SV5) and is listed under "Owner" instead.

| ID | Sev | Finding | Target |
| --- | --- | --- | --- |
| G-fix.1 | HIGH | TCC-denied or deleted project aborts or empties the rules listing (`RulesStore.swift:38,72,77`; `RulesSnapshot.swift:61`) (CR H1/H2, SF 6) | G2.4 |
| G-fix.2 | MED | Real-home guard bypass via `/System/Volumes/Data/...`; guard only at 2 call sites; put it inside every fsx write/move/remove primitive; inode compare (SE M1) | fsx, roots |
| G-fix.3 | MED | Undo trusts `journal.json` paths: containment under CLI/data roots, backups under `<data>/trash` (SE M2) | G2.3 |
| G-fix.4 | MED | Journal read-modify-write must run under the cross-process flock, with a two-process test (SE M3, SF 5) | G2.3 |
| G-fix.5 | MED | `copyItem` follows symlinks, no size cap, 0644 files: open-regular helper, 1 MiB cap, 0600 (SE M4) | G2.3 |
| G-fix.6 | MED | `FileEdit.resolveTarget` treats any stat failure as "absent" (CR M3, H) | fsx |
| G-fix.7 | MED | `createAll` rollback can trash a path it did not create; duplicate `clis` triggers it (CR M5) | G2.3 |
| G-fix.8 | MED | `history` swallows a corrupt journal (CR M6, SF low) | G2.3 |
| G-fix.9 | HIGH | Undo and rollback put-backs fail silently (`try?`), leaving a half-undone entry; rollback failure drops the original error (SF 4, 19) | G2.3 |
| G-fix.10 | MED | Stop: re-check start time and process name right before kill; `ps`/`lsof` failure must read "unknown", not empty; distinct "cannot verify" error (SE L1, SF 13, 14) | proc, G2.2 |
| G-fix.11 | LOW | Reads outside the inventory reader lack FIFO/size guard (activity status, stop status, session titles `.git`, limits cache, FileEdit re-read) (SE L2, H for `.git`) | G2.2, G2.5, fsx |
| G-fix.12 | LOW | zstd window must be 1<<27 as libzstd's default, not 512 MiB (SE L5) | logs |
| G-fix.13 | MED | Unreadable `SKILL.md`/agent, plugin file failures and invalid `settings.json` vanish silently: add `problems` lines (SF 9, 10) | G2.1 |
| G-fix.14 | MED | Hooks of types http/mcp_tool/prompt/agent invisible: add a "N hooks not shown" problem line (SF 11) | G2.1 |
| G-fix.15 | MED | Merged statusline windows carry the newest timestamp: keep per-window `observedAt`; `fileExists` -> presence in Limits (SF 17, CR low) | G2.5 |
| G-fix.16 | HIGH | Codex `addHook` reports success for a hook Codex skips until trusted: refuse Codex like `copyToOther` (SF 3) | G2.3 |
| G-fix.17 | MED | Agent copy can write empty instructions; DEL in a Codex TOML string (CR low H) (SF 18) | G2.3 |
| G-fix.18 | HIGH | Unreadable Codex `config.toml`/`.rules` reads as safe defaults; TOML `skippedLines` never surfaced (SF 7, 8) | G2.4 |
| G-fix.19 | MED | Statusline capture failures invisible: bounded `last-error`; re-install wraps twice if data root moved; argv0 resolution; stdin error (SF 15, SE L6) | G2.6 |
| G-fix.20 | LOW | Directory fsync after rename; `managedDirectory` owner/mode check (SE L3, L7) | fsx |
| G-fix.21 | LOW | `TOMLDocument.tablePaths` quadratic (SE L4, H): use a map in the Go port | toml |
| G-fix.22 | MED | S-R3: the Go parse and RPC error paths get one leak test with a secret-bearing file (SE L8); pricing note quotes a model name from logs (G1.8 report) | G2.2, PR.2 wiring |

**G-fix status (2026-11-08, from `git log --grep`).** Done, with the commit that carries them:

- `5c4efe4`: G-fix.1, G-fix.18.
- `01b8712`: G-fix.2, G-fix.6, G-fix.12, G-fix.20, G-fix.21.
- `033b92c`: G-fix.3, G-fix.4, G-fix.5, G-fix.7, G-fix.8, G-fix.9, G-fix.16, G-fix.17.
- `41e4aa0`: G-fix.10.
- `04ca6c9`: G-fix.19.
- `a8bce31`: G-fix.13, G-fix.14.
- `fdd50a3`: the `fsx.ReadRegular` / `PathPresence` helper for G-fix.11 and the presence part of G-fix.15. Whether every G-fix.11 read site (activity status, stop status, session titles `.git`, FileEdit re-read) goes through it, and whether the per-window `observedAt` part of G-fix.15 is done, was not re-checked for this record.

Remains: G-fix.22. The pricing note still quotes a model name from the logs; fixing it changes the activity golden, so it is an owner item (SV5 golden fix). The S-R3 leak test for the Go parse and RPC error paths was not confirmed in this pass.

**Owner (reported once, not fixed by agents; each needs a spec or SV5 call):**

- Codex skills path: docs list `~/.agents/skills`, Winch writes `$CODEX_HOME/skills` (SF 1, H until A1; BLOCK if A1 shows it is ignored).
- Secrets cell writes `Read(./.env)` which anchors at cwd only, and `Write(path)` rules never match (SF 2): golden fix for `rules.json`.
- Usage "0 runs" hides unreadable logs and oversized lines (SF 12): shape change to `UsageResult`.
- Undo of a rule edit refuses when the file changed since (CR M2); undo of `created` moves whatever sits there (CR M4, SF low); trash is never pruned and the journal holds hook commands (SE M5); statusline value over 100 (SF 16, H); "Push and deploy" rules are not a boundary (SF 21); hook scan drops cancelled hooks (SF 20, H); duplicate hook add is frozen by golden `add-hook-duplicate-command` (CR M1, golden fix).
- Known-defect wording "project `.claude/` is not read" is stale for Loadout (CR spec question).

### Phase PR: protocol (parallel with G1)

- [x] **PR.1 Protocol and architecture docs**
  - Files (new): `docs/internals/core-protocol.md`, `docs/internals/overview.md` (D5 entry point: shell/core split, data flow, the trap list above)
  - Depends on: P0.5
  - Build: document framing, lifecycle (argv `["rpc"]`, `initialize`, mismatch refusal, EOF), the method table (name, params, result, errors, side effects, journal entry), notifications, error codes, the canonical golden writer rules, and the security boundaries (stdout carries the protocol only, no listener, no content in errors).
  - Verify: DOCS. The PR.2 test `TestDocMethodTable` checks that the doc's method names equal the registered methods. (SV3, SV12)
- [x] **PR.2 `internal/rpc` and `winch rpc` (SV3, S-R5)** Done: `97bee73`.
  - Files (new): `core/internal/rpc/*.go`, `core/cmd/winch/contract_test.go`, `core/testdata/rpc/*.jsonl`
  - Depends on: P0.5, G1.6 (config)
  - Build: NDJSON with the caps, handshake, errors, `$/cancelRequest`, single writer, stdout guard, EOF drain, recovering panics into `-32603` with a fixed message. A `contracttest` build tag adds a debug method (stray print, slow call); it is never in the shipped binary.
  - Verify:
    - `go test -count=1 -run TestContract -v ./cmd/winch` → `--- PASS` for each named case: `handshake_ok`, `version_mismatch_refused`, `request_before_initialize`, `unknown_method`, `parse_error_continues`, `oversized_line`, `batch_refused`, `cancel_request`, `concurrent_requests`, `stray_print_on_stderr`, `eof_exits_zero` (exit 0 within 6 s, no `*.spacevibe-*.tmp` left), `no_listener` (darwin: `lsof -nP -a -p <pid> -i` prints nothing).
    - `go list -deps ./cmd/winch | grep -xE 'net\|net/http\|crypto/tls'` → empty.
- [x] **PR.3 One-shot `--json` (SV3)** Done: `15a030a`.
  - Files: `core/cmd/winch/` (new subcommands)
  - Depends on: PR.2 and each read method as it lands
  - Build: `winch inventory|usage|activity|limits|rules --json` print the same result object as the RPC method. Exit codes: 0 success, 1 core error (message on stderr), 2 usage. No write commands.
  - Verify: contract case `one_shot_equals_rpc` (byte-equal result on the fixture home); `winch activity --json | python3 -m json.tool >/dev/null` → exit 0 under the fixture env.

### Phase G1: leaf ports (each package is its own directory, so these can run in parallel)

Each task ports the named Swift unit tests as Go table tests with the same vectors and records Swift vs Go case counts in the coverage ledger below.

- [x] **G1.1 `textjs`** ← `ActivityText.swift` (incl. `OrderedMap` :254). Tests: the `ActivityText` vectors from `ActivityTests` and `ActivitySafetyTests`, plus new vectors with astral characters, U+0085 and U+FEFF. Verify: GO. (SV5)
- [x] **G1.2 `ojson`** ← `JSONValue.swift`, `JSONParser.swift`, `OrderedJSON.swift`. Tests: `OrderedJSONTests` (the 11-style byte round trip; edits splice only the edited region), depth 256, invalid UTF-8, and errors carrying no content (S-R3). Verify: GO.
- [x] **G1.3 `toml`** ← `TOMLReader.swift`, ported by hand. Deciding check for the dependency: parse each `core/testdata/fixtures/rules-home/codex-*/.codex/config.toml` with go-toml/v2 in a scratch program. If any errors, go-toml stays out of go.mod. Tests: `TOMLReaderTests`, plus the recursion bound from `ReadHardeningTests`. Verify: GO; the scratch result recorded here.
- [x] **G1.4 `logs`** ← `ZstdStream.swift` (klauspost decoder: concurrency 1, memory and window capped at 512 MiB), `LogFiles.swift`, `TailReader.swift`.
  - Tests: `ZstdStreamTests` (small, twice, `large` against `zst/large.meta.json` sha256 and line count, `cli-made`, truncated), `LogFilesTests`, `TailReaderTests`, the FIFO case of `ReadHardeningTests`.
  - Add the klauspost/compress licence notice to `Sources/Winch/App/Credits.swift` (BSD; binary redistribution). Read the licence file in the module cache first.
  - Verify: GO.
- [x] **G1.5 Hashes** ← `InventoryHash.swift` (`Sha1`, `sha`, `hookHash`), `JournalSHA256.swift`, replaced by `crypto/sha1` and `crypto/sha256`. Tests: the `JournalTests.swift:9-19` vectors and the hook ids in `golden/inventory.json`. Verify: GO.
- [x] **G1.6 `roots`, `config`, `coreerr`** ← `Roots.swift`, `WinchError.swift`, `FileEdit.refuseRealHomeUnderTest`. Port the `resolvedPath` algorithm itself and read the real home from the password database (H1). Tests: `RootsTests`, the guard cases of `WriteGuardTests`. Verify: GO; plus a darwin `CGO_ENABLED=0` build of the guard test with `HOME` overridden still throws. (AC3)
- [x] **G1.7 `fsx`** ← `FileEditAtomicWrite.swift`, `WriteLock.swift`, `modificationTime`, `managedDirectory`. Locked entry and unlocked body pairs, plus `flock` on `<data>/write.lock`. Tests: the atomic-write cases of `FileEditTests`, `WriteConcurrencyTests` (goroutines), and a new two-process test that runs the test binary twice against one data folder (no lost journal entry). Verify: GO.
- [x] **G1.8 `pricing`** ← `Pricing.swift`, plus the embedded `pricing.json`. Keep the summation order (`Pricing.swift:60`). Tests: `ActivityPricingTests`, which checks the table equals the JSON. Verify: GO.
- [x] **G1.9 `proc`** ← `ProcessAdapter.swift`, plus the fixture adapter moved from `Sources/Winch/Activity/FixtureProcessAdapter.swift`.
  - The darwin adapter runs `/bin/ps` and `/usr/sbin/lsof` with `TZ=UTC LC_ALL=C` and the 3 s / 5 s timeouts, uses `syscall.Kill`, and maps ESRCH and EPERM.
  - The fixture adapter works only under `SPACEVIBE_TEST=1`, with the same gating as `AppEnvironment.swift:46-57`.
  - On other OSes the adapter reports "not measurable on this OS".
  - Tests: `ProcessGuardTests`, plus vectors for `psLine` and `lockPath`.
  - Verify: GO; XC. (S-R4)
- [x] **G1.10 `goldentest` harness**
  - Build:
    - The materializer (B6 path, stamp protocol).
    - The canonical writer.
    - The `home-token` normalizer (keys and values).
    - The unified diff.
    - The S-R2 leak guard: no real home path or user name anywhere under `core/testdata`, as `FixtureHomeTests` and `make-golden.mjs:66-72` did.
    - The SHA256SUMS freeze check.
  - Verify: `go test -count=1 -run 'TestFixture\|TestLeak\|TestFreeze' -v ./internal/goldentest` → PASS. In a scratch copy (F4), flip one golden byte and see `TestFreeze` fail, then discard the copy.

### Phase G0: goldens that must exist first

- [x] **G0.1 Swift-recorded Limits golden (AC10)**
  - Files: new `Tests/WinchCoreTests/LimitsGoldenTests.swift`; new `core/testdata/fixtures/golden/limits.json` and its line in SHA256SUMS
  - Depends on: P0.4
  - Build:
    - Every scenario of `LimitsTests` and the read side of `LimitsStatuslineTests`: Codex `token_count`, Claude cache, statusline snapshots incl. an account change and the highest-recent merge, a passed reset, a missing cache, an unknown shape, Gemini not measurable.
    - The output is `Limits.read` through the canonical writer, with record mode under `SPACEVIBE_RECORD_GOLDEN=1`.
    - The file is committed with the test that writes it (SV5).
  - Verify: SW passes in compare mode; a second record run leaves `git diff --stat` empty.

### Phase G2: domain ports (each registers its RPC methods and contract cases)

- [x] **G2.1 `inventory` + `usage` (`inventory.json`, `usage.json`)** Done: `5df8c3e`.
  - Depends on: G1.2 to G1.6, G1.10
  - Build:
    - Methods: `inventory.read`, `usage.scan` (with `usage/progress`, cancellable), and `loadout.rows` (attach + filterCounts, which move out of `LoadoutRows.swift`).
    - The usage cache format stays identical to Swift's (`UsageScanCache.swift:3-16`).
  - Tests: `TestGoldenInventory` (`inventory-sorted`), `TestGoldenUsage` (`usage-cold-warm`), `InventoryTests` and `UsageScanTests` units, nonregular-file refusal, cancellation before the first file leaves no cache.
  - Verify: `go test -count=1 -run TestGolden -v ./internal/inventory ./internal/usage` → PASS, with the canonical sha256 logged; GO; contract cases `inventory_read` and `usage_scan_progress`. (SV5)
- [x] **G2.2 `activity` (`activity.json`, `activity-proc.json`)** Done: `2a8107f`.
  - Depends on: G1.1, G1.4, G1.8, G1.9, G1.10
  - Build: methods `activity.read`, `activity.subscribe`, `activity.unsubscribe`, `activity.stop`. Engine state lives in the core (incremental fold; resync = full read).
  - Tests:
    - `TestGoldenActivityShared` and `TestGoldenActivityExtra` (`activity-oracle`), still asserting the covered cases (`ActivityGoldenTests.swift:51-55,73-79`).
    - The compressed-rollout case: a second read folds nothing again; a tail cut is counted.
    - `ActivityStopTests`, `ActivitySafetyTests` (start-bound IDs refuse stale ones), the 8 `ActivityFold` regex vectors.
  - Verify: as G2.1, for `./internal/activity`; contract cases `activity_subscribe_snapshot`, `activity_notification_on_change`, `activity_resync_after_restart`, `stop_refuses_unknown`. (AC4)
- [x] **G2.3 `mutate` (`mutate.json`)** Done: `033b92c`.
  - Depends on: G1.2, G1.5, G1.6, G1.7, G2.1
  - Build:
    - Methods: `loadout.copyToOther`, `loadout.removeItem`, `loadout.removeDeadHooks`, `journal.undo`, `journal.history`. `addSkill` and `addAgent` have no app caller and are not exposed.
    - The journal format and fail-closed behavior are identical to Swift's.
    - The trash move falls back to copy + fsync + remove on EXDEV, as `FileManager.moveItem` does (H13).
  - Tests: `TestGoldenMutate` (`mutate-tree`, ≥37 scenarios); `MutateTests` units; `JournalTests`; `MutationTransactionTests`; `FileEditTests`; `WriteGuardTests`; `WriteConcurrencyTests`; an injected-EXDEV test.
  - Verify: as G2.1; plus new `Tests/WinchTests/CoreJournalInteropTests.swift`, run by SW against the built core: a Swift-recorded entry is undone by Go and a Go-recorded one by Swift, with byte-identical results.
- [x] **G2.4 `rules` (`rules.json`)** Done: `5c4efe4`.
  - Depends on: G2.1 (`discoverProjects`), G2.3
  - Build: methods `rules.snapshot` (what `RulesSnapshot.swift:32-59` assembles), `rules.preview`, `rules.setCapability`, `rules.add`, `rules.remove`, `rules.changeVerdict`, `rules.check` (live validation for `RulesScopes.swift:70`). Regex per the trap list.
  - Tests: `TestGoldenRules` (`rules-view`): the shared and main reads, 5 Codex cases, more than 100 writes with more than 20 refusals and at least 1 no-op (`RulesGoldenTests.swift:42,56,69`). Plus the byte tests of `RulesTests`.
  - Verify: as G2.1. (AC1, AC2 preconditions)
- [x] **G2.5 `limits` (AC10)** Done: `fdd50a3`.
  - Depends on: G0.1, G1.4, G1.6, G1.7, G2.1 (`InventoryFileIO`)
  - Build: method `limits.read`; makes no network request and reads no credentials (spec, Limits).
  - Tests: `TestGoldenLimits` against `limits.json`; the read cases of `LimitsTests` and `LimitsStatuslineTests`.
  - Verify: as G2.1.
- [x] **G2.6 `statusline` (D-3)** Done: `04ca6c9`.
  - Depends on: D-3, G2.3, G2.5
  - Build, if D-3 picks the subcommand:
    - `winch statusline install | undo <id> | capture <data> <claudeRoot> <original>`.
    - Capture runs `/bin/sh -c <original>` through `os/exec` in Claude's process group (no `Setpgid`), copies stdin to it, honours the 1 MiB cap and propagates the exit status as `main.swift:71-76` does.
    - Install unwraps an old Winch wrapper.
    - The RPC method list has no path to capture; the contract case `rpc_cannot_capture` asserts it.
  - Tests: `LimitsStatuslineTests`; `scripts/test-statusline.sh`, pointed at `core/…/winch statusline`.
  - Verify: `scripts/test-statusline.sh` → exit 0; GO. (S-R4)

### Phase S: Swift shell (W17, SV4)

- [x] **X-lock Cross-process write lock in Swift (before S.6)** Done: `da331b3`.
  - Files: `Sources/WinchCore/WriteLock.swift` (flock `<data>/write.lock` at the outermost depth), new `Tests/WinchTests/CoreWriteLockInteropTests.swift`
  - Depends on: G1.7
  - Verify: SW. Concurrent Swift and Go writers hammering one journal → entry count equals the total written, no lost edit.
  - Status 2026-11-08: committed in `da331b3`. `WriteLock.run` now takes `roots`. `CoreWriteLockInteropTests` passes; with the `flock` disabled it loses 10 to 13 of 90 entries in each of 3 runs.
- [x] **S.1 `CoreService` seam and DTOs, no behavior change (one commit per screen)** Done: `c6079c2`, `9542400`, `a34c8bc`, `0afd82b`, `88e6e59`.
  - Files:
    - New in `Sources/Winch/Core/`: `CoreService.swift`, `CoreTypes*.swift`, `InProcessCore.swift`.
    - Edited: `Sources/Winch/App/AppEnvironment.swift` (`core: any CoreService`; `performWithUndo` takes DTO journal entries; an app-side error DTO replaces `WinchError.message`).
    - The screen models and views of Components, Shell, Limits, Activity, Loadout and Rules: the 51 files that imported WinchCore on 2026-11-07.
    - `Tests/WinchTests/*` rebuilt on DTOs.
  - Depends on: D-5, PR.1 (DTO shapes)
  - Verify:
    - SW (`StyleBoundaryTests` and `IconPolicyTests` green; N explained).
    - `git grep -l 'import WinchCore' -- Sources/Winch` → only `Sources/Winch/Core/InProcessCore.swift`.
    - Fixture shots for `shell`, `loadout`, `rules`, `activity` and `limits` (`SPACEVIBE_SHOT_SCREEN=<s> scripts/dev-fixture.sh --shots <dir>`) are pixel-identical to the pre-change set. The comparison script lives in the scratchpad; any differing pixel is explained.
- [x] **S.2 `CoreClient` (child process)** Done: `14a3064`.
  - Files: new `Sources/Winch/Core/CoreClient.swift`, new `Tests/WinchTests/CoreClientTests.swift`
  - Depends on: PR.2, S.1
  - Build:
    - Binary: `Contents/Helpers/winch`. The override `SPACEVIBE_CORE_BINARY` is honored only in DEBUG builds or under `SPACEVIBE_TEST=1`.
    - Spawn with argv `["rpc"]`, inheriting the environment.
    - `initialize` with the Swift protocol-version constant. The app takes name, version and identity from the result. A mismatch shows a fixed startup-problem text.
    - Restart with backoff; pending requests fail with a fixed "core restarted" error; writes are never retried automatically.
    - Re-subscribe Activity after a restart.
    - stderr goes to `os.Logger` at debug level.
    - Lines are read off the main actor.
  - Verify: SW includes `CoreClientTests`, all passing: handshake against the real binary on the fixture home; a `kill -9` of the core, after which the next call succeeds after re-init; every `core/testdata/rpc/*.jsonl` response decodes into its DTO; the Swift env-prefix constant equals the `initialize` value. (SV3, SV4, SV12)
  - Status 2026-11-08: committed in `14a3064`; every screen uses it since the S.3 to S.7 cut-overs. The restart, cancel and retry rules are in [core-protocol.md](../internals/core-protocol.md#swift-client). `CoreJournalInteropTests` (Swift-recorded undone by Go and the reverse) also passes.
- [x] **S.3 Cut over Activity and Stop.** Depends on: G2.2, S.2. Build: make the core path the default; delete the in-process Activity path and `Sources/Winch/Activity/FixtureProcessAdapter.swift`. Verify: SW; ACT contract cases; identical `activity` shots; `git grep -nE 'readActivity|stopSession|SystemProcessAdapter|FixtureProcessAdapter' -- Sources/Winch` → empty. (AC4) Done: `9c97706`.
- [x] **S.4 Cut over Limits** (sidebar block on every tab, and the page). Depends on: G2.5, S.2. Verify: SW; identical `limits` shots for both fixture variants (`typical`, `edge`); `git grep -n 'Limits.read' -- Sources/Winch` → empty. (AC10) Done: `2c19da4`.
- [x] **S.5 Cut over Loadout reads.** Depends on: G2.1, S.2. Verify: SW; identical `loadout` shots; `git grep -nE 'Inventory\.(read\|attachUsage\|filterCounts)\|UsageScanner' -- Sources/Winch` → empty. Done: `1f2f2ec`.
- [x] **S.6 Cut over Loadout writes, with Undo moving to the core.** Depends on: G2.3, X-lock, S.5. Verify: SW; `CoreJournalInteropTests`; contract write cases; `git grep -nE 'Mutate\.\|Journal\.undo' -- Sources/Winch` → empty. Done: `7f15071`.
- [x] **S.7 Cut over Rules.** Depends on: G2.4, S.6. Verify: SW; identical `rules` shots incl. `SPACEVIBE_FIXTURE_CODEX` variants (`scripts/rules-shots.sh`); `git grep -nE 'RulesStore\|CodexPermissions\|Rules\.' -- Sources/Winch` → empty. Done: `f52168a`.
- [x] **S.8 Delete the Swift engine**
  - Status 2026-11-07: done. The gate held (six Go goldens pass, ledger "Unmapped: none", only `InProcessCore.swift` imported WinchCore, D-3 answered). `scripts/test.sh` went from 546 to 242 tests: minus 298 `WinchCoreTests`, minus 3 `InProcessCoreTests`, minus 2 `CoreJournalInteropTests`, minus 2 `CoreWriteLockInteropTests`, plus 1 new `AppEnvironment.message` test. `WinchStatusline` is gone; the Go helper `Contents/Helpers/winch` is the only helper.
  - Gate, all four required:
    - (a) every Go golden passes;
    - (b) the coverage ledger has no unmapped Swift test;
    - (c) `git grep -l 'import WinchCore' -- Sources/Winch Tests/WinchTests` lists only `InProcessCore.swift`;
    - (d) D-3 is answered.
  - Files: delete `Sources/WinchCore`, `Sources/CZstd`, `Tests/WinchCoreTests`, `Sources/Winch/Core/InProcessCore.swift` and, per D-3, `Sources/WinchStatusline`. Edit `Package.swift` (targets, Sparkle comment) and `scripts/build-app.sh:56,104` (the statusline copy and sign). Delete `AGENTS.md` B5 and B7 (replaced in R5).
  - Verify:
    - `swift build` succeeds.
    - SW: N drops by exactly the deleted `WinchCoreTests` count (record it).
    - GO.
    - `scripts/build-app.sh`.
    - Identical shots on all screens.
    - `git grep -n 'WinchCore\|CZstd' -- Sources Tests Package.swift scripts .github` → empty. (SV4, SV5)

### Phase R: rename (W21)

- [ ] **R2 Bundle identity and the new Sparkle key (SV11, SV13)**
  - Files: `Resources/Info.plist:12-15,19,37-41,44-48`, `Sources/Winch/App/UpdateController.swift:44`, `Sources/Winch/Tokens/AppearanceStore.swift:43-44`, `scripts/generate-update-feed.sh:18`, `scripts/test-update.sh:9,17`, `scripts/dev.sh:28`; `AGENTS.md` B3, B8, B9 rewritten
  - Depends on: R1. Owner action: `generate_keys --account dev.spacevibe.winch` (prints `SUPublicEDKey`), then a backup with `-x` into the password manager (it writes the owner's Keychain, W9).
  - Build: `CFBundleIdentifier` `dev.spacevibe.winch`, `CFBundleName` Winch, the usage descriptions, the new `SUPublicEDKey`.
  - H7 check, local only: a build carrying the old public key against a `127.0.0.1` feed signed with the new key, and against a 404 feed. Record exactly what Sparkle shows in a scheduled and a manual check; the result feeds the REL1 decision on the new feed's asset name.
  - Verify:
    - `scripts/test-update.sh` → the wrong signature is refused and the right one installs and relaunches (AC7).
    - `/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' build/*.app/Contents/Info.plist` → `dev.spacevibe.winch`.
    - DOCS.
  - Status 2026-11-08: bundle id `dev.spacevibe.winch` and the Winch names are done (`86a83d0`). Still the owner's: the new Sparkle key pair (`generate_keys --account dev.spacevibe.winch`), the `SUPublicEDKey` in `Resources/Info.plist`, flipping `SIGNING_ACCOUNT` and `SPARKLE_ACCOUNT` to the new account, the H7 check and AC7. R2 stays open.
- [x] **R3 Swift target, type and file names** Done: `d509feb`, `3d6867d`.
  - Files:
    - Folders: the app and its tests move to `Sources/Winch` and `Tests/WinchTests`.
    - Types: `WinchApp`, `WinchRootStyle`/`winchRoot`, `WinchType`/`.spacevibeText`, `WinchIcon`, `WinchGlyph` (and the output names in `scripts/generate-icons.mjs:19,332`), `WinchButtonStyle`/`WinchButtonKind`/`.spacevibe(_:)`, `winchFocusable`, `WinchMark`, `WinchSwitch`, `WinchScrollView`, `WinchTab`.
    - Text: window title and About (`WinchApp.swift:15,33`); the string at `StyleBoundaryTests.swift:95`.
    - Names: `Package.swift` name and targets; `CFBundleExecutable` Winch; `build-app.sh:29-30`; `dev.sh:8,10`; `dev-fixture.sh:40`; `test-update.sh:22,49-58`; `release.sh:31`; the identifiers in `docs/DESIGN-LANGUAGE.md`.
  - Depends on: S.8, D-5, and no other session with uncommitted `Sources/` edits (W11)
  - Verify:
    - `swift build`; SW with N unchanged.
    - Rerunning `node scripts/generate-icons.mjs <icons.json>` gives no diff.
    - Shots identical except for renamed text; each difference listed.
    - `git grep -n -i <former name> -- Sources Tests Package.swift` → empty.
- [x] **R4 Scripts and CI.** Files: the temp prefixes (`build-app.sh:74`, `release.sh:50`, `test-update.sh:24`, `dev-fixture.sh:37,44`, `.github/workflows/swift.yml:35`); `release.sh:30` `GITHUB_REPO` per D-1. Depends on: R3, D-1. Verify: `bash -n` on every script; `scripts/build-app.sh`; `scripts/release.sh --prepare` on a clean `main` (local; publishes nothing) → `Winch-<v>.dmg`; `git grep -n -i <former name> -- scripts .github` → empty. Done: `c4a226b`.
- [x] **R5 Site and living docs (SV9, SV10, SV16)** Done: `693f647`, `1cbcf9b`, `2ca0a73`.
  - Files:
    - `site/`: `site/**` (all 16 matching files from the inventory: `content.ts:9,13-15,45,255-265`, `winch-mark.tsx` → `winch-mark.tsx`, `scroll-reveal.tsx:5`, `shots.ts:20`, the `directions/*` titles, `public/icon.svg:1`, `next.config.ts:5`, `README.md`, `AGENTS.md`).
    - New: `site/vercel.json` with the redirects. `output: "export"` (`site/next.config.ts:9`) rules out `next.config` redirects. The `/live` family → 308 to `https://active.spacevibe.dev/:slug*`, as the Hub does (`spacevibe-hub/next.config.ts:7-17`). Old Hub routes → same path on `kyant.dev`, as an explicit list read from `spacevibe-hub/app/**` (X2, read only); `/` and the landing's own paths are excluded and any conflict is listed for the owner.
    - New: `site/tests/redirects.test.mjs`.
    - Docs: `AGENTS.md` (full pass: B1 adds the helper's minos, B2, B6, S-R1 to S-R5, R6, Known traps, the "Public site" paragraph and the command table); `PRODUCT.md`; `docs/DESIGN-LANGUAGE.md`; `docs/internals/*`.
    - Draft release notes in the scratchpad: no migration, copy `~/.reins` by hand (SV15).
    - The idiom "take the winch" is replaced as well (reversible).
  - Depends on: R2, D-1, D-4
  - Verify: `cd site && npm run build` → exit 0; `grep -ri <former name> site/out | wc -l` → 0; `node --test site/tests/redirects.test.mjs` → pass; DOCS.
- [x] **R6 Rename report (W21)**
  - Build: run `git grep -i -c <former name>` and report "changed N of M" against the 1,520-line baseline. Name each skipped site:
    - the fixtures (C3);
    - historical specs and plans (D1 history; file names keep their D4 paths);
    - `mocks/` (deleted at Tokens T8 and Agents A12);
    - false positives;
    - the v0.1.0 release text, reported separately (GH2).
  - Verify: the report is pasted in the Verification evidence section; every remaining hit belongs to a named category.

### Phase A: runtime acceptance on the Go core (SV7; SV8 order; final identity build)

Setup for every A task (S-R1):

```
T=$(mktemp -d /tmp/spacevibe-acc.XXXXXX)
export HOME=$T CLAUDE_CONFIG_DIR=$T/.claude CODEX_HOME=$T/.codex SPACEVIBE_HOME=$T/.spacevibe
open -n --env HOME=$T --env CLAUDE_CONFIG_DIR=$T/.claude --env CODEX_HOME=$T/.codex --env SPACEVIBE_HOME=$T/.spacevibe build/Winch.app
```

The owner signs both CLIs in to that home; real sessions spend quota. H9: Claude's credentials may live in the Keychain.

- [ ] **A1 S0.5, the real CLIs honor what the app writes (AC2)**
  - Build:
    - Seed `$T/.claude/skills/acc-probe/SKILL.md` (it tells the model to answer `ACC-SKILL-7f3`), `$T/.claude/agents/acc-agent.md` (`ACC-AGENT-91c`), and a Claude `SessionStart` hook that runs `touch $T/hook-claude`.
    - In the app: copy the skill, agent and hook to Codex; add the Claude rule `deny Bash(touch:*)` in Rules.
    - Run `claude -p` and `codex exec` prompts that invoke the skill and the agent, start a session, and ask for `touch $T/denied`.
    - Undo each write and compare sha256 of the files before and after.
    - Codex permissions are read-only until the Agents plan, so not applicable here.
  - Verify: both tokens appear in each CLI's output; `$T/hook-claude` exists (and `$T/hook-codex`, if Codex runs hooks); `$T/denied` does not exist; the transcript shows the denial; the sha256 values after undo match those before; the journal entries are listed.
- [ ] **A2 S0.4, Stop and process facts (AC4)**
  - Build:
    - Start an interactive `claude` and `codex` in `$T`.
    - Record `lsof -nP -Fpn -p <codex pid>` (the `thread-writer-locks/<uuid>.lock` mapping) and `ps -o lstart= -p <pid>` against `$T/.claude/sessions/<pid>.json` `procStart`.
    - Stop each from Activity after the confirmation.
    - Then `claude --resume <id>` and the Codex resume.
  - Verify: each session shows in Activity before the Stop; `exited: true`; `ps -p <pid>` is empty; each log resumes; stale-row refusal is already covered by the G2.2 tests (named).
- [ ] **A3 S0.3, TCC**
  - Build:
    - Owner step: `tccutil reset SystemPolicyDocumentsFolder dev.spacevibe.winch`.
    - A project at `~/Documents/winch-tcc-probe/.claude/settings.json`, listed in `$T/.codex/config.toml` `[projects]` so the app discovers it.
    - Launch the Developer ID build and open Rules for that project: Allow, then Deny, then a rebuild with Developer ID, then an ad-hoc rebuild.
  - Verify, recorded: which name the prompt shows (Winch, or the helper; H2); Allow shows the rules; Deny reads "not readable", not empty; the grant survives the Developer ID rebuild and is asked again after the ad-hoc one (B3).
- [ ] **A4 S8.1, offline (AC5).** The owner turns the network off and opens every tab. Verify: every tab renders data with no error banner; PR.2 `no_net_deps` passed.
- [ ] **A5 S8.2, AC1 timing.** The owner finds a permission, removes it and undoes it on the A1 home. Verify: under 60 s, timed by the owner and recorded.
- [ ] **A6 Feature gaps from P1.** Each gap finding has a task or an owner "won't fix". Verify: listed.

### Phase X: cross-platform signal (SV2 timeframe only; no shells)

- [ ] **X1 Cross-compile and Linux CI**
  - Files: new `.github/workflows/core.yml` (ubuntu: setup-go; `sudo mkdir -p /private/tmp && sudo chmod 1777 /private/tmp`; GO; XC)
  - Depends on: G2.4
  - Verify: XC locally. The Linux run happens only after the owner pushes (push needs approval); record its result then.
  - Status 2026-11-08: the local XC cross-compile and the cross-vet pass, and `.github/workflows/core.yml` exists (`7541db9`). The Linux CI result needs the owner's push (not done), so X1 stays open.
- [ ] **X2 Windows on real hardware (D-6; needs hardware; unverified until run)**
  - Build: `go test -count=1 ./...` on a real Windows machine. The path-hashed goldens (`inventory`, `mutate`) carry a platform gate, because the B6 hashes are POSIX paths; the gate's comment gives the reason.
  - Verify: the output is pasted; compiling in CI does not count.

### Final

- [ ] **F1 Owner eye approval, one batch (AC6)**
  - Build: in the owner's runtime (W22): the renamed app on the fixture home and on the A1 home (all tabs, About, Settings > Update, the update toast); the old-vs-new shot comparisons from S.1 to S.8; the site build. Open the main sheet (W18).
  - Verify: the owner's words recorded with the date.
- [ ] **Gates (outward-facing; each needs explicit approval when it runs)**
  - GH1: rename the GitHub repo (after D-1), then `git remote set-url`. Done 2026-11-21: `gh repo rename winch`; `gh repo view mxrsv/winch` → `PUBLIC`; the repository's earlier URL → `301` to the new URL, and the old `releases/latest/download/appcast.xml` still resolves to the `v0.1.0` asset.
  - REL1: a fresh notarization profile and key backup; `scripts/release.sh --notarize` on a clean `main`; then the printed tag, push and `gh release create` (feed asset name decided from the R2 H7 result).
  - GH2: `gh release edit v0.1.0` with the deprecation text and a link to the new download (SV14; after REL1).
  - WEB1: Vercel project for `site/` and a preview deploy; `curl -sI <preview>/live/abc` → `308` with `location: https://active.spacevibe.dev/abc`; an old Hub route → `kyant.dev`. Done 2026-11-24 by the agent on the owner's word ("ok làm đi"): project `winch` in the team `mxrsv-dev` (Next.js preset, Root Directory `site`, Node 24.x, not connected to Git), one deployment of `a57a9a3` made with the CLI from an export of that commit. Through `vercel curl`: `/` → `200`, `/live/abc` → `308` to `https://active.spacevibe.dev/abc`, `/vi/live` → `308` to `https://active.spacevibe.dev/`, `/deck` → `308` to `https://kyant.dev/deck`, an unknown path → `404` with the page's own title. The CLI made that first deployment the production one and gave it a public `*.vercel.app` address for about two minutes; the address was removed from the project, so the deployment answers only behind Vercel login, and `winch.spacevibe.dev` still serves the Hub. The steps and that trap are in [site/README.md](../../site/README.md).
  - WEB2: repoint `winch.spacevibe.dev`, only after the Hub session confirms `kyant.dev` is verified (SV16 order). Checked 2026-11-24: `kyant.dev` answers `404` for all 17 old Hub routes that `site/vercel.json` sends there without a wildcard (`/deck`, `/free-tier`, `/vote`, `/en`, `/vi` and their locale forms), so the redirects would land on a missing page today.
  - WEB3: `dig +short` on the retired product subdomain; a redirect is needed only if a record exists (SV16).

## Coverage ledger (filled during G tasks; it gates S.8)

Counts are exact (`grep -c @Test`: 298 across the 30 files). "Go ported" counts Swift tests that have a Go counterpart found by a `// Swift:` comment or by reading the Go test; a parametrized test counts once. Total: 298 Swift, 297 with a Go counterpart, 1 retired (Toolchain), 0 unmapped.

| Swift test file (Tests/WinchCoreTests) | Go owner task | Go owner package(s) | Swift @Test | Go ported | Notes |
| --- | --- | --- | --- | --- | --- |
| ZstdStreamTests | G1.4 | `logs` | 7 | 7 |  |
| LogFilesTests | G1.4 | `logs` | 6 | 6 |  |
| TailReaderTests | G1.4 | `logs` | 14 | 14 |  |
| OrderedJSONTests | G1.2 | `ojson` | 19 | 19 | round trip x11 arguments, rejects x16 arguments (counts in the Go comments) |
| TOMLReaderTests | G1.3 | `toml` | 13 | 13 |  |
| FrontmatterTests | G2.1 | `inventory` | 9 | 9 | 7 cases are rows of one table test; the other 2 are own funcs |
| InventoryTests | G2.1 | `hashes`, `inventory` | 24 | 24 |  |
| UsageScanTests | G2.1 | `usage` | 10 | 10 |  |
| RootsTests | G1.6, G2.3 | `roots` | 10 | 10 |  |
| WriteGuardTests | G1.6, G2.3 | `mutate`, `rules` | 11 | 11 |  |
| FileEditTests | G1.7, G2.3 | `fsx`, `mutate`, `roots` | 14 | 14 |  |
| WriteConcurrencyTests | G1.7, G2.3 | `fsx`, `mutate`, `rules` | 6 | 6 | the rule-addition case lives in `rules` (`transaction_test.go`) |
| JournalTests | G1.7, G2.3 | `hashes`, `mutate` | 15 | 15 |  |
| MutationTransactionTests | G1.7, G2.3 | `mutate`, `rules` | 4 | 4 | 2 of the 4 are parametrized x10 operations: `mutate` runs all 10 (its "rule" slot is an `EditJSON` stand-in) and `rules` runs the real rule write |
| MutateTests | G1.7, G2.3 | `mutate` | 18 | 18 | "replay" is parametrized x37 scenarios (37 `t.Run` subtests of `TestGoldenMutate`, count asserted) |
| RulesTests | G2.4 | `rules` | 22 | 22 |  |
| RulesGoldenTests | G2.4 | `rules` | 4 | 4 | all 4 are sections of the single `TestGoldenRules` (shared, main, codex, writes) |
| ActivityTests | G1.1, G1.8, G1.9, G2.2 | `activity`, `hashes`, `proc`, `roots`, `textjs` | 21 | 21 | 18 cases port inside `activity`; "process adapter parsers" lands in `proc`, "text helpers" (10 asserts) in `textjs` and `hashes`, "a real home is refused" in `roots` |
| ActivitySafetyTests | G1.1, G1.8, G1.9, G2.2 | `activity` | 4 | 4 |  |
| ActivityGoldenTests | G1.1, G1.8, G1.9, G2.2 | `activity` | 3 | 3 | `TestGoldenActivityShared`, `TestGoldenActivityExtra` (the golden tests) |
| ActivityStopTests | G1.1, G1.8, G1.9, G2.2 | `activity`, `proc` | 5 | 5 | the real-adapter case is darwin only (skips elsewhere) |
| ProcessGuardTests | G1.1, G1.8, G1.9, G2.2 | `proc`, `activity` | 3 | 3 | the third test (`stopSession` with a status file of pid 0 or -1) is `activity` `TestStopIgnoresUnsafePidInStatusFile` (`activity/ported-gaps_test.go`; real system adapter for `IsAlive`, recording `Terminate`, darwin only); the adapter half is `proc` `TestSystemIsAliveRefuses` |
| ActivityPricingTests | G1.1, G1.8, G1.9, G2.2 | `pricing` | 2 | 2 |  |
| ReadHardeningTests | G1.3, G1.4, G2.1 | `activity`, `inventory`, `logs`, `proc`, `toml` | 19 | 19 | "a symlinked Claude root still gives its sessions a state and a tool" is `activity` `TestSymlinkedClaudeRootKeepsStateAndTool` (`activity/ported-gaps_test.go`), with its Walk half in `logs` `TestWalkKeepsGivenBase`; FIFO test is x2 (`linked` false and true) |
| LimitsTests | G2.5, G2.6 | `limits` | 13 | 13 |  |
| LimitsStatuslineTests | G2.5, G2.6 | `limits`, `statusline` | 9 | 9 |  |
| LimitsGoldenTests | G2.5, G2.6 | `limits`, `statusline` | 2 | 2 | Swift-only by nature: records and compares `limits.json`; Go owner is `TestGoldenLimits` plus the status-line snapshot test |
| FixtureHomeTests | G1.10 | `goldentest` | 8 | 8 | Swift-only by nature: tests the Swift fixture materializer; Go has its own in `goldentest`, same eight checks |
| ToolchainTests | retired | n/a | 1 | n/a | retired: checks the Swift test toolchain only; no Go port, none needed |
| CanonicalJSONTests | G1.10 | `goldentest` | 2 | 2 | Swift-only by nature: tests the Swift canonical writer, superseded by `goldentest` canonical tests (`TestCanonicalNumberText`, `TestCanonicalLayoutKeysAndEscapes`; `$HOME` substitution in `TestFixtureHomeTokenAndCanonicalDifference`) |

### Per-test mapping

- ActivityGoldenTests.swift › shared fixture HOME: sessions, failures and files match the Node report → activity TestGoldenActivityShared
- ActivityGoldenTests.swift › section fixture HOME: ended, unknown, unpriced, compressed, child, hook and legacy cases match the Node report → activity TestGoldenActivityExtra
- ActivityGoldenTests.swift › a compressed rollout is read once, and a tail cut is reported → activity TestCompressedRollouts
- ActivityPricingTests.swift › the Swift price table equals core/internal/pricing/pricing.json → pricing TestEmbeddedTableEqualsLiteral
- ActivityPricingTests.swift › estimate sums per model and says why when it cannot → pricing TestEstimateSimple
- ActivitySafetyTests.swift › a confirmed threadless row cannot stop a replacement process with the same pid → activity TestSafetyReusedCodexPid
- ActivitySafetyTests.swift › unknown and legacy bare pid rows never authorize Stop → activity TestSafetyMissingIdentity
- ActivitySafetyTests.swift › malformed numeric status timestamps produce an unknown title and safe ages → activity TestSafetyInvalidStatusTimestamps
- ActivitySafetyTests.swift › time conversion rejects non-finite and out-of-domain inputs before integer arithmetic → activity TestSafetyTimeBounds
- ActivityStopTests.swift › signals the Claude process that the status file names, and reports that it exited → activity TestStopClaude
- ActivityStopTests.swift › refuses a reused pid, a dead process and an unknown session, and signals nothing → activity TestStopRefuses
- ActivityStopTests.swift › finds a Codex process by its thread lock, or by pid and start identity before the first prompt → activity TestStopCodex
- ActivityStopTests.swift › says when the process ignored the signal, and turns a permission error into a plain message → activity TestStopSignalOutcomes
- ActivityStopTests.swift › the real adapter ends a child process this test spawned, matched by its real start time → proc TestSystemEndsSpawnedChild; activity TestStopRealAdapter
- ActivityTests.swift › Claude: each state comes from the status file and the transcript tail → activity TestClaudeStates
- ActivityTests.swift › Claude: a session with no transcript yet is listed from its status file → activity TestClaudeWithoutTranscript
- ActivityTests.swift › junk titles fall back to the first meaningful request, then to date and short id → activity TestTitles
- ActivityTests.swift › a worktree slug is never the project name → activity TestWorktreeProjects
- ActivityTests.swift › Codex: a process maps to its rollout by thread lock; state comes from the rollout tail → activity TestCodexStates
- ActivityTests.swift › Codex: thread name from the session index, junk names fall back to the first request → activity TestCodexTitles
- ActivityTests.swift › cost: estimated from logged tokens, deduplicated, and nil when the model has no price → activity TestCosts
- ActivityTests.swift › cost: a log too large to read in full gives no estimate rather than a partial sum → activity TestTruncatedCost
- ActivityTests.swift › cost: subagent transcripts count toward the session cost → activity TestSubagentCost
- ActivityTests.swift › many subagent transcripts: the newest write decides liveness, not directory order → activity TestSubagentLiveness
- ActivityTests.swift › failed commands group by command with a count, one title form, and a neutral laterPass → activity TestFailureGroups
- ActivityTests.swift › laterPass is the first passing run after the last failure of the same command → activity TestLaterPass
- ActivityTests.swift › file history: edits across sessions and CLIs, with labels that keep two rank.ts apart → activity TestFileHistory
- ActivityTests.swift › older Codex rollouts that record patches only as tool text still give file history → activity TestLegacyPatches
- ActivityTests.swift › shortestLabels: shortest unique suffix; a path that is a suffix of another keeps its whole path → activity TestShortestLabels
- ActivityTests.swift › unmeasurable limits are listed even when nothing is running → activity TestLimitsListedWhenIdle
- ActivityTests.swift › a second read with the same engine folds only appended bytes and sees the new state → activity TestIncrementalRead
- ActivityTests.swift › process adapter parsers read ps and lsof output → proc TestParsersReadPsAndLsof
- ActivityTests.swift › Codex tokens: interleaved streams, repeated totals and an inherited first total do not inflate the count → activity TestCodexTokenTotals
- ActivityTests.swift › text helpers behave like the JavaScript they replace → textjs TestIsoString; textjs TestParseTimestamp; textjs TestParseProcessStart; textjs TestSquash; textjs TestPrefix; textjs TestBasenameDirname; hashes TestSha
- ActivityTests.swift › a real home is refused: Activity tests only run on a TempHome → roots TestRefusesRealRoots
- CanonicalJSONTests.swift › numbers print as ES6 JSON.stringify does → goldentest TestCanonicalNumberText
- CanonicalJSONTests.swift › keys sort by UTF-16 units, strings escape as JSON.stringify does, and $HOME replaces the root in keys and values → goldentest TestCanonicalLayoutKeysAndEscapes; goldentest TestFixtureHomeTokenAndCanonicalDifference
- FileEditTests.swift › set then undo restores identical bytes and keeps the mode, for tab, space and CRLF files → fsx TestAtomicWriteSetsExactModeDespiteUmask; mutate TestSetThenUndo
- FileEditTests.swift › undo is refused once the file changed, and leaves the hand edit alone → mutate TestUndoRefusedAfterHandEdit
- FileEditTests.swift › a second undo of the same entry is refused → mutate TestDoubleUndo
- FileEditTests.swift › a validator that rejects the temp file leaves the target, the folder and the journal untouched → fsx TestAtomicWriteValidatorRejects; mutate TestFailedWriteLeavesNothing
- FileEditTests.swift › invalid JSON and wrong shapes are refused with a 409 that never quotes content → mutate TestInvalidInputRefused
- FileEditTests.swift › a symlinked settings file stays a symlink and the target is written → fsx TestSymlinkedTargetStaysALink; mutate TestSymlinkKept
- FileEditTests.swift › a link to nothing is refused instead of being replaced → fsx TestDanglingLinkRefused; mutate TestDanglingLink
- FileEditTests.swift › a missing file is created with mode 0600, and undo moves it to the trash → fsx TestMissingTargetIsCreatedWith0600; mutate TestCreatedFile
- FileEditTests.swift › a no-op writes nothing and records nothing, even for a missing file → mutate TestNoOp
- FileEditTests.swift › a blank file counts as an empty object → mutate TestBlankFile
- FileEditTests.swift › text edit keeps bytes that Swift string equality would treat as equal → fsx TestAtomicWriteKeepsCanonicallyEquivalentBytes; mutate TestCanonicalEquivalence
- FileEditTests.swift › a file that is not UTF-8 text is refused, not rewritten → mutate TestBinaryRefused
- FileEditTests.swift › a secret in the settings never appears in an error message, a label or the journal → mutate TestEditCanaryNeverLeaks
- FileEditTests.swift › under SPACEVIBE_TEST=1 an edit refuses a path under the real home → roots TestRefusesPathUnderRealHome; fsx TestManagedDirectoryRefusesUnderTheRealHome; mutate TestRefusesRealHome
- FixtureHomeTests.swift › the manifest lists the tree, and every listed file is committed → goldentest TestFixtureManifestListsCommittedTree
- FixtureHomeTests.swift › the committed tree is synthetic: no real home path, user name or leftover temp path → goldentest TestLeakNoRealHomeOrUserNameUnderTestdata
- FixtureHomeTests.swift › materialize builds the tree at the canonical path with paths and mtimes restored → goldentest TestFixtureMaterialize
- FixtureHomeTests.swift › a private copy substitutes its own path and leaves no token → goldentest TestFixturePrivateCopy
- FixtureHomeTests.swift › the fixture roots pass the real-home guard → goldentest TestFixtureRootsPassRealHomeGuard
- FixtureHomeTests.swift › inventory.json parses and describes the tree: items, hooks, usage input, filter counts → goldentest TestFixtureInventoryGoldenShape
- FixtureHomeTests.swift › every file the inventory golden names exists in the materialized tree, and no real path leaks → goldentest TestFixtureInventoryGoldenAgreesWithTree
- FixtureHomeTests.swift › normalize and firstDifference behave as the later comparisons need → goldentest TestFixtureHomeTokenAndCanonicalDifference
- FrontmatterTests.swift › plain, double-quoted and single-quoted values → inventory TestFrontmatter (table case 1 of 7)
- FrontmatterTests.swift › a folded > block joins its lines with spaces → inventory TestFrontmatter (table case 2 of 7)
- FrontmatterTests.swift › a literal | block keeps newlines; strip and keep markers are accepted → inventory TestFrontmatter (table case 3 of 7)
- FrontmatterTests.swift › CRLF files read the same → inventory TestFrontmatter (table case 4 of 7)
- FrontmatterTests.swift › no header, an unterminated header or an empty header give no fields → inventory TestFrontmatterMissing
- FrontmatterTests.swift › indented lines, lists and keys that do not start with a letter are ignored → inventory TestFrontmatter (table case 5 of 7)
- FrontmatterTests.swift › a colon inside the value is kept; the last duplicate key wins; keys may hold dashes → inventory TestFrontmatter (table case 6 of 7)
- FrontmatterTests.swift › a malformed double-quoted value drops its first and last character, like the Node reader → inventory TestFrontmatter (table case 7 of 7)
- FrontmatterTests.swift › the fixture skills and agents read → inventory TestFrontmatterFixture
- InventoryTests.swift › sha is the first 12 hex digits of SHA-1 (known vector) → inventory TestShaAndBare
- InventoryTests.swift › bare drops the plugin prefix → hashes TestBare
- InventoryTests.swift › scriptPaths finds quoted and bare absolute script paths and nothing else → inventory TestScriptPaths
- InventoryTests.swift › the inventory with usage attached equals inventory.json from the Node core → inventory TestGoldenInventory
- InventoryTests.swift › skills and agents of both CLIs: names, owners, symlinks, system folders, plugins → inventory TestItemsAndOwners
- InventoryTests.swift › skillOverrides reach global Claude skills only → inventory TestOverrides
- InventoryTests.swift › a hook is dead only when it names script paths and none exists; the hash is event plus command → inventory TestDeadHooks
- InventoryTests.swift › a duplicated event key counts once, with the last value, as JSON.parse has it → inventory TestDuplicateKeys
- InventoryTests.swift › hooks come from settings.json and hooks.json; a file that is not valid JSON is reported, not fatal → inventory TestInvalidJSON
- InventoryTests.swift › projects come from Claude session logs and Codex project tables; worktrees, home and missing folders are skipped → inventory TestProjects
- InventoryTests.swift › the project hook shows the runs of its event plus command, from every log → inventory TestProjectHookUsage
- InventoryTests.swift › an empty home gives an empty inventory → inventory TestEmptyHome
- InventoryTests.swift › counted, with zero runs meaning never ran → inventory TestCellsCounted
- InventoryTests.swift › missing when not installed in that CLI; both rows of one skill show the same cells → inventory TestCellsMissing
- InventoryTests.swift › pending when no log window covers the item yet → inventory TestCellsPending
- InventoryTests.swift › pending for everything until the scan has finished, and when a CLI has no logs → inventory TestCellsPendingWithoutScan
- InventoryTests.swift › hooks: Claude counted with errors, Codex unmeasurable, an absent CLI missing → inventory TestCellsHooks
- InventoryTests.swift › filter counts: all, only in one CLI, never ran, dead → inventory TestFilterCounts
- InventoryTests.swift › a dead hook with zero runs is counted under dead only → inventory TestDeadOnly
- InventoryTests.swift › values of env keys in settings never appear in any output → inventory TestSecretsStayOut
- InventoryTests.swift › unreadable, oversized, and odd files never crash the read → inventory TestHostileFiles
- InventoryTests.swift › readItemFile caps the text and says so → inventory TestItemFile
- InventoryTests.swift › a root under the real home is refused when SPACEVIBE_TEST=1, so no read or scan can reach it → inventory TestGuardRefusesRealHome
- InventoryTests.swift › items and hooks survive a JSON round trip → inventory TestCodableRoundTrip
- JournalTests.swift › sha256 matches CryptoKit and the Node core → hashes TestSHA256Hex
- JournalTests.swift › record writes the Node layout: newest first, key order, lowercase id, ms timestamp, mode 0600 → mutate TestRecordLayout
- JournalTests.swift › keeps at most 200 entries → mutate TestJournalKeepsTwoHundred
- JournalTests.swift › reads a journal written by the Node core, undoes an entry, refuses one already undone (409), and keeps foreign ops intact → mutate TestReadsNodeJournal
- JournalTests.swift › an entry written here has the shape the Node core reads → mutate TestEntryHasNodeShape
- JournalTests.swift › unknown id is 404 and a second undo is 409 → mutate TestUndoErrors
- JournalTests.swift › created, moved and link-removed ops undo in reverse order → mutate TestFileOpsUndoInReverse
- JournalTests.swift › an entry that cannot be undone fully changes nothing → mutate TestNeverPartial
- JournalTests.swift › moved: when a later-reversed op refuses, the op already reversed is moved back to the trash → mutate TestMovedRollsBack
- JournalTests.swift › moved: refuses (409) when the original path exists again, and when the saved copy is gone → mutate TestMovedRefusals
- JournalTests.swift › link-removed: refuses (409) when something exists at the path again → mutate TestLinkRemovedRefusal
- JournalTests.swift › file-edited: refuses (409) when the saved copy is gone, and leaves the file as it is → mutate TestFileEditedBackupGone
- JournalTests.swift › an op type this version does not know is refused (400) before anything is reversed → mutate TestUnknownOpType
- JournalTests.swift › a journal.json that is not JSON makes record throw 409 and leaves the file untouched → mutate TestCorruptJournalRefusesRecord
- JournalTests.swift › a journal.json holding a JSON object is refused the same way, by record and by undo (409, not 404) → mutate TestObjectJournalRefusesRecordAndUndo
- LimitsGoldenTests.swift › every Limits scenario reads the same as the committed golden, byte for byte → limits TestGoldenLimits
- LimitsGoldenTests.swift › the status line snapshot the cases write by hand is what the collector writes → statusline TestSnapshotShapeMatchesCapture
- LimitsStatuslineTests.swift › regression: status line 76% used supersedes the old 62% cache → statusline TestCaptureSupersedesCache; limits TestStatuslineSupersedesCache
- LimitsStatuslineTests.swift › idle sessions cannot move usage backwards; a new reset window can → limits TestStatuslineIdleSessions
- LimitsStatuslineTests.swift › missing quota, invalid input and a partial malformed reading cannot overwrite a snapshot → statusline TestCaptureInvalidInput; limits TestParseWindows
- LimitsStatuslineTests.swift › a later partial payload keeps both recent windows, fractional usage and exact resets → statusline TestCaptureIndependentWindows; limits TestStatuslineIndependentWindows
- LimitsStatuslineTests.swift › a newer usage-cache fetch supersedes an older status-line snapshot → limits TestStatuslineNewerCacheWins
- LimitsStatuslineTests.swift › managed subdirectory links cannot redirect collector or installer writes → statusline TestInstallManagedDirectoryLink; statusline TestCaptureManagedDirectoryLink; limits TestStatuslineManagedDirectoryLinkIsNotRead
- LimitsStatuslineTests.swift › account switches reject previous snapshots and prevent an old session relabeling its quota → statusline TestCaptureAccountSwitch; limits TestStatuslineAccountSwitch
- LimitsStatuslineTests.swift › malformed, future and special-file snapshots fall back without blocking → limits TestStatuslineInvalidFiles
- LimitsStatuslineTests.swift › setup preserves the original command and unrelated bytes; repeated setup is a no-op and Undo restores → statusline TestInstallPreservesAndUndoes
- LimitsTests.swift › Claude Code: each cached limit becomes a window with its share, reset and fetch time → limits TestClaudeCacheMeasured
- LimitsTests.swift › Claude Code: without CLAUDE_CONFIG_DIR the state file is the one in HOME → limits TestClaudeStateInHome
- LimitsTests.swift › Claude Code: no cache, an empty list, and no install read differently → limits TestClaudeNotRecorded
- LimitsTests.swift › Claude Code: a broken file or an unknown entry shape is unreadable, never a partial list → limits TestClaudeUnreadable
- LimitsTests.swift › Claude Code: window length comes from the group or kind, unknown names stay unknown → limits TestWindowMinutes
- LimitsTests.swift › Codex: the newest token_count event with limits is the reading → limits TestCodexMeasured
- LimitsTests.swift › Codex: the most recently written log wins over the newest path → limits TestCodexNewestByModification
- LimitsTests.swift › Codex: the older relative reset counts from the event time → limits TestCodexRelativeReset
- LimitsTests.swift › Codex: no install, no event and an unknown window shape read differently → limits TestCodexOtherStates
- LimitsTests.swift › Gemini CLI keeps no limit on disk, so it is not measurable once installed → limits TestGemini
- LimitsTests.swift › read reports Claude Code, Codex and Gemini CLI in order → limits TestReadAllOrder
- LimitsTests.swift › a window whose reset has passed is no longer current → limits TestPassedResetIsNotCurrent
- LimitsTests.swift › the Limits readers start no request and no process (S-R4, S-R5) → limits TestNoNetworkOrProcess
- LogFilesTests.swift › naming: which names are logs, and the shared base name of both forms → logs TestNaming
- LogFilesTests.swift › walk finds both forms, lists only the plain one when both exist, ignores symlinks and other files → logs TestWalk
- LogFilesTests.swift › forEachLine reads plain and compressed logs the same, including a last line without a newline → logs TestForEachLinePlainAndCompressed
- LogFilesTests.swift › forEachLine on the 5.5 MB compressed log yields every line once, intact across chunk boundaries → logs TestForEachLineLarge
- LogFilesTests.swift › a line over the cap is skipped and counted; the lines around it survive → logs TestForEachLineCap
- LogFilesTests.swift › the reader factory picks the class from the extension → logs TestNewReaderPicksByExtension
- MutateTests.swift › the golden loaded: 37 or more Node scenarios are replayed → mutate TestGoldenMutate (AssertCaseCount 37 scenarios, hookFiles non-empty)
- MutateTests.swift › the fixture copy hashes like the Node copy → mutate TestGoldenMutate
- MutateTests.swift › an operation does what the Node core does, and undo puts every byte back (arguments) → mutate TestGoldenMutate (37 subtests)
- MutateTests.swift › removing a linked skill leaves its target; undo makes the link again → mutate TestRemoveLinkedSkill
- MutateTests.swift › a removed skill folder is in the app trash with its bytes, not deleted → mutate TestRemovedGoesToTrash
- MutateTests.swift › project-scoped and plugin-owned items are read-only (403) → mutate TestReadOnlyItems
- MutateTests.swift › names: only lowercase letters, digits and dashes, 1 to 64 characters → mutate TestNameRules
- MutateTests.swift › a name that exists in the second CLI leaves nothing behind in the first → mutate TestExistingNameInSecondCLI
- MutateTests.swift › hooks: a failure on the second CLI puts the first file back and records nothing → mutate TestHookRollback
- MutateTests.swift › hooks: validation wording and the per-CLI event list → mutate TestHookValidation
- MutateTests.swift › copying a hook: into Claude Code when it knows the event, never into Codex → mutate TestCopyHook
- MutateTests.swift › a copied skill is a new item: its files are not older than the copy → mutate TestCopiedSkillIsFresh
- MutateTests.swift › an agent keeps its quotes and backslashes through markdown and TOML → mutate TestAgentRoundTrip; mutate TestTomlInstructions
- MutateTests.swift › JavaScript trim and whitespace collapse → mutate TestJSText
- MutateTests.swift › undo when the file changed since: the hook is reversed, the hand edit and the secrets stay → mutate TestUndoAfterHandEdit
- MutateTests.swift › undo of one hook while a later hook stays → mutate TestUndoOlderHook
- MutateTests.swift › hook ops written by the Node core (no restore data) are undone by editing the hooks → mutate TestUndoNodeHookOps
- MutateTests.swift › no error or label quotes a secret from settings, even when the file is broken → mutate TestCanaryNeverLeaks
- MutationTransactionTests.swift › corrupt history refuses every mutation before touching configuration (arguments) → rules TestCorruptJournalRefusesRuleWrite; mutate TestCorruptJournalRefusesEveryMutation
- MutationTransactionTests.swift › journal persistence failure restores every mutation, including shared hook backups (arguments) → rules TestPersistenceFailureRestoresRuleWrite; mutate TestPersistenceFailureRestoresEveryMutation
- MutationTransactionTests.swift › a journal that fails after preflight restores a symlink target and its mode → mutate TestFailureAfterPreflightRestoresSymlinkTarget
- MutationTransactionTests.swift › rollback failure preserves a concurrent edit and still restores the other operations → mutate TestRollbackFailurePreservesConcurrentEdit
- OrderedJSONTests.swift › an unmodified document is written back as the same bytes (arguments) → ojson TestRoundTripKeepsEveryByte
- OrderedJSONTests.swift › a fixture settings file round-trips byte for byte → ojson TestFixtureSettingsRoundTrip
- OrderedJSONTests.swift › values parse with key order and duplicates kept → ojson TestValuesKeepOrderAndDuplicates
- OrderedJSONTests.swift › escapes decode, including surrogate pairs and a lone surrogate → ojson TestEscapesDecode
- OrderedJSONTests.swift › replacing a value touches only that value → ojson TestReplaceInPlace
- OrderedJSONTests.swift › a new key goes at the end, in the document's indent → ojson TestAddKeyInDocumentStyle
- OrderedJSONTests.swift › missing parents are created as nested objects → ojson TestMissingParentsAreCreated
- OrderedJSONTests.swift › appending to an array: multi-line, inline, empty and missing → ojson TestAppend
- OrderedJSONTests.swift › removing keeps the commas valid wherever the member sits → ojson TestRemoveKeepsCommasValid
- OrderedJSONTests.swift › a nested object value is written in the document's style → ojson TestNestedValueInDocumentStyle
- OrderedJSONTests.swift › only the edited region changes: bytes before and after are identical → ojson TestOnlyTheEditedRegionChanges
- OrderedJSONTests.swift › every edit result is valid JSON that Foundation reads the same way → ojson TestEditedTextIsValid
- OrderedJSONTests.swift › edits on a wrong path fail without changing anything → ojson TestEditErrors
- OrderedJSONTests.swift › with duplicate keys an edit targets the last one, as lookups do → ojson TestDuplicateKeyEditTargetsTheLast
- OrderedJSONTests.swift › invalid JSON is rejected with a position, never with file content (arguments) → ojson TestRejectsInvalidJSON
- OrderedJSONTests.swift › an error never contains the text of the file → ojson TestErrorsNeverCarryFileContent
- OrderedJSONTests.swift › invalid UTF-8 is rejected → ojson TestRejectsInvalidUTF8
- OrderedJSONTests.swift › absurd nesting is rejected instead of overflowing the stack → ojson TestNestingLimit
- OrderedJSONTests.swift › pretty prints a new document in a chosen indent → ojson TestPretty
- ProcessGuardTests.swift › terminate refuses a pid that is zero, negative or does not fit in pid_t, before any signal → proc TestSystemTerminateRefuses
- ProcessGuardTests.swift › isAlive is false for a pid that is zero, negative or too large, and startTime is nil → proc TestSystemIsAliveRefuses
- ProcessGuardTests.swift › stopSession with a status file that carries pid 0 or -1 finds no live session and signals nothing → activity TestStopIgnoresUnsafePidInStatusFile; adapter half is proc TestSystemIsAliveRefuses
- ReadHardeningTests.swift › inventory readers reject FIFOs and links to FIFOs without waiting for input (arguments) → inventory TestRejectFIFO
- ReadHardeningTests.swift › a discovered project with FIFO settings reports unreadable and preserves other inventory → inventory TestDiscoveredProjectFIFO
- ReadHardeningTests.swift › regular files and symlinks retain byte limits and JSON classifications → inventory TestRegularReadSemantics
- ReadHardeningTests.swift › walk returns paths under the folder as given, even when that folder is a symlink → logs TestWalkKeepsGivenBase
- ReadHardeningTests.swift › a symlinked Claude root still gives its sessions a state and a tool → activity TestSymlinkedClaudeRootKeepsStateAndTool; Walk half is logs TestWalkKeepsGivenBase
- ReadHardeningTests.swift › a hook whose script sits under a folder that denies the lookup is not dead, and a problem says so → inventory TestDeniedScriptIsNotDead
- ReadHardeningTests.swift › presence: only ENOENT and ENOTDIR mean missing → inventory TestPresenceKinds
- ReadHardeningTests.swift › a project under a folder Winch cannot stat is listed and reported as not readable, not dropped → inventory TestDeniedProject
- ReadHardeningTests.swift › 100000 nested brackets or braces are skipped, not recursed into → toml TestDeepNestingIsSkipped
- ReadHardeningTests.swift › nesting up to 64 levels reads; one more does not; ordinary nested values are unaffected → toml TestDepthLimit
- ReadHardeningTests.swift › a stream of 200000 short lines is read with only about maxBytes of lines held → logs TestCompressedRingBufferBoundsMemory
- ReadHardeningTests.swift › LineTail keeps at least one line and drops the oldest first → logs TestLineTailKeepsOneLine
- ReadHardeningTests.swift › a dropped line over the length cap marks the read truncated → logs TestCompressedOversizedLineIsTruncated
- ReadHardeningTests.swift › a small file that expands past the output cap throws tooLarge → logs TestZstdDecompressionCap
- ReadHardeningTests.swift › the default cap stops a 600 MB expansion for the reader, and a second poll of the same file fails at once → logs TestCompressedDefaultCapAndSecondPoll; logs TestZstdDefaultCapStopsSixHundredMegabytes
- ReadHardeningTests.swift › an I/O error while reading the input is rethrown, not taken for the end of the file → logs TestZstdIOErrorRethrown
- ReadHardeningTests.swift › a stream whose size is an exact multiple of the output buffer is not reported as truncated → logs TestZstdExactBlockMultiple
- ReadHardeningTests.swift › merge: a pid without a lock has no thread, and a pid with locks is not repeated → proc TestMergeThreads
- ReadHardeningTests.swift › stopSession turns an unexpected signal error into a 500 with the error number → activity TestStopSignalOutcomes (EINVAL case, 500 + "error N" text)
- RootsTests.swift › accepts temp roots and derives the CLI folders → roots TestAcceptsTempRoots
- RootsTests.swift › Claude Code's state file follows CLAUDE_CONFIG_DIR, else sits in HOME; Gemini CLI's folder is in HOME → roots TestStateFileAndGemini
- RootsTests.swift › falls back to folders under HOME and ignores empty values → roots TestDefaults
- RootsTests.swift › SPACEVIBE_TEST=1 refuses a root under the real home → roots TestRefusesRealRoots
- RootsTests.swift › the error names the root and the label → roots TestErrorDetails
- RootsTests.swift › a symlink that leads into the real home is refused, even for a root that does not exist yet → roots TestRefusesThroughSymlinks
- RootsTests.swift › a symlinked home is compared by its real path → roots TestRealHomeBehindSymlink
- RootsTests.swift › a sibling folder whose name starts like the real home is not under it → roots TestPrefixIsNotAncestor
- RootsTests.swift › without SPACEVIBE_TEST nothing is checked → roots TestNoGuardWithoutFlag
- RootsTests.swift › the account's real home, as the password database says, is refused → roots TestTheActualRealHome
- RulesGoldenTests.swift › shared fixture HOME: rules, grids, previews and Codex keys match the Node core → rules TestGoldenRules (shared section)
- RulesGoldenTests.swift › section fixture HOME (rules-home/main): the same reads match, including broken, null and empty projects → rules TestGoldenRules (main section)
- RulesGoldenTests.swift › Codex configs of rules-home match the Node reader → rules TestGoldenRules (codex section)
- RulesGoldenTests.swift › every write case of the Node core gives the same settings, label and refusal → rules TestGoldenRules (writes section)
- RulesTests.swift › parseRule: Tool, Tool(specifier), blanks, and what is not a rule → rules TestParseRuleShapes
- RulesTests.swift › pushes and deploys are recognised by ASCII word rules, as JavaScript does → rules TestPushDeployText
- RulesTests.swift › lists rules by scope and keeps values that are not rules out of the tool/specifier fields → rules TestListing
- RulesTests.swift › a project folder must be one discovery found: others are refused with 404 and nothing is created → rules TestUndiscoveredFolder
- RulesTests.swift › add, change and remove keep other keys and the indent; undo restores identical bytes and the mode → rules TestAddChangeRemoveUndo
- RulesTests.swift › CRLF line endings, a compact one-line file and a missing trailing newline are kept → rules TestFormattingKept
- RulesTests.swift › rules go into a file without a permissions block, into `permissions: null`, and a created file is removed by undo → rules TestMissingBlockAndCreatedFile
- RulesTests.swift › values in a rule list that are not strings are kept, and a removed rule goes everywhere it appears → rules TestNonStringsAndDuplicates
- RulesTests.swift › a symlinked settings file stays a symlink and the target is edited → rules TestSymlinkedSettings
- RulesTests.swift › invalid JSON, wrong shapes and bad input are refused without touching the file or quoting its text → rules TestRefusals
- RulesTests.swift › undo refuses when the file changed after the edit → rules TestUndoAfterHandEdit
- RulesTests.swift › capability grid, one row per mapping → rules TestGridMapping
- RulesTests.swift › a star specifier is wide for every tool, so Read(*) reads as allow → rules TestStarSpecifier
- RulesTests.swift › preview and set replace the cell's rules, journaled and undoable; a no-op writes nothing → rules TestSetCapability
- RulesTests.swift › push and secrets cells write their canonical rules and report a rule that still wins → rules TestPushAndSecrets
- RulesTests.swift › a mixed cell is refused for preview and write, and nothing changes → rules TestMixedRefused
- RulesTests.swift › a cell write in a project scope only touches that project file → rules TestProjectScopeWrite
- RulesTests.swift › a secret in settings never appears in a return value, a message, a label or the journal → rules TestSecretsNeverEscape
- RulesTests.swift › all writes stay inside the temporary HOME (SPACEVIBE_TEST=1) → rules TestStaysInTempHome
- RulesTests.swift › Codex reader: legacy model, comments, multi-line arrays, inline tables, and nothing from mcp or env tables → rules TestCodexLegacy
- RulesTests.swift › Codex reader: profiles model, granular approval policy, and a missing config → rules TestCodexProfiles
- RulesTests.swift › Codex reader: both models set warns → rules TestCodexBoth
- TOMLReaderTests.swift › scalars at the top level and in tables → toml TestScalars
- TOMLReaderTests.swift › quoted table names and quoted keys, as Codex writes project trust and permission profiles → toml TestQuotedNames
- TOMLReaderTests.swift › dotted keys split outside quotes → toml TestDottedKeys
- TOMLReaderTests.swift › arrays, nested arrays and arrays over several lines with comments → toml TestArrays
- TOMLReaderTests.swift › inline tables, also nested and holding arrays → toml TestInlineTables
- TOMLReaderTests.swift › strings: escapes, triple-quoted basic and literal, line-ending backslash → toml TestStrings
- TOMLReaderTests.swift › an agent file's developer_instructions block reads whole → toml TestAgentFile
- TOMLReaderTests.swift › a hash inside a string is not a comment → toml TestHashInString
- TOMLReaderTests.swift › array tables are marked and keep their path → toml TestArrayTables
- TOMLReaderTests.swift › the last assignment wins and CRLF files read the same → toml TestLastWinsAndCRLF
- TOMLReaderTests.swift › a broken line is skipped and counted; the rest still reads → toml TestTolerant
- TOMLReaderTests.swift › entries carry their line numbers → toml TestLines
- TOMLReaderTests.swift › reads the Codex config of the synthetic fixture → toml TestFixture
- TailReaderTests.swift › a second read returns only what was appended; a half-written line waits for its newline → logs TestTailIncremental
- TailReaderTests.swift › a file that shrank is read again from the start, with onReset → logs TestTailTruncation
- TailReaderTests.swift › a file replaced by another (new inode), even a longer one, is read again from the start → logs TestTailReplacedInode
- TailReaderTests.swift › a missing file reports missing, then reads once it appears → logs TestTailMissing
- TailReaderTests.swift › maxBytes starts late and drops the cut line → logs TestTailMaxBytes
- TailReaderTests.swift › an over-long line is skipped and counted, and the next lines still arrive → logs TestTailLineCap
- TailReaderTests.swift › a line that grows past the cap across reads is dropped once, whole → logs TestTailCapAcrossReads
- TailReaderTests.swift › lines that are not objects are counted, blank lines are not → logs TestTailInvalidLines
- TailReaderTests.swift › with the shape check off, any non-blank line passes → logs TestTailShapeCheckOff
- TailReaderTests.swift › multi-byte characters survive chunk boundaries → logs TestTailMultibyte
- TailReaderTests.swift › an unreadable file throws an error that carries only errno → logs TestTailUnreadable
- TailReaderTests.swift › reads a .zst log once, then nothing until the file changes → logs TestCompressedReadsOnce
- TailReaderTests.swift › maxBytes keeps the last lines of the log → logs TestCompressedTail
- TailReaderTests.swift › a truncated archive surfaces ZstdError.truncated and a missing one reports missing → logs TestCompressedErrors
- ToolchainTests.swift › swift-testing discovers and runs a test → retired, no Go port
- UsageScanTests.swift › hook errors are counted for every error record shape, per event plus command → usage TestHookErrors
- UsageScanTests.swift › skills, slash commands and subagents count sessions, not mentions; plugin prefixes are dropped → usage TestSkillsAndAgents
- UsageScanTests.swift › the log window is reported per CLI; a cache entry from an older parser is scanned again → usage TestWindowAndCacheVersion
- UsageScanTests.swift › a corrupt cache file is an empty cache; the cache is private to the user → usage TestCorruptCache
- UsageScanTests.swift › compressed Codex rollouts count like plain ones, and a session in both forms counts once → usage TestCompressedRollouts
- UsageScanTests.swift › Codex agents and skills are read from tool calls only → usage TestCodexCalls
- UsageScanTests.swift › an unreadable log, an oversized line, an empty file and binary junk never crash the scan → usage TestHostileLogs
- UsageScanTests.swift › progress is reported and ends at the file count; cancelling throws and writes no cache → usage TestProgressAndCancel
- UsageScanTests.swift › a scan of the shared fixture tree equals usage.json from the Node core → usage TestGoldenUsage
- UsageScanTests.swift › the scan never reads the real home: the roots it is given are the temp ones, and the guard refuses the real ones → usage TestNeverTouchesRealHome
- WriteConcurrencyTests.swift › 200 concurrent records all survive, in the journal, with no temp file left → fsx TestConcurrentRecordsAllSurvive; mutate TestConcurrentRecordsAllSurvive
- WriteConcurrencyTests.swift › 50 concurrent rule additions to one settings.json all land, each with its own journal entry → fsx TestConcurrentSettingsAppendsNeverConflict; rules TestConcurrentSettingsAppends; mutate TestConcurrentSettingsAppends
- WriteConcurrencyTests.swift › an Undo interleaved with writes never loses an entry → fsx TestUndoInterleavedNeverLosesAnEntry; mutate TestUndoInterleavedNeverLosesAnEntry
- WriteConcurrencyTests.swift › writers next to one target never share a temp file (the lock is not what protects this) → fsx TestConcurrentWritersNeverShareATempFile; mutate TestUniqueTempNames
- WriteConcurrencyTests.swift › a file changed by someone else between the read and the rename is left alone (409) → fsx TestExternalChangeBeforeRename; mutate TestExternalChangeBeforeRename
- WriteConcurrencyTests.swift › a file created by someone else while a new file is being written is left alone (409) → fsx TestExternalCreateBeforeRename; mutate TestExternalCreateBeforeRename
- WriteGuardTests.swift › a project whose .claude is a link to another folder is refused (409) and that folder is untouched → rules TestClaudeFolderLinkEscapes
- WriteGuardTests.swift › a project settings file that is a link to another file is refused (409) and that file is untouched → rules TestSettingsFileLinkEscapes
- WriteGuardTests.swift › a normal project is still edited, and the global settings file may be a link (followed) → rules TestControlsStillWork
- WriteGuardTests.swift › removing a skill whose path goes out of the CLI folder is 403 and changes nothing → mutate TestRemoveOutsideCLIFolder
- WriteGuardTests.swift › a skills folder that is itself a link (dotfiles) still lets its skills be removed → mutate TestRemoveThroughLinkedSkillsFolder
- WriteGuardTests.swift › addSkill into both CLIs: when the second folder cannot be written the first skill is gone and nothing is recorded → mutate TestCreateAllRollback
- WriteGuardTests.swift › a settings path that is a folder is refused (409): no temp file, no journal entry, no trash slot → mutate TestSettingsPathIsFolder
- WriteGuardTests.swift › a read-only folder: 500, file untouched, no journal entry, no temp file, no trash slot → mutate TestReadOnlyFolder
- WriteGuardTests.swift › hook timeout: 0 and nil leave the key out (as Node does), whole numbers have no decimals, 2.5 stays 2.5 → mutate TestHookTimeoutFormats
- WriteGuardTests.swift › hook timeout: nan and infinity are refused (400) and nothing is written → mutate TestHookTimeoutNonFinite
- WriteGuardTests.swift › undo after a hand edit, on a hook file the same entry created: the hook goes, the hand edit stays → mutate TestUndoHookFileCreatedBySameEntryAfterHandEdit
- ZstdStreamTests.swift › reads a file written by zlib.zstdCompressSync byte for byte → logs TestZstdSmallFromNode
- ZstdStreamTests.swift › reads a file written by the zstd command line tool (level 19) → logs TestZstdSmallFromCLI
- ZstdStreamTests.swift › concatenated frames read as one stream → logs TestZstdConcatenatedFrames
- ZstdStreamTests.swift › a 5.5 MB stream decodes to identical bytes, in several chunks → logs TestZstdLarge
- ZstdStreamTests.swift › a file cut inside a frame is reported as truncated → logs TestZstdTruncated
- ZstdStreamTests.swift › garbage is reported as corrupt without quoting its content → logs TestZstdCorruptDoesNotQuote
- ZstdStreamTests.swift › a missing file is cannotOpen → logs TestZstdMissingIsCannotOpen

Retired by disposition: ToolchainTests.swift › swift-testing discovers and runs a test (Swift test toolchain only).

Unmapped: none

## Acceptance map

| Requirement | Tasks |
| --- | --- |
| SV1, SV6 | P0.5, G1, G2 |
| SV2 | X1, X2 (signal only) |
| SV3 | PR.1 to PR.3, S.2 |
| SV4 | S.1 to S.8 |
| SV5 | P0.3, P0.4, G1.10, every `TestGolden*`, C1 |
| SV7, SV8 | P1, A1 to A6 |
| SV9, SV11 | R1 to R6, GH1 |
| SV10, SV16 | R5, WEB1 to WEB3 |
| SV12 | R1, P0.5, S.2 |
| SV13 | R2 |
| SV14 | GH2 |
| SV15 | R1 (no migration), R5 (release notes) |
| SV17 | R5 copy review (other products keep their names) |
| AC1 | A5 |
| AC2 | A1 |
| AC3 | R1, G1.6, the `SPACEVIBE_TEST` guard in every Go and Swift test |
| AC4 | G2.2, S.3, A2 |
| AC5 | PR.2 `no_net_deps`, A4 |
| AC6 | F1 |
| AC7 | R2 |
| AC10 | G0.1, G2.5, S.4 |

## Parallelism (all inside this repo, X1)

- Sequential, one session: P0.1 → P0.2 → P0.3 → P0.4 → R1 → P0.5.
- Then independent, safe in parallel sessions because their files do not overlap:
  - P1 (read only);
  - PR.1;
  - each G1.x (its own package directory);
  - G0.1 (`Tests/WinchCoreTests`);
  - S.1 (Swift UI; conflicts with other UI plans' sessions, see D-5);
  - R2 (plist and scripts; after R1).
- PR.2 after G1.6. G2.1 and G2.2 run in parallel; G2.3 → G2.4; G2.5 after G0.1; G2.6 after D-3.
- The S tasks run in the listed order: each cut-over shares `AppEnvironment` and the shot baseline.
- R3 → R4 → R5 → R6 after S.8. Then A1 to A5 in order, F1, the gates.

## Risks and unknowns (Hypothesis — unverified, with the deciding check)

| ID | Hypothesis | Deciding check |
| --- | --- | --- |
| H1 | `os/user` with `CGO_ENABLED=0` on darwin gives the password-database home even with `HOME` overridden. If it falls back to `$HOME`, the AC3 guard is void. | G1.6 test with `HOME=/tmp/x` on a darwin `CGO_ENABLED=0` build |
| H2 | TCC attributes a `~/Documents` read by the child core to the app, so the prompt names Winch and the grant is keyed to `dev.spacevibe.winch` | A3 |
| H3 | go-toml/v2 rejects at least one `rules-home/codex-*` config | G1.3 scratch run |
| H4 | The ported `resolvedPath` and Swift `realpath(3)` return the same case for mixed-case input on case-insensitive APFS | G1.6 vector built from a mixed-case path |
| H5 | klauspost's errors on truncated or corrupt frames map onto the CZstd outcomes ZstdStreamTests expects | G1.4 |
| H6 | A shell started by Go `os/exec` gets default SIGPIPE behavior and stays in Claude's process group | `scripts/test-statusline.sh` on the Go subcommand (G2.6) |
| H7 | After GH1, v0.1.0 copies follow GitHub's redirect to a feed signed with the new key; what Sparkle then shows is unknown | R2 local feed test |
| H8 | Notarization accepts a Go helper in `Contents/Helpers` built with hardened runtime | `release.sh --notarize` in REL1 (outward: uploads to Apple) |
| H9 | Claude Code keeps credentials outside `CLAUDE_CONFIG_DIR` (Keychain), which changes A1's sign-in step | the owner signs in during A1 setup |
| H10 | Reading NDJSON from a Swift `Pipe` keeps up with a full Activity report every 3 s | time `activity.subscribe` on the A1 home in S.3 |
| H11 | Go's ES6 float text equals JSON.stringify for every number in the goldens (the cost values in `activity.json`) | G1.10 canonical round trip of each golden |
| H12 | Each ICU regex keeps its behavior once ported to RE2 | per-pattern vectors in G1, G2.2, G2.4 |
| H13 | A trash move across volumes needs a copy fallback in Go | G2.3 injected EXDEV, plus one manual check with a project on an external volume |
| H14 | NFD file names reach code that sorts or compares names | G2.1 vector with an NFD skill name |
| H15 | On Windows, B6 path hashes, POSIX modes and `flock` do not apply | X2; out of scope beyond the gate |
| H16 | The Go helper's `vtool` minos differs from 15.0 without harm (only the app executable faces LaunchServices) | P0.5 vtool output, plus a launch on macOS 15 |

## Out of this plan, hand off

- `spacevibe-hub` session: build the Hub on `kyant.dev` and verify it before WEB2 (SV16); then retire `spacevibe-hub` (SV10).
- Workspace session (SV17, X1):
  - the workspace `AGENTS.md` map and `docs/CONTEXT.md`/`docs/ARCHITECTURE.md` lines for this repo;
  - renaming the local folder `winch-workspace/spacevibe-reins`;
  - the fate of Hub `/vote` (Postgres, Neon Auth);
  - the marketing strategy.
- The Agents and Tokens plans re-target their engine tasks to Go once D-5 is answered; their owners record it in those plans.

## Verification evidence

Checkout `main` at `a8bce31`, run 2026-11-08 on darwin/arm64, `go1.25.5`. Commands were run by the agent that wrote this section unless marked "reported".

- **Go, `SPACEVIBE_TEST` not exported:** `cd core && go test -count=1 ./...` gave 23 packages, 23 `ok`, 0 `FAIL`.
- **Go, `SPACEVIBE_TEST=1`:** the same command gave 23 `ok`, 0 `FAIL`. `go vet ./...` printed nothing.
- **Golden tests:** `go test -count=1 -run TestGolden -v ./...` printed 10 `--- PASS` lines: `TestGoldenActivityShared`, `TestGoldenActivityExtra`, `TestGoldenInventoryHookAndProjectIDs`, `TestGoldenMutateContentHashes`, `TestGoldenInventory`, `TestGoldenLimitsCanonicalReproducesFile`, `TestGoldenLimits`, `TestGoldenMutate`, `TestGoldenRules`, `TestGoldenUsage`. Logged canonical sha256 values:
  - inventory-sorted `d40cdf378159bcd9be01cffb342138d054603077f8911718b3f321b2dd157637`
  - usage (cold equals warm) `aa49dec365b68f1982249a18a03b012a2a33c609b50975a18533d6348e2b5119`
  - limits `111f4ca4a0ea3dd1a4ad402deee28b2c23d93a5db6049591eaf4d8d33fc296fc`
  - mutate-tree `0812d597ecacfeec05a16b7254e25fd2801deba266be5833dce0371be89b3219`
  - rules-view `fd3e19c482a3418ec2fcbdebd353267397ee97c762f7ddcefaf380edb44255a9`
  - activity shared `aee86d231ec37ebd269d5d385d85a5b1b0e05d565286030e9ee1af0db9ec7ecd`
  - activity extra `5bcbc5de26b3b6676b643a8e5bb9c4bd85a7aa43e0259fcfeb769b91eb6cfe34`
- **Contract:** `go test -count=1 -run TestContract -v ./cmd/winch | grep -c -- '--- PASS'` gave 33 (cases and subtests), 0 `--- FAIL`.
- **Freeze:** `(cd core/testdata/fixtures && shasum -a 256 -c --quiet SHA256SUMS)` printed nothing and exited 0.
- **Swift suite:** the working tree had other sessions' uncommitted `Sources/` edits and `scripts/test.sh` failed to compile there (`ShellModel.swift:54: type 'TabRegistry' has no member 'limitsID'`; not this task's change). The same script on a clean `git archive HEAD` copy in a scratch directory ended `Test run with 270 tests in 34 suites passed`, with the Go `ok` lines before it. N history: 546 before S.8, 242 after, 262 after U4 (commit message), 270 now.
- **Shots (reported, not re-run here):** the old and new paths' fixture shots were byte-identical per screen except the named noise recorded in the cut-over commits; the U4 commit records "switch-off shots pixel-identical".
- **Reviews (reported, not re-run here):** P1 ran three reviewers (`code-reviewer`, `security-reviewer`, `silent-failure-hunter`), all WARNING, 0 CRITICAL. The final two review passes and the second pass came back APPROVE or WARNING with 0 CRITICAL and 0 HIGH. Review findings 1-11 are in `7e56b5d`.
- **R6 rename report (W21).** `git grep -i -c <former name>` on 2026-11-08 gives 651 lines in 99 files, against the 1,520 lines in 275 files at `39ff3f5`: changed 869 lines and 176 files of 1,520 and 275. The count is taken on the working tree, which includes other sessions' uncommitted edits to `Sources/` and `Tests/`. By area: `docs/` 519 lines / 26 files, `core/` 57 / 37, `mocks/` 39 / 14, `scripts/` 13 / 6, `Sources/` 8 / 8, root `AGENTS.md` 8 / 1, `Tests/` 4 / 4, `Resources/Info.plist` 1, `GLOSSARY.md` 1, `.github/workflows/swift.yml` 1. `site/` has none. Every remaining hit belongs to one of these categories:
  - Superseded 2026-11-22: the owner lifted the skipped sites this report listed (dated records, frozen fixtures, provenance comments, mocks). What still holds the former name, and what retires each site, is in the [SV ledger](../specs/2026-11-07-core-port-and-spacevibe-identity-decisions.md#owner-answer-on-the-former-name-2026-11-22). False positives of a search stay: "reinstall", "requireInsideProject".
  - The v0.1.0 release text lives on GitHub, not in the repo (GH2).
  - Verify lines that do not hold literally: R3's `git grep -n -i <former name> -- Sources Tests Package.swift` and R4's `git grep -n -i <former name> -- scripts .github` are not empty; each hit is in the categories above. R5's `grep -ri <former name> site/out` was not run in this pass; `git grep -i <former name> -- site` is empty.
- **Docs gate:** see the command output reported with this change (`docs-compliance.sh` and `docs-anchors.sh`).

**Not verified:** A1 to A5 (real CLIs, Stop on live sessions, TCC, offline, AC1 timing); X2 on Windows hardware; the Linux CI run of `core.yml` (needs a push); AC7 and the H7 check (new Sparkle key); H8 notarization of the Go helper; H9 Claude credentials location; WEB1 to WEB3; F1 eye approval; macOS 15 launch for H16; the shots and review results above are reported, not reproduced.

## Handoff

- Progress, by phase (all committed on `main`, nothing pushed):
  - P0 and R1: `ca9dfef` (spec rewrite), `eaf7b05` (owner answers), `7ccf6d5` (Node oracle deleted), `01907e1` (fixtures moved, SHA256SUMS), `93ad7e7` (R1), `b019267` (Go scaffold). P1 findings recorded in `c582f4f`.
  - G0 and G1: `a3cad0f` (limits golden), `a55e52a` to `316e8a4` (leaf ports and golden harness).
  - PR: `3ce08eb` (PR.1), `97bee73` (PR.2), `15a030a` (PR.3, all 20 methods).
  - G2: `5df8c3e` (inventory, usage), `2a8107f` (activity), `033b92c` (mutate), `5c4efe4` (rules), `fdd50a3` (limits), `04ca6c9` (statusline). G-fix: see the status paragraph under the P1 findings. Review fixes: `7e56b5d`, `a8bce31`, `4ae030a`.
  - S: `c6079c2` (seam), `14a3064` (CoreClient), `da331b3` (X-lock), cut-overs `9c97706` (Activity), `2c19da4` (Limits), `1f2f2ec` and `7f15071` (Loadout), `f52168a` (Rules), `359eab0` (S.8, Swift engine deleted).
  - R: `86a83d0` (R2 partial), `d509feb` and `3d6867d` (R3), `c4a226b` (R4), `693f647`, `1cbcf9b` and `2ca0a73` (R5). R6 report is in Verification evidence.
  - X1: `7541db9` (workflow). The UI v5 track (U0 to U5) is a separate plan and also landed on `main`.
- Checkout: `main` at `a8bce31`, no push, no branch. Other sessions had uncommitted edits in `Sources/Winch` and `Tests/WinchTests` while this record was written (the working tree did not build); they are not part of this plan's commits. The `v0.1.0` tag exists.
- Next action (the owner's list):
  1. Done 2026-11-21: D-1 answered (`mxrsv/winch`) and GH1 run. Left for a workspace session: the local checkout folder name and the workspace `AGENTS.md` row.
  2. Create the Sparkle key pair for `dev.spacevibe.winch`, paste `SUPublicEDKey`, back it up, flip the two account constants; then the H7 check and AC7 (finish R2).
  3. Run A1 to A5 on the final identity build with both CLIs signed in; decide the Codex skills path from A1.
  4. Push so Linux CI can run `core.yml` (X1); run the Go tests on Windows hardware (X2).
  5. F1 eye approval, then the gates (REL1, GH2, WEB1 to WEB3).
- Blockers:

| Blocker | Blocks |
| --- | --- |
| Sparkle key pair (owner, writes the Keychain) | R2, AC7, H7, REL1 |
| A1 to A5 runtime checks: need the owner's machine and CLI logins | the release (SV7), A6, AC1, AC2, AC4, AC5, H2, H9 |
| X2 Windows hardware | X2 |
| Push approval | the Linux CI result of X1 |
| F1 eye approval | AC6, the end of the UI work |
| Gates REL1, GH2, WEB1 to WEB3 | publishing |

- Open owner decisions (each needs a spec or SV5 call; none is decided here):
  - The P1 "Owner" list above: Codex skills path, Secrets cell and `Write(path)` rules, usage "0 runs" hiding unreadable logs, undo of rule edits and `created`, trash pruning, statusline value over 100, "Push and deploy" rules, cancelled hooks, duplicate hook add, the stale Known-defect wording.
  - H14 NFC/NFD: matching Swift's canonical equivalence needs `golang.org/x/text`, or the owner accepts the gap (Go compares bytes).
  - G-fix.22 golden fix: the activity `costNote` quotes a model name from the logs.
  - Codex skills path `~/.agents/skills` against `$CODEX_HOME/skills`: A1 decides.
  - Secrets cell `Read(./.env)` anchoring and `Write(path)` rules: a `rules.json` golden fix.
  - Usage "never ran" hides unreadable logs: a `UsageResult` shape change.
  - Hook duplicate add (golden `add-hook-duplicate-command`): a golden fix.
  - `/api/auth` and `/vote` redirects in `site/vercel.json` go to `kyant.dev`; login may break. The Hub session decides before WEB2.
  - Copy changes not checked by eye, including the new Codex "not readable" sentence; F1 covers them.
- Taken over from the launch plan (record removed 2026-11-22, in git history) on 2026-11-20, when it was marked historical: its L6, L7 and L12 are R2 and REL1 here (steps in the [release runbook](../operations/release.md)), its L9 is A1 to A5, its L13 is WEB1 to WEB3. One item had no home: L8's licence. No `LICENSE` exists and `README.md` says none is chosen; the owner picks one before the repository is announced (GH1, REL1).
- Process incident: an agent amended another session's commit and then reset it back. The reflog was checked and is intact; no commit was lost. Agents must not amend or reset commits they did not make (W11).

/goal Deliver docs/plans/2026-11-07-go-core-and-spacevibe-identity.md: a Go core in core/ (D-7) that matches every frozen golden by canonical bytes and every ported Swift unit test, driven by the SwiftUI app only through CoreClient over JSON-RPC 2.0 on stdio with version refusal, protocol-only stdout and exit on EOF; WinchCore, CZstd and the Node oracle deleted; env, data folder, bundle id dev.spacevibe.winch and Sparkle key renamed, with the rename report naming every remaining "winch" site; S0.5, S0.4, S0.3, S8.1 and S8.2 (AC1, AC2, AC4, AC5) passed once on the Go core with the final identity, AC3, AC7 and AC10 green, and owner eye approval in F1; stop at decisions D-1 to D-7 and before every outward-facing gate (GitHub rename, v0.1.0 text, release, Vercel or DNS).
