# Winch

[![core](https://github.com/spacevibe-lab/winch/actions/workflows/core.yml/badge.svg)](https://github.com/spacevibe-lab/winch/actions/workflows/core.yml)
[![License: GPL-3.0-only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)
[![macOS 13+](https://img.shields.io/badge/macOS-13+-black?logo=apple)](#build-from-source)

A macOS desktop app that shows and edits what your coding agents are equipped with: every skill, subagent, hook, MCP server and permission rule, joined to how often each one actually ran according to local logs. It answers what a pile of installed extras never tells you: which hook fires on which event and which permission is open, what one agent has and another lacks, how much usage is left, and what never ran. Today it reads Claude Code and Codex; eight more agents are planned ([multi-CLI spec](docs/specs/2026-11-19-multi-cli.md)). The full product record is [PRODUCT.md](PRODUCT.md).

**Status: pre-release.** No public build exists yet. `v0.1.0` shipped under a former product name and is deprecated; it does not update to Winch ([B3, B9](AGENTS.md)). The app is being rebuilt in Electron over the unchanged Go core ([spec](docs/specs/2026-12-12-electron-shell.md)); Windows and Linux follow after macOS.

## What is in the app

Today the app shows Skills: which agent has each one, when it last ran, and Copy and Remove with Undo. The other pages are in the sidebar but show no data yet. The pages come back one by one in this order: Subagents, Hooks, Rules, MCP servers, then the others ([EP2](docs/specs/2026-12-22-equipment-pages.md)). When they are back, the app will:

- list Skills, Subagents, Hooks and Rules for Claude Code and Codex in one inventory, each row with its usage, and add or remove one in one step with Undo;
- show the Claude Code and Codex sessions running now, with `Stop` for one of them;
- show how much of each subscription usage limit window is left, from local data only;
- move old session logs and caches to the Trash with Clean, with Undo.

## What it does not do

- It opens no network listener. A release build asks GitHub once a day whether there is a newer version, which you can turn off in the Winch menu, and downloads one only when you click. The only other request planned is downloading a GitHub link you paste to install equipment ([S-R5](AGENTS.md)). No account, no telemetry.
- It never executes a hook or a recorded command ([S-R4](AGENTS.md)).
- Today it writes only to the skills, subagents, hooks, permission rules and status line entry of Claude Code's and Codex's configuration and to its own data folder ([where each write lands](docs/internals/mutations.md#where-each-write-lands)); MCP servers are planned ([PRODUCT.md](PRODUCT.md)). It never writes the model, `CLAUDE.md` or `AGENTS.md`, and never reads secret values into the UI or a log ([S-R3](AGENTS.md)).

## Build from source

Requirements: macOS 13 or later, Go 1.26, Node.js with npm, and the Xcode Command Line Tools for `scripts/build-app.sh` (it renders the app icon; Xcode itself is not needed).

| Command | Purpose |
| --- | --- |
| [`scripts/test.sh`](scripts/test.sh) | Go tests, then the app's typecheck, unit tests and a smoke test of the built app, all against temporary folders |
| [`scripts/dev.sh`](scripts/dev.sh) | Builds the core and runs the app with hot reload. It reads the real `~/.claude` and `~/.codex` unless the environment points elsewhere |
| [`scripts/dev-fixture.sh`](scripts/dev-fixture.sh) | The same app on a synthetic home, safe for trying a write |
| [`scripts/build-app.sh`](scripts/build-app.sh) | Packaged app into `build/electron/mac-arm64/Winch.app` |

Every other command and the toolchain rules are in [AGENTS.md](AGENTS.md); how a release is made is in the [release runbook](docs/operations/release.md).

## Repository

| Path | Holds |
| --- | --- |
| [`core/`](core) | The core: the Go engine, built as the `winch` binary |
| [`app/`](app) | The shell: the Electron app (main process, preload bridge, React renderer) and its tests |
| [`site/`](site/README.md) | The public page for `winch.spacevibe.dev`, independent of the app's build |
| [`docs/`](docs/README.md) | [Internals](docs/internals/README.md), the design language, the release runbook, specs and plans |

Terms are fixed in [GLOSSARY.md](GLOSSARY.md): a CLI is Claude Code or Codex, and is never called an agent.

## Contributing

A bug or an idea: [open an issue](https://github.com/spacevibe-lab/winch/issues/new/choose). A question: [Discussions](https://github.com/spacevibe-lab/winch/discussions). A security problem goes privately, as the [security policy](SECURITY.md) describes. Pull requests are welcome; read [CONTRIBUTING](CONTRIBUTING.md) first, because the interface follows recorded decisions and the tests must never touch a real configuration.

## Licence

Winch is open source under [GPL-3.0-only](LICENSE) (SV18). The code is open; the Winch name and app icon are not, see the [trademark policy](TRADEMARK.md). Third-party notices are in [`Resources/Licenses`](Resources/Licenses), which the packaged app carries in `Contents/Resources/Licenses`.

Winch is an independent project. It is not affiliated with, endorsed by or sponsored by Anthropic or OpenAI; Claude Code and Codex are their products.
