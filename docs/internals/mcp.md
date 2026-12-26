# MCP servers

Which MCP servers Claude Code and Codex have, what each agent does with them, and the writes that copy, remove and switch them. Decisions: MS1 to MS4 in the [equipment pages spec](../specs/2026-12-22-equipment-pages.md#decisions). Winch reads and writes definitions; it never starts a server, connects to one or signs in to one (S-R4, S-R5).

Code: [`core/internal/mcp`](../../core/internal/mcp) (read, show, convert, rows), [`core/internal/mutate/mcp.go`](../../core/internal/mutate/mcp.go) (writes and Undo), [`core/internal/toml/edit.go`](../../core/internal/toml/edit.go) (the splice editor), [`core/internal/usage/mcp.go`](../../core/internal/usage/mcp.go) (last used). Wire: [core-protocol.md](core-protocol.md#methods).

## Where servers come from

| Source | File | Copy | Remove | Switch |
| --- | --- | --- | --- | --- |
| `user`, Claude Code | `mcpServers` of `~/.claude.json` (`roots.ClaudeState`) | to Codex | yes | per project |
| `user`, Codex | `[mcp_servers.<name>]` of `config.toml` | to Claude Code | yes | everywhere (`enabled`) |
| `local` | `projects.<dir>.mcpServers` of `~/.claude.json` | no | yes | in its project |
| `shared` | `<dir>/.mcp.json` | no | no | no |
| `plugin` | an enabled plugin's `.mcp.json`, then `mcpServers` of its `plugin.json` (a later name replaces an earlier one) | no | no | per project |

The user servers of both agents with one name are one row; every other source is a row of its own. Codex's project servers and managed settings of either agent are not read.

## Rules that are easy to get wrong

- **A definition with its secrets stays in the core.** `mcp.Entry.Raw` is the definition as the file holds it, for the writes only. What leaves is `Definition`, built by `definition()`: env and header values are never on it, only their names. A secret can have any shape, so nothing is masked by guessing: [show.go](../../core/internal/mcp/show.go) shows only what is harmless by where it stands (the program, then the package, image, module or script it runs; the host and a path of well-known words) and counts the rest (`hiddenArgs`, `urlHidden`). An unknown flag ends what is shown, because its value could be the next word. When `command` holds a whole command line, only its program shows. The owner chose this on 2026-12-24 over masking known shapes, which let a new one through in each review. Where a definition names a variable, header or setting, only text that can be such a name is shown. Two definitions can differ in a hidden part only, so the core compares them (`Row.Differs`), never the shell. A rule can hold a credential too: servers are matched on its raw text, and `shownRules` masks what leaves, as the Rules page does.
- **A shared server runs only after an approval, and a repository cannot approve itself.** `approvals.of`: a name in `disabledMcpjsonServers` of any settings file is Rejected; the project's own files count as an approval only when its folder, or one above it, has `hasTrustDialogAccepted`; otherwise it is Waiting. When one of those files cannot be read the state is Unknown.
- **Claude Code does not load every definition it holds.** `skipped`: a `url` with no `type`, a name it keeps for itself (`workspace`, `computer-use`, …), an unknown type. A plugin's server with the same endpoint as a person's own server is not connected either, except where that one is off; with a project's own server it is replaced there.
- **`settings.local.json` lives at the repository's root.** For a folder inside a repository, or a linked worktree, Claude Code reads the one at the main checkout's root, so an approval and a permission rule there count in it (`LocalSettingsRoot`).
- **What runs without asking is a match of patterns.** `rulesOf`: deny and ask rules may be patterns over tool and server names and beat an allow rule whatever its file; a project's committed allow rule counts only in a trusted folder. `McpRows.rulesRead`, `claudeRead` and `codexRead` are false when a file could not be read, and the page then claims no "none" and no exact count.
- **Unreadable is not empty.** When `~/.claude.json` or `config.toml` cannot be used, a server that agent does not show is `unknown`, not `missing`, a problem line says so, and no copy into it is made.
- **`disabledMcpServers` holds names, not ids.** A plugin's server is `plugin:<plugin>:<server>` there. A user name in it also turns off a shared or local server of that name in that project.
- **A copy refuses what the other agent would run differently.** [convert.go](../../core/internal/mcp/convert.go): Codex expands no `${NAME}`, so a definition with one is refused unless it is exactly a header's or variable's whole value, which becomes `env_http_headers`, `bearer_token_env_var` or `env_vars`; the other way, literal `${` text is refused, because Claude Code would expand it. A setting without which the server still works is dropped and named (`drops`).
- **Last used is a match of tool names, so it can be ambiguous.** Both agents replace characters of a server's name in tool names. When two servers fit, two loaded Claude Code servers of one name included, or when Codex rewrote the name, the cell is `unmeasurable`, never "Never ran" ([usage.md](usage.md)). So is a server with no use found while some of that agent's logs could not be read (`partial`).
- **A missing script is only said of absolute script paths.** `npx`, `uvx`, a relative path or a `${…}` cannot be checked, so they are never reported missing.
- **Claude Code rewrites `~/.claude.json` all the time.** An exact Undo therefore rarely fits after a while: `undoMCP` first tries to put the old bytes back, then reverses only its own change, and refuses when that server, or Codex's `enabled`, changed since. Claude Code's switch is only a name in a list: an Undo sets it back to what it was before that click, whatever later clicks did. A removed definition comes from the saved copy of the file; the journal holds no value of it. Every write holds Claude Code's own lock on the file ([mutations.md](mutations.md#rules-that-are-easy-to-get-wrong)), so neither writes over the other; still, a running session can write its older copy of the file back.
- **A crash in the middle of a removal from both agents can leave half of it.** Each file is replaced whole, so a core killed between them has removed the server from the first agent only. The history then has an entry for that half, and its Undo brings the server back ([mutations.md](mutations.md#rules-that-are-easy-to-get-wrong)).
- **The last agent asks first, also when the list is old.** The files change outside Winch, so the page sends the agents it showed as keeping the server (`expect.stillHave`), and the core compares them under its lock, and once more when it has Claude Code's lock on `~/.claude.json`, which it can have waited for. When they differ it removes nothing, and the page reads the list again. A definition replaced under the same name is not noticed; Undo brings it back.
- **Undo of a copy never takes the last one.** Undo has no dialog to ask in, so the core refuses with 409 and changes nothing when the agent that got the copy is the only one that still has the server, or when a file that cannot be read (over the read limit, say) leaves that open. It checks after the wait for Claude Code's lock. Remove is the way to take the last copy out. A copy that is already gone, and the rollback of a copy that failed, are not refused.
- **A copy of `~/.claude.json` in Winch's trash holds everything that file holds**, account data included (0600, swept with the journal).

## Verification

`cd core && SPACEVIBE_TEST=1 go test -count=1 ./internal/mcp ./internal/toml ./internal/mutate` and `cd app && npm run build && npx playwright test mcp`.
