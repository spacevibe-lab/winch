# Winch

Register: product

Decisions behind this record: PD1 to PD13 in the [product record rewrite](docs/specs/2026-12-14-product-rewrite.md).

## Purpose
Winch is one local control panel for every coding agent on a Mac (PD1): what equipment each agent has (skills, subagents, hooks, MCP servers), what it is allowed to do (permission rules), what it did and how much of its usage limit is left. Every number comes from the agents' own files and session logs on the Mac. Where an agent does not record something, Winch says it cannot be measured instead of guessing.

## Agents
An agent is a coding tool Winch reads, such as Claude Code, Codex or Cursor CLI ([GLOSSARY.md](GLOSSARY.md)). Winch supports the ten agents of the [multi-CLI spec](docs/specs/2026-11-19-multi-cli.md) (MC4, PD2). An agent is found when Winch detects it on the Mac, tracked when Winch reads its folders, and pinned when it is one of at most five tracked agents, in the person's order, that the main pages show and count (PD2). A tracked agent that is not pinned appears only on the Agents page. An agent has an item when it can read it, from its own folder or from another agent's folder it also loads (PD13).

Today the core reads only Claude Code and Codex. The other eight come in the order of the multi-CLI spec.

## Users
A developer or vibe coder who uses two or more coding agents every day and installs skills, subagents, hooks and MCP servers from GitHub without knowing which ones ever run (PD3). Winch is open source; the owner is its first user and judges the interface by eye. Because other people install it, the first launch and every empty page must explain themselves.

They open the main window when there is a job (PD4): after installing something, when a session feels slow or noisy, or when tidying up. The daily glance at limits and running sessions belongs to the [session glance widget](docs/specs/2026-11-19-session-glance-widget.md), not to the main window.

## Jobs
In priority order; a higher job wins a conflict (PD5).

1. **Control.** Which hook fires on which event, which permission is open, which MCP server can reach what.
2. **Balance.** Keep the pinned agents equipped alike: see what one agent lacks and add it.
3. **Watch.** Usage limit left, sessions running, and the token and cost history.
4. **Clean up.** Find the skills, subagents, hooks and MCP servers that never ran, and remove them.

Pages by job: Control is Hooks, Rules and MCP servers; Balance is Skills and Subagents, with MCP servers; Watch is Limits, Usage (PD6) and Activity; Clean up is the never-ran view of each equipment page, plus Storage (old session logs and caches). Inbox, the home page, lists what changed or needs a decision, in job order. Agents is the setup page for found, tracked and pinned agents. This map and the Inbox order are PD13.

## Adding and removing
Equipment is added in three ways: copied from another agent, imported from a folder on the Mac, or installed from a GitHub link the person pastes. For a GitHub link the core downloads that repository or folder once over HTTPS, without git, and shows the files it will install, any bundled scripts and every hook command before it installs anything. Nothing runs. Every add and remove is one step with Undo (PD7, PD8).

Winch has no catalog: it never browses or searches GitHub (PD13).

## Voice
Neutral (PD10). Winch reports facts and figures and leaves the decision to the person. It names what never ran and what cannot be measured, without advice and without alarm. Example lines: "9 of 34 skills never ran", "acme-api allows any curl command without asking".

## Principles
- **Usage is evidence.** An item ran or never ran. A fresh install carries the note "added recently" instead of a state. What an agent does not log is unmeasurable, never zero ([Never ran](GLOSSARY.md#usage)).
- **Cost is an estimate** at API-equivalent rates and says so. A model with no price is unmeasurable, never 0.
- **Nothing is executed.** A hook, a bundled script or an MCP server command is shown and written, never run by Winch.
- **Fixes appear on demand.** A row reports state. Its fix (Remove, Copy, Change to Ask) shows when the person hovers or clicks that row, never as a standing call to action (PD11). Every write has Undo. Stop in Activity is the one write without Undo, and its confirmation names the pid and the consequence.
- **One word, one meaning.** Terms are fixed in [GLOSSARY.md](GLOSSARY.md); never a generic "item" in a label.
- **Colour, one meaning** (FE-C2, FE-C4). Green, amber and red are only for state: fine, needs attention, danger. Agent identity colours and the blue accent use other hue families.
- **One primary datum per card.** It is 20px and answers the card's question. Everything else is 13px or smaller. A number shows once, where it answers a question. Comparisons are read on bars (D56, D61, D71).
- The owner's front-end rules apply (`~/.claude/rules/frontend.md`, skill `kyant-ui-rules`). Where they differ from this file or the [design language](docs/DESIGN-LANGUAGE.md), this repository wins.

## Anti-references
Generic AI dashboards, neon on black, gradients, decorative card grids of icon, title and text (a tile that carries live data and its actions is not one, D56), marketplace storefronts, terminal costumes, settings-page sprawl.

## Boundaries
- **Writes.** Winch writes only skills, subagents, hooks, MCP servers, Claude Code's permission rules and its status line entry, plus its own data folder (PD9; [where each write lands](docs/internals/mutations.md#where-each-write-lands)). Each write to agent configuration keeps a restorable copy. Model settings, `CLAUDE.md` and `AGENTS.md` are never written (PD13). Plugin-owned items and managed settings are read-only.
- **Storage** (PD12) is the one write outside agent configuration (CL2). It moves old session logs and allowlisted caches to the macOS Trash, never while that agent's sessions hold them, and Undo moves them back ([what moves where](docs/internals/clean.md#what-moves-where)). Nothing is deleted.
- **Secrets.** Secret values in settings and MCP server environments are never shown in the UI or logged. A copied MCP server carries its environment to the other agent without displaying it. In the commands Winch shows, recognisable credentials are masked.
- **Network.** Winch opens no listener. It makes two kinds of request only: the update check and download from the GitHub releases (once a day, can be turned off in Settings, and in the Winch menu until that page is built, installing takes a click), and the download of a GitHub link the person pasted (PD8). No account, no telemetry, no analytics. Everything else works offline.
- **Access.** Keyboard navigation, visible focus, WCAG AA, reduced motion.

## Distribution
Public page and downloads: `winch.spacevibe.dev`, built in `site/`. Winch is a macOS desktop app in Electron over the Go core; Windows and Linux follow (EL4 in the [Electron shell spec](docs/specs/2026-12-12-electron-shell.md)). The app updates itself from the GitHub releases of this repository ([updates.md](docs/internals/updates.md)); no release exists yet. No user data passes through the site.
