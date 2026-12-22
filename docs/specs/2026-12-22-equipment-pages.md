# Equipment pages: the new look, Skills, Subagents, Hooks, Rules and MCP servers

Started: 2026-12-22 · Owner: mxrsv · Repo: this one · Linear project: Winch
Status: active. See `## Status` at the end.
Parent: [Electron shell spec](2026-12-12-electron-shell.md). This spec replaces its EL-R5 page order and, for the look, its EL-R4 target (the dark mock of 2026-12-05).

## Goal

Winch's Electron app shows the five equipment pages of the approved page mocks with the core's real data, so a person can see what each agent has and change it with Undo.

## Decisions

The mocks are HTML files with PNG renders in the owner's scratch folder `~/scratch/winch-stitch-2026-12-14/`, outside git: `skills-b/`, `subagents-b/`, `hooks-b/`, `rules-b/`, `mcp-b/`. Where the app and a mock differ, the mock wins.

| Id | Decision | Owner's words |
| --- | --- | --- |
| EP1 | The look of the approved page mocks replaces the dark mock set of 2026-12-05 as the app's target (its mock D51, PT1). On 2026-12-15 the owner had tied this to all main pages being approved; on 2026-12-22, told that Limits, Usage, Activity, Storage and Agents are not approved and Inbox needs a redraw, the owner had the app moved now. | "Stitch thay D51" (2026-12-15); "ok làm cả 3 việc đi, bắt đầu từ Linear" (2026-12-22) |
| EP2 | Build order: Skills and Subagents, then Hooks and Rules, then the other pages by job (PD5). | "Skills, Subagents trước" (2026-12-15) |
| EP3 | The UI is built now on what the core reads (Claude Code and Codex), laid out for five pinned agents; the core learns more agents in parallel; the first release waits until five agents are read. | "Song song, release chờ 5" (2026-12-15) |
| SF1 | Sidebar grouped by job: Inbox alone at the top; Control: Hooks, Rules, MCP servers; Balance: Skills, Subagents; Watch: Limits, Usage, Activity; Clean up: Storage; Setup: Agents; Settings at the foot with "Logs scanned N min ago". The breadcrumb starts with the group name ("Balance / Skills"). MCP servers serves both Control and Balance (PD13) and is listed once, under Control. | "B" (2026-12-16, to: sidebar A by kind or B by job) |
| SB1 | Skills is a list, not a matrix: one row per skill, a strip of the pinned agents' tiles on the row, usage per agent in a right detail panel. Replaces option A (matrix). | "ok chốt list B cho trang Skills" |
| AT1 | One shared agent-logo control for the whole app: a click on a lit logo takes the item from that agent, a click on a dashed one adds it, and each offers Undo. Replaces SB1's tile, which could only copy. | "bây giờ phải sửa phần component này cho toàn bộ app, phần này sẽ phải đều toggle tắt bật được" (2026-12-22) |
| AT2 | Each logo has its agent's own colour: Claude Code clay orange (#D97757), Codex white. A missing agent's logo is grey. | "các logo agent phải giữ đúng màu chính nó, ví dụ claude màu chuẩn của nó là màu cam"; "chọn B" (2026-12-22, to a picture of A dimmed colour, B grey) |
| AT3 | "Off" acts at once, with Undo (PD7). Two cases ask first in the Remove dialog, with the agents that lose the item ticked: the last agent that has it, and a file another agent reads too. This replaces the older D53 rule "the last lit logo is not toggleable". | Proposed as items 1 to 3 of six ("ok to all six, or name the number to change"); the owner changed only the colour ("chọn B") |
| AT4 | Plugin and project items cannot be switched: the logo keeps its colour but has no frame, the row has its lock, and the pointer shows why. The slot stays empty where Winch does not read the agent's project folders. | item 4, same reply |
| AT5 | The core first learns that a link can lead through another agent's link, so a removal never leaves that agent with a broken one. | item 6, same reply |
| SB2 | The usage column is one line, "Last used": `Today`, `Yesterday`, `N days ago`, `Never ran`, `Added recently`, quiet text, no dot, no bar, no summed sessions. The core keeps a day (`NameUsage.Last`), not a time. The page subtitle names the log window ("since <oldest day>"), not "last 30 days". | "A" (to: keep the column, one line, Last used) |
| SA1 | Copying a subagent between Claude Code and Codex keeps converting the file (`.md` ↔ `.toml`, as `agentText` in `core/internal/mutate/text.go` does today): an exception to MC-R8 ("The app never converts formats"), limited to this pair. The Copy line names what the copy keeps (name, description, instructions) and that other fields are dropped. For every other agent MC-R8 stands. | "giữ convert giữa Claude Code và Codex" |
| SA2 | The Subagents page is approved as drawn in `subagents-b.html` / `subagents-b-closed.html`: the SB1/SB2 list pattern; a strip of only the pinned agents whose subagents the core reads (Claude Code, Codex); a legend line "OpenCode, Cursor CLI and Antigravity CLI: subagents not read"; lock icon for read-only (plugin or project) rows, which get no Copy and no Remove; a project row's Codex slot left blank (Codex project folders are not read) and not counted as missing; panel Copy line with what the copy keeps and drops; tooltip "Copy to Claude Code · some fields are dropped". | "ok duyệt Subagents, đưa lên Stitch đi" |
| HK1 | The Hooks page is approved as drawn in `hooks-b.html`, `hooks-b-closed.html` and `hooks-b-dead.html`: the SB1/SB2/SA2 list pattern under sidebar SF1 (Control / Hooks); rows grouped by event in lifecycle order with a header and count per event; short name = file name of the first script, else the masked command; matcher as a small chip; "Last run" column (day, "Never ran", "Added recently", "Unmeasurable"); amber text on the second line only for "N errors in 7 days" and "script missing"; headline counts measured hooks only ("2 of 12 measured hooks had errors in the last 7 days"), subtitle "Codex hooks are unmeasurable"; chips Errors, Script missing, Never ran, Ran, Added recently, Unmeasurable, Event ▾; strip Claude Code and Codex, no "+" on Codex tiles (copies go only into Claude Code), an empty slot where the agent has no such event or Winch does not read the file; panel with Event, Command, a 7-day runs-and-errors chart and per-agent runs; the "Script missing" filter shows "The scripts of N hooks are missing." with `Remove N hooks…` and Undo (`loadout.removeDeadHooks`). | "approve" |
| RL1 | The Rules page is approved as drawn in `rules-b.html` (rule `Read(*)` selected), `rules-b-file.html` (Global file selected, capability panel with the Read files cell open) and `rules-b-closed.html`: the SB1/SB2/SA2/HK1 list pattern under sidebar SF1 (Control / Rules), with no agent strip, no Pinned agents, no "Last used" column and no "Missing in X" chip (only Claude Code has a rule list; rules have no usage). Header "Filter rules" and "Add Rule". Headline "3 rules in 2 files allow a whole tool without asking", subtitle "Claude Code permission rules in 4 files · each file is read on its own, never merged". Chips All, "Whole tool, no prompt N" (amber dot), Allow, Ask, Deny, File ▾; legend "OpenCode, Cursor CLI and Antigravity CLI: rules not read". The list is grouped by file, never merged: each file a section with name, path, rule count and "Capabilities ›"; each rule in mono with its primary capability on line 2, amber "whole tool, no prompt" only on wide allows (core `wide`); verdict column; hovering an Allow row shows "Change to Ask" beside the verdict. A read-only Codex card below the list (lock icon): Approval, Sandbox, Network ("not set" when null), Trusted projects, Command rules "N allow · N prompt · N forbidden"; patterns are never shown. Rule panel: File, Covers (all capabilities + "whole tool"), Verdict Allow/Ask/Deny, amber "Whole tool, no prompt.", the one-file caveat, Remove… with "You can undo this." File panel: six capabilities (Read files, Edit files, Run commands, Network, Push and deploy, Secrets (.env)), each Allow / Ask / Deny / No rule as a button that opens a popover with a verdict choice and the core's preview (Replaces, Writes, Result, "Also changes" for a sibling cell whose state changes) and "Set to …"; a Mixed cell has no button and shows "Has rules for specific paths or commands here; edit the individual rules"; caption "Setting a capability replaces only the rules that cover all of it; path and command rules stay."; the one-file caveat once. | "1" (approve and upload to Stitch as a new screen) |
| MS1 | Copying an MCP server between Claude Code and Codex converts its format (`~/.claude.json` or `.mcp.json` JSON to `~/.codex/config.toml` TOML and back). PD9's copy is an exception to MC-R8 for this pair, as SA1 is for subagents. A copy keeps the URL and headers (remote) or the command, arguments and environment (local); env and header values travel without being shown; a copy into Claude Code drops Codex-only settings (enabled or disabled tools, timeouts); a header read from an environment variable stays one in Codex (`env_http_headers`); a server that signs in with OAuth asks for sign-in again; an SSE server is not copied to Codex (Codex has stdio and streamable HTTP only). Plugin and shared project servers are not copied. | "Theo 3 khuyến nghị (Recommended)" (recommendation 1) |
| MS2 | Winch reads and writes Claude Code's per-project `disabledMcpServers` in `~/.claude.json` to turn a user or plugin server on or off in one project; Claude Code has no global off. Codex's switch writes `enabled = false` in `[mcp_servers.<name>]`. This widens the older agents spec line "Only `mcpServers` keys are read into the app" by this one key. | same (recommendation 2) |
| MS3 | Winch does not approve a server from a project's shared `.mcp.json`. It shows "waiting for approval" and Claude Code asks on its own the next time the project opens. | same (recommendation 3) |
| MS4 | The MCP servers page is approved as drawn in `mcp-b.html` (server `linear` selected, hover on exa's Claude Code tile) and `mcp-b-closed.html`, in the SB1/SB2/SA2/HK1/RL1 list pattern under sidebar SF1 (Control / MCP servers). Headline "1 of 12 MCP servers runs a tool without asking in acme-api"; subtitle "Claude Code rules · 5 remote, 7 local · env and header values hidden · usage since Nov 14". Chips All, Runs without asking, Remote, Script missing (amber dot), Turned off somewhere, Never ran, Missing in Codex ▾. Strip Claude Code and Codex; tile states on (filled), turned off (solid outline), waiting for approval (solid outline + clock badge), missing (dashed), empty slot where Winch does not read the file (Codex project servers); lock = "plugin or shared project: no Copy or Remove"; legend line "OpenCode, Cursor CLI and Antigravity CLI: MCP servers not read". Row line 2 replaces the description: plugin or project, amber "script missing" or "waiting for approval", Remote (SSE) + host or Local + command in mono, "N hidden value(s)", "off in <project>". Last used from both agents' logs (Claude Code `mcp__<server>__<tool>`; Codex `function_call` with `namespace` `mcp__<server>…`, per `codex-rs/protocol/src/models.rs`). Hover on a missing tile shows "+" and "Copy to <agent> · carries N hidden value(s), not shown". Panel: transport and URL (query values and key-like path segments masked); "Hidden values" with key names and "Hidden"; Agents with Claude Code's file and scope, "On in every project except <projects>", one switch per exception and "Turn off in a project…", a shared project server's "Approved in <project>", Codex's file, Last used and switch, or Missing with Copy and its keep/carry/drop line; "Runs without asking in Claude Code" with each allow rule naming the server, its file, "Rules ›" and "No other Claude Code rule in the files read names this server."; Remove… with "You can undo this." (not on plugin or shared project servers). | same ("duyệt trang") |

"Winch reads" in a decision that names OpenCode, Cursor CLI or Antigravity CLI describes the mock's sample; the app shows only agents the core reads.

## Requirements

- **EP-R1. Frame.** Colours, type, radii and control sizes come from the mocks and live in [`globals.css`](../../app/src/renderer/src/styles/globals.css) and the shared components; the sidebar and breadcrumb follow SF1. A control that does nothing yet (search, the Inbox count, "Logs scanned") is not drawn until it works.
- **EP-R2. Pages.** Each page follows its decision above. States the mocks do not draw (empty, scanning, unreadable folder, read-only row, refused write) are built from the same blocks and shown to the owner by name.
- **EP-R3. Writes.** Every write goes through the core's journal and answers with one toast that offers Undo.

## Inferred, not decided

| Line | Source |
| --- | --- |
| Paths and commands use the system monospace font, not the mocks' JetBrains Mono, because Inter is the only bundled typeface. | AGENTS.md |
| Skills: a project skill leaves an agent's slot blank, and is not counted as missing, where Winch does not read that agent's project folders; plugin and project skills carry a lock and offer no Copy or Remove. The Skills mock drew them as missing with a Copy, which the core refuses. | SA2, `loadout.copyTo` |
| Skills: "Pinned agents" is not drawn as a control yet: the core reads two agents and nothing can be pinned. Every agent on the Mac shows. | EP-R1 |
| Skills: the broken-link tile is not drawn, because the core does not report one. | EP-R1 |
| Skills: Remove opens a dialog that asks which agents lose the skill, with nothing ticked when there is more than one, and lists every path that goes. Agents that read one shared file are ticked together. | RD-R11, MC10 |
| The logo turns into "+" or "−" under the pointer, and the second click of a double click does nothing. | agent's choice |
| A removal that also takes another skill, because it is a link into this one, asks first, like AT3's two cases. A click is refused when the files changed since the list was read. | AT3, AT5 |
| Hooks and MCP servers decide what a click means there (HK1: no copy into Codex; MS2, MS4: turned off is a state of its own) when their pages are built. | HK1, MS2, MS4 |
| Skills: the headline counts global skills only, because a project's skill cannot be in every agent. | agent's choice |
| Skills: Undo is offered for 10 seconds, and offered again when it fails. | agent's choice |
| Skills: a copy the core would refuse (a folder name it cannot write, or one already taken) is not offered, and the panel says why. | `loadout.copyTo` |
| Skills: both sortable headers sort on click; a folder that could not be read shows "?" on its tile and a line above the list. | agent's choice |
| Subagents: the headline counts every subagent, a project's too, and names the two agents, as the mock draws it; Skills counts global skills only. | SA2 |
| Subagents: the legend line of agents "not read", "Pinned agents" and "Add Subagent" are not drawn: the core knows no agent whose subagents it does not read, nothing can be pinned and nothing can be added yet. | EP-R1, the line under the decisions |
| Subagents: the panel's Copy line names tools and model as dropped fields toward Codex (the mock), and model and sandbox mode toward Claude Code, which the mock does not draw. | SA1, `codex-rs/agent-roles` |
| Subagents: a subagent with no description offers no Copy, because Codex ignores a file with a blank one; the core itself would write it. A subagent with no instructions, or a file over 1 MiB, is refused by the core on click and the toast says why. | `codex-rs/agent-roles/src/agent_role_config.rs`, `agentPlan` |
| Subagents: toasts, errors and problem lines say "subagent" where the core says "agent". | [GLOSSARY.md](../../GLOSSARY.md), SV5 |
| Subagents: a copy keeps the whole description and instructions the file holds: wrapped descriptions and escaped or one-line TOML instructions are read in full, which the core did not do before. | SA1, found by `build-review` |
| Both pages: with nothing to list and a problem to report, the title says "No skills found" or "No subagents found", because the problem may be about the other kind. | agent's choice |
| Inbox is built after the pages it summarizes. | agent's choice, 2026-12-15 |
| MCP servers comes last of the five, because the core reads no MCP server yet. | agent's choice |

## Out of scope

- Installing equipment from GitHub or a folder (PD8): the core has no method for it, so "Add Skill" is not drawn yet.
- Limits, Usage, Activity, Storage, Agents, Inbox and Settings: their mocks are not approved in this look.

## Acceptance criteria

1. `scripts/test.sh` passes.
2. For each page, a shot on the synthetic home matches its mock in structure, order, type and colour.
3. Every write on a page is undone by its toast, checked by a test on a synthetic home.
4. The owner approves each built page by eye.

## Build order

| Step | Linear |
| --- | --- |
| Frame: colours, sidebar, breadcrumb (EP-R1) | MXR-216 |
| Skills | MXR-217 |
| Subagents | MXR-218 |
| Hooks | MXR-219 |
| Rules | MXR-220 |
| MCP servers, core and page | MXR-221 |

## Status

- 2026-12-22: spec written with the frame (MXR-216), branch `feat/stitch-frame`. Merged as PR #21.
- 2026-12-22: Skills (MXR-217), branch `feat/skills-page`: list, filters, sorting, copy, remove and Undo on the core's data; end-to-end tests check the files on disk, and `removal-plan.test.ts` holds the Remove dialog to the core's answers on 11 shared, linked and doubled layouts. `build-review` ran and its confirmed findings are fixed, except one: when one of an agent's two skills folders cannot be read, the dialog can say the agent loses a skill whose copy there stays (MXR-237). Open: the owner's eye. Next: Subagents (MXR-218).
- 2026-12-22: the agent-logo control (MXR-229, AT1 to AT5), branch `feat/agent-toggle`: `AgentToggle` in the list and the panel, agent colours, and the core's link fix. Open, for the owner: Undo is offered for 10 seconds and no page lists earlier changes, which matters more now that one click removes. `build-review` ran three rounds; its confirmed findings are fixed except these, all with Undo: "off" then "on" copies the other agent's version, not the one that was there; when another agent's item stands on this agent's copy, that agent's own separate copy goes too, after the dialog lists it; more than three toasts hide the oldest Undo; no Undo is offered when the core dies during a write; a skill that is itself a known project cannot be removed.
- 2026-12-22: Subagents (MXR-218), branch `feat/subagents-page`: the Skills page became one shared page for both kinds; copy both ways, remove and Undo are checked on disk by `subagents.spec.ts`, and `removal-plan.test.ts` compares the Remove dialog with the core on 12 subagent layouts too. `build-review` ran; what it confirmed in this page's scope is fixed. Confirmed and left open, all older than this page: (1) the core lists `.md` files in the Codex folder, `.toml` files in the Claude Code folder and files without a name or description as subagents an agent has, though that agent ignores them; (2) subagents in subfolders are not listed, though both agents read them; (3) a subagent cannot be removed while a plugin has one of the same name. Merged with the agent-logo control (AT1 to AT5): turning a subagent off and on again copies the other agent's version, so the fields a copy drops are gone unless the removal is undone. Open: the owner's eye. Next: Hooks (MXR-219).
