# Internals

Reference pages for the engine (the Go core) and the shell's link to it: where each subsystem's facts come from, how a request runs, and what the code does not show. Start with [overview.md](overview.md); then read the page for the code you touch and skip the rest. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

| Subsystem | Page | Source |
| --- | --- | --- |
| Shell and core split, data flow, fixtures and goldens, Swift-to-Go traps | [overview.md](overview.md) | `core/`, `app/` |
| Stdio protocol between the shell and the core: framing, lifecycle, errors, every method and its JSON, and the Electron client's rules | [core-protocol.md](core-protocol.md) | `core/internal/rpc`, `core/internal/goldentest`, `app/src/main/core` |
| Skills, subagents and hooks installed for both CLIs, and their usage cells | [inventory.md](inventory.md) | `core/internal/inventory`, `core/internal/roots`, `core/internal/hashes` |
| Usage scan: which skills, subagents and hooks ran, the scan cache, and the price table behind cost estimates | [usage.md](usage.md) | `core/internal/usage`, `core/internal/logs`, `core/internal/pricing` |
| Token history: the ledger that outlives the logs, and what the tokens cost by day, project and model | [tokens.md](tokens.md) | `core/internal/tokens` |
| Limits: how much of each usage Window is left per CLI, and the status-line capture that records Claude Code's | [limits.md](limits.md) | `core/internal/limits`, `core/internal/statusline` |
| Mutations: every write to a CLI's configuration, the journal, Undo, restorable copies, the write lock, and the JSON and TOML handling writes depend on | [mutations.md](mutations.md) | `core/internal/mutate`, `core/internal/fsx`, `core/internal/ojson`, `core/internal/toml`, `core/internal/findings` (the Keep list, journaled like a config edit) |
| Activity: sessions running now, their titles, failed commands and open tool calls, and Stop | [activity.md](activity.md) | `core/internal/activity`, `core/internal/proc`, `core/internal/textjs`, `core/internal/redact` |
| Rules: the permission entries of Claude Code's settings, the capability grid, and the read-only summary of Codex permissions | [rules.md](rules.md) | `core/internal/rules` |
| MCP servers of both CLIs: where they are defined, approval, what is hidden, the copy between the two formats | [mcp.md](mcp.md) | `core/internal/mcp`, `core/internal/mutate/mcp.go` |
| Clean: session logs by age, the cache allowlist and its evidence, the move to the macOS Trash, its Undo, and the usage archive that keeps a moved log's counts | [clean.md](clean.md) | `core/internal/clean`, `core/internal/mutate` (system-trash), `core/internal/usage` (archive) |
| Shell data flow: main process, preload bridge and renderer, how a call and a notification travel | [shell-data-flow.md](shell-data-flow.md) | `app/src` |

A new subsystem gets its page and its row in this table in the same change.

Packages with no page of their own: `core/cmd/winch` (the entry point; its methods are in [core-protocol.md](core-protocol.md)), [`cliregistry`](../../core/internal/cliregistry/registry.go) (the CLI ids, their fixed order and what each supports; `clis.registry` in [core-protocol.md](core-protocol.md), its cells in [inventory.md](inventory.md#cli-cells)), [`config`](../../core/internal/config/config.go) (the only place the core reads the environment), [`cliswitch`](../../core/internal/cliswitch/switch.go) (the agents a person turned off; `clis.setOn` in [core-protocol.md](core-protocol.md)), [`detect`](../../core/internal/detect/detect.go) (which agents are on this Mac; `found` in [core-protocol.md](core-protocol.md)), [`coreerr`](../../core/internal/coreerr/coreerr.go) (errors whose message is safe to show, see [core-protocol.md](core-protocol.md)) and [`identity`](../../core/internal/identity/identity.go) (the product's names, one constant each).

## Maintain a page

Update the owning page in the same change when a documented responsibility, interface, state transition, runtime path, compatibility rule or failure behavior changes. A refactor that keeps the contract needs no prose change.

Keep each fact in one page and link to it from elsewhere. Link to files and named symbols; do not copy implementation. Explain what a signature does not: meaning, constraints, traps. A page holds no file-by-file table and no list of test files, only the one command that runs its tests. Document current behavior only: planned changes, task ids of a plan and the history of how the code got here stay in specs, plans and git.
