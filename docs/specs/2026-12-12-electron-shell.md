# Winch: replace the SwiftUI shell with an Electron shell

Date: 2026-12-12
Status: decided 2026-12-12 in two question rounds; the owner commanded the build in the same message ("tôi muốn chuyển đổi, build toàn bộ repo này bằng electron"). See `## Status` at the end.
Parent: [PRODUCT.md](../../PRODUCT.md) (all four jobs). Supersedes the SwiftUI part of the [dark mock port spec](2026-12-05-dark-mock-to-swiftui.md); its look decisions carry over (see Requirements).

## Intent

- **Outcome:** Winch's window, overlays and glance widget run in Electron over the unchanged Go core; the SwiftUI shell is gone.
- **User:** the owner first, then Claude Code and Codex users on macOS, later on Windows and Linux.
- **Why:** one shell that can ship on several operating systems, and UI work in the same web stack as the approved HTML mocks.
- **Success:** the Electron app, on the synthetic fixture home, shows every page of the approved dark mock set with the core's real data, every write still goes through the core and its journal, and the owner approves it by eye.
- **Not done:** no change to the Go core's wire contract for this switch; the public site in `site/` is untouched; Windows and Linux builds come after macOS reaches parity (EL4).

## Decisions

| Id | Decision | Source |
| --- | --- | --- |
| EL1 | The shell is rebuilt in Electron, for two reasons together: running on more operating systems than macOS, and building UI faster in web technology. | owner, 2026-12-12: "cả 2" |
| EL2 | The Go core stays as is. The Electron main process starts `winch rpc` and speaks the same JSON-RPC 2.0 over stdio the Swift shell spoke ([core-protocol.md](../internals/core-protocol.md)). Only the UI is rewritten. | owner, 2026-12-12 |
| EL3 | Replace directly, no parallel run: the SwiftUI shell and its Swift tests are deleted, and the app may lack features until the Electron pages land. | owner, 2026-12-12: "Thay thẳng" |
| EL4 | macOS first, to parity with what the SwiftUI shell did; Windows and Linux follow as their own phase, which includes porting the core's macOS-only parts (process reading through `ps` and `lsof`, the Trash). | owner, 2026-12-12 |
| EL5 | The session glance widget (spec 2026-11-19) is kept, as a small always-on-top Electron window that never takes focus. Bringing the host app forward on click is macOS only at first. | owner, 2026-12-12 |
| EL6 | The UI kit is shadcn/ui, recoloured and reshaped to the approved dark mock, whose look stays the target; the TokenTracker repository is not used as a base (no shadcn, it ships analytics and a cloud SDK, and its look is another product's). | owner, 2026-12-12: "cài shadcn tô theo màu mock tối" |

## Requirements

- **EL-R1. Layout.** The Electron app lives in `app/`, laid out the electron-vite way: `src/main` (window, core process, IPC), `src/preload` (the bridge), `src/renderer` (React and TypeScript). Its own `package.json` and lockfile, like `site/`.
- **EL-R2. One core client.** One module in the main process owns the core child: spawn, line framing, `initialize`, request ids, notifications (`usage/progress`, `activity/report`, `clean/progress`), cancellation, restart after the child exits. The renderer never spawns anything and never touches Node; it calls the core only through the preload bridge, which forwards a fixed list of method names (the methods table in core-protocol.md) and nothing else.
- **EL-R3. Security boundaries hold.** `contextIsolation` on, `nodeIntegration` off, `sandbox` on for every window; a Content Security Policy that allows no remote origin; no navigation away from the app and no new windows from content. S-R4 (the app starts only the core, plus what EL5 needs on macOS) and S-R5 (no listener, the only requests are the update check) keep their meaning; the dev server of `electron-vite dev` is a development tool, never in a built app.
- **EL-R4. Look.** The approved dark mock set is the target, as in the port spec: PT1, PT4 (dark only), PT7 to PT10, PT-R3 to PT-R5 carry over unchanged. Tokens come from the mock's `system.md` section 1 as shadcn's CSS variables in one file, [`globals.css`](../../app/src/renderer/src/styles/globals.css), with Tailwind's type scale mapped onto the mock's seven sizes and every weight above 500 drawn at 500; screens use those tokens and the shadcn components in `app/src/renderer/src/components/ui` only (EL6). A component is reshaped to the mock's heights, radii and fills, not only recoloured, before a page uses it. PT5's Glass option is kept on macOS as Electron's sidebar vibrancy.
- **EL-R5. Pages, in the port spec's order.** (Order replaced by EP2, and EL-R4's look target by EP1, in the [equipment pages spec](2026-12-22-equipment-pages.md), 2026-12-22.) Frame skeleton first, then Skills, Inbox, Clean, Limits, Activity, Subagents, Hooks, Rules, Agents, Settings, then the shared states, overlays and compact sizes, then the glance widget (EL5).
- **EL-R6. Tests and checks.** `scripts/test.sh` runs the Go core tests, then the app's typecheck and unit tests, then an Electron smoke test that launches the built app on a copy of the fixture home with `SPACEVIBE_TEST=1` and checks that the core answered. Screenshots for the eye come from a headless Electron run on the fixture home, the role `dev-fixture.sh --shots` had.
- **EL-R7. Packaging and updates.** electron-builder makes the macOS app as `Winch.app` with bundle id `dev.spacevibe.winch` (B3) and the core at `Contents/Resources/core/winch`; Developer ID signing and notarization as before. Updates move from Sparkle to `electron-updater` reading GitHub releases. No Winch build has shipped yet (only the deprecated `v0.1.0` of the former product), so no installed copy needs a migration path.
- **EL-R8. Docs follow.** The change that deletes the Swift shell also rewrites what describes it: AGENTS.md (stack, commands, B1 to B4, B8, B9, S-R4, S-R5), CLAUDE.md, PRODUCT.md's "native macOS app (Swift and SwiftUI)" line, [overview.md](../internals/overview.md), the "Swift client" section of core-protocol.md, [shell-data-flow.md](../internals/shell-data-flow.md) and the [release runbook](../operations/release.md).

## Acceptance

- **EL-A1.** `scripts/test.sh` passes: Go tests, app typecheck and unit tests, and the Electron smoke test.
- **EL-A2.** For each page and state the mock draws, a headless shot at the mock's size beside `out/<name>.png` matches it in structure, order and type.
- **EL-A3.** Every write a page offers goes through the core and returns a journal entry that Undo reverses; `build-review` passes once before the owner's eye pass.
- **EL-A4.** The renderer has no Node access (checked by a test that `require` and `process` are undefined in it) and the bridge refuses a method outside the list.
- **EL-A5.** The owner approves the built app by eye.

## Inferred, not decided

- **Stack:** electron-vite, React, TypeScript, electron-builder, electron-updater, Vitest for unit tests, Playwright's Electron driver for the smoke test and shots. Picked as the common, documented route; cheap to change before pages land.
- **Folder name** `app/`.
- **shadcn setup (EL6):** Base UI primitives (shadcn's default since 2026-07), the `base-nova` style, shadcn's `cn` package instead of `clsx` and `tailwind-merge`, Sonner fixed to dark without `next-themes`. Every renderer package is a devDependency, since Vite bundles them and a packaged app needs none at run time.
- **The mock's `base.css` is not copied** into the app: its `--accent` (the violet) collides with shadcn's `--accent` (the hover fill), so its values live only as shadcn variables; the violet is `--primary`.
- **Delete order:** the Swift shell goes in the change right after the Electron frame talks to the core (EL3), not before, so `main` always has one app that starts.
- **Glass** stays only on macOS (EL-R4); Windows and Linux draw Solid.
- **Minimum macOS 13**, Electron 45's own floor, where the Swift app needed 15; the core binary's minos stays 12.
- **No CI job for the app:** `swift.yml` went with the Swift shell and no app workflow replaces it (owner rule of 2026-11-30: checks run locally); `scripts/test.sh` covers the app.
- **The release path is its own layer:** layer 2 deletes Sparkle, `release.sh` and the feed scripts with the Swift shell and packages with electron-builder (`scripts/build-app.sh`); notarization, electron-updater and the release steps come next, and nothing ships until then.

## Out of scope

- Any change to the Go core beyond what EL4's Windows and Linux phase needs.
- The light theme (PT4).
- The public site in `site/`.

## Status

- 2026-12-12: spec written. Next: layer 1, the `app/` scaffold with the core client, the bridge and the frame skeleton.
- 2026-12-12, layer 1 on `main`: `app/` (electron-vite, React, TypeScript) with the core client in the main process (`src/main/core`: framing, handshake, read-resend and write-never-resent rule, cancel, Activity resubscribe after a restart), the sandboxed preload bridge with the method list, a CSP with no remote origin, and the frame skeleton (sidebar groups and order from the mock, the mock's `base.css` as `styles/system.css`). `scripts/test.sh` now also runs the app's typecheck, 9 Vitest tests against the built core, and a Playwright smoke test of the built app on a fixture home; full run passed (Go, app, Swift 945 tests). Next: layer 2, delete the Swift shell and move `test.sh`, `dev-fixture.sh`, `build-app.sh` and the docs onto `app/` (EL3, EL-R8).
- 2026-12-12, shadcn (EL6) on `main`: 21 shadcn components added; theme and type scale in `globals.css`; Button reshaped to the mock's 40/32/24 heights, 10/8/6 radii and D44 fills; Sidebar to 240 wide, 36px items 2px apart, D47 group labels; the frame rebuilt on them and the copied `system.css` deleted. Checks: `scripts/test.sh` exit 0 (Go, app typecheck, 9 Vitest, Electron smoke, Swift 945). Frame shot beside `out/skills-c.png`: brand row, nav pitch 38, group labels and the active fill match; the sidebar search, nav counts, footer status and workspace card, the brand panel toggle and the header's page icon (D13) are not built yet. The other 19 components carry the theme but keep shadcn's sizes until a page uses them.
- 2026-12-12, layer 2 on `main`: the SwiftUI shell, its tests, `Package.swift`, Sparkle, `release.sh`, the update-feed and update-key scripts, `generate-icons.mjs` and `swift.yml` deleted (EL3). `scripts/test.sh` runs Go then the app; `scripts/dev.sh` and `scripts/dev-fixture.sh` run `electron-vite dev` (the latter on a synthetic home, `--shots <dir>` one PNG per page); `scripts/build-app.sh` packages with electron-builder (`app/electron-builder.yml`): Developer ID signed `Winch.app`, bundle id `dev.spacevibe.winch`, core at `Contents/Resources/core/winch`. Living docs rewritten (AGENTS.md, CLAUDE.md, README, CONTRIBUTING, PRODUCT, GLOSSARY, SECURITY, DESIGN-LANGUAGE, internals, release runbook); backlog links to deleted files unlinked. Checks: `scripts/test.sh` exit 0 (Go incl. TestDocMethodTable, 9 Vitest, Electron smoke); `dev-fixture.sh --shots` wrote 10 of 10 pages; the packaged app launched on a fixture home reported `isPackaged: true`, core 0.2.0 and 22 loadout rows; `docs-anchors.sh` clean. Open: the bridge has no cancel from the renderer; unit tests do not yet cover the read-resend, write-never-resent and cancel paths; the frame says the engine runs even when the core holds a startup problem (`identity()` succeeds then). Next: the release layer (EL-R7) or the pages (EL-R5), the owner's pick.
- 2026-12-24, the release layer (EL-R7) in a draft pull request, for the owner's review: `build-app.sh --release` (notarized app and DMG, ZIP, feed), the manual `release` workflow, and updates in the app ([updates.md](../internals/updates.md)), whose items sit in the app menu until the Settings page exists. **Differs from EL-R7:** updates run on Electron's own `autoUpdater`, not `electron-updater`, which on macOS opens a server on `127.0.0.1` for the downloaded file, starts `sysctl` and `uname`, and sends GitHub a lasting random id of each copy with every check, against S-R4, S-R5 and PRODUCT.md's "opens no listener". The library was an inferred choice, listed under "Inferred, not decided". GitHub's own cookie can still go with a download the person clicks (updates.md). Not run yet: signing, notarization and an update from one version to the next, which need the owner's certificate and a Mac.

/goal Replace the SwiftUI shell with the Electron app in `app/` over the unchanged Go core: `scripts/test.sh` passes (Go, app unit tests, Electron smoke), every mock page and state matches its shot, every write goes through the core journal, `build-review` passes, and the owner approves by eye (EL-A1 to EL-A5).
