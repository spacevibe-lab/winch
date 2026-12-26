# Winch

Winch is a local macOS app that shows what coding agents such as Claude Code and Codex are equipped with, what they are allowed to do, and what they did. Terms below follow decisions D39, D43 and D46 in the [identity decisions](docs/specs/2026-11-06-spacevibe-linear-identity-decisions.md) where PD2 and PD13 leave them standing, and PD2, PD6, PD9, PD12 and PD13 in the [product record rewrite](docs/specs/2026-12-14-product-rewrite.md).

## Language

### Parts of the app

**Core**:
The Go engine in `core/` (binary `winch`). Reads the agents' files, counts usage, watches sessions and makes every write. Names the engine only, never the whole app.
_Avoid_: backend, helper, daemon; engine in UI labels (docs may call the core "the engine")

**Shell**:
The Electron app in `app/`: the main process that starts and talks to the core, the preload bridge, and the renderer that draws what the core reports and asks it for changes. Holds no engine logic.
_Avoid_: frontend, client (the shell's `CoreConnection` is one class inside it)

### Agents and pages

**Agent**:
A coding tool Winch reads, such as Claude Code, Codex or Cursor CLI. Winch supports the ten of the [multi-CLI spec](docs/specs/2026-11-19-multi-cli.md) (MC4); today the core reads Claude Code and Codex. A product name that holds "CLI" (Cursor CLI, Antigravity CLI) keeps it (PD2).
_Avoid_: CLI as the general word, tool, provider; agent for a subagent

**Found**, **tracked**, **pinned**:
Found: Winch detected the agent on this Mac. Tracked: Winch reads its folders; only a found agent can be tracked. Pinned: one of at most five tracked agents, in the person's order, that the main pages show and count (PD2).

**Agents**:
The setup page that lists every agent and sets which are tracked and pinned. Skills, Subagents, Hooks and Rules are pages of their own. Names the page only, never an item.
_Avoid_: Loadout (old page name; it survives only in the core's wire methods `loadout.*`)

**Inbox**:
The home page: what changed or needs a decision, in job order (PD13).

**Usage page**:
Token and estimated cost history by day, model, agent and project (PD6). The usage of one item is its count in [Usage](#usage) below.

**Storage**:
The page that shows the disk space agents' session logs and caches take and moves old ones to the Trash, with Undo (PD12). The core's subsystem keeps the name `clean`.
_Avoid_: Clean (for the page)

**Clean up**:
The fourth job: find equipment that never ran and remove it (PD5, PD12).
_Avoid_: Storage (a page, not the job)

### Items

**Equipment**:
What an agent is equipped with: skills, subagents, hooks and MCP servers. Rules are permissions, not equipment.

**Skill**:
A reusable instruction bundle an agent can invoke.
_Avoid_: item, plugin

**Subagent**:
A delegated worker an agent can spawn, defined by its own file.
_Avoid_: agent

**Hook**:
A command an agent runs on a lifecycle event. Winch shows and writes hooks, never runs them.
_Avoid_: trigger, script

**MCP server**:
A server an agent starts or connects to for more tools, defined in the agent's configuration. Winch shows and writes MCP servers and never runs them; secret values in their environment are never shown, also when a server is copied to another agent (PD9).
_Avoid_: plugin, integration, connector

**Rule**:
One permission entry (allow, ask or deny) in an agent's settings.
_Avoid_: policy, permission (for the entry itself)

**Instructions**:
`CLAUDE.md` and `AGENTS.md` files.
_Avoid_: rules, prompt

**Scope**:
Whether an item is global (user-wide) or belongs to one project. A Rule has a third scope, local: the project's `.claude/settings.local.json`.
_Avoid_: level, location

### Usage

**Ran**:
An item that appears in the scanned local logs at least once, with its count.

**Never ran**:
An item that appears in no scanned log, those the agent has deleted since included. A state to act on, so it is not said while some logs could not be read: the item is then Unmeasurable. A newly added item carries a quiet note ("added recently") so a fresh install is not removed by mistake. D63 decided that this note replaces the separate `pending` state; the shell already shows it that way, while the core still reports such an item with the wire state `pending` and a reason ([inventory.md](docs/internals/inventory.md#usage-cell-states)).
_Avoid_: unused, dead, pending, not counted yet (in labels)

**Unmeasurable**:
Winch cannot know it from what the agent or model provides: Codex hooks, a session whose state is unreadable, a model with no price. Never shown as 0 or guessed.

**Missing**:
Not available to that agent: it cannot read the item from its own folder or from another agent's folder it loads (PD13). About installation, not usage.
_Avoid_: absent, not found

**Runs**:
How many times a hook fired. Used for hooks only.
_Avoid_: uses, executions

**Sessions**:
How many agent sessions used a skill or subagent. One session counts once however often it was used.
_Avoid_: runs (for skills and subagents)

**Estimated cost**:
Tokens priced at API-equivalent rates, not what a subscription charges. Always labelled as an estimate; a model with no price is unmeasurable.
_Avoid_: spend, bill

**Window**:
One usage-limit period of a subscription (for example 5-hour or weekly), shown as percentage left.
_Avoid_: quota, session (a session is an agent run)

### Activity

**Session**:
One run of an agent, from start to end. Activity lists the running ones; `Sessions` counts the ones that used an item.
_Avoid_: conversation, process (a process is what Stop signals)

**Session state**:
Running, waiting (for approval), idle, ended or unmeasurable. Waiting and a long tool run can look the same in an agent's log, which is why a state can be unmeasurable.
_Avoid_: status

**Stop**:
Ends a running session by signalling its process after the pid is re-checked. The one action on an agent with no Undo; it names the pid and the consequence first.
_Avoid_: kill, terminate (in labels)

### Changes

**Journal**:
Winch's record of every write to an agent's configuration, holding the old bytes as a restorable copy so the write can be undone. An entry and its copy are kept for 200 changes or 30 days, whichever ends first.
_Avoid_: history, log (a log is what an agent writes)

**Undo**:
Restores what one Journal entry replaced. Offered for 10 seconds in the toast after a write, and on that change in Settings › Changes for as long as the Journal keeps its entry, so also for a write from an earlier session. The core refuses some Undos after a later edit of the same file ([which](docs/internals/mutations.md#rules-that-are-easy-to-get-wrong)). Undoing an added Skill, Subagent or Hook from Settings asks first, because it takes away what was added as it is now. No key and no menu item undoes a write: Edit › Undo and `⌘Z` undo typing only.
_Avoid_: rollback, revert
