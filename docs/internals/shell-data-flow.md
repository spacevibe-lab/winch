# Shell data flow

How the Electron app in [`app/`](../../app) talks to the core and where its state lives. Requirements: the [Electron shell spec](../specs/2026-12-12-electron-shell.md) (EL-R1 to EL-R3); the core client's own rules are in [core-protocol.md](core-protocol.md#electron-client).

## Three parts

- **Main process** ([`src/main/index.ts`](../../app/src/main/index.ts)): the window, the one `CoreConnection` for the whole app, and two IPC handlers, `core:call` and `core:identity`. It is the only part that starts a process (the core) or touches Node.
- **Preload bridge** ([`src/preload/index.ts`](../../app/src/preload/index.ts)): exposes `window.winch` = `{call(method, params), identity(), on(notification, listener)}` and nothing else. The renderer runs with `contextIsolation` on, `nodeIntegration` off and `sandbox` on, so it has no `require` and no `process`.
- **Renderer** ([`src/renderer/src`](../../app/src/renderer/src)): React. It calls the core only through `window.winch`.

## How a call and a notification travel

- **A call.** `window.winch.call(method, params)` checks the name against `CORE_METHODS` ([`methods.ts`](../../app/src/shared/methods.ts): the core's method table minus `initialize`, which the main process owns) and invokes `core:call`. The main process checks the name again and that `params` is absent or a plain object, then runs `CoreConnection.call`. The answer crosses IPC as `{ok, result}` or `{ok: false, failure}`, and the bridge rejects with the failure `{code, status?, message}`: the core's own `status` and safe sentence when it gave one, else a fixed sentence. A new core method is added to `CORE_METHODS` (and to `READ_METHODS` when it is a read) or the bridge refuses it.
- **The identity.** `window.winch.identity()` returns the `initialize` result (core name and version, env prefix, data folder, method list) plus `home`, the main process's home folder, for writing paths as `~/…`, starting the core if it is not running.
- **A notification.** The main process forwards only `usage/progress`, `activity/report` and `clean/progress` (`CORE_NOTIFICATIONS`) to every window as `core:notification`; `window.winch.on(name, listener)` filters by name and returns the function that removes the listener. After a core restart the main process re-subscribes Activity itself and the new snapshot arrives as an ordinary `activity/report`.
- **No cancel from the renderer.** The bridge passes no cancel signal, so a renderer call runs to its answer.

## What the renderer holds today

[`App.tsx`](../../app/src/renderer/src/App.tsx) holds the open page and the core state (`starting`, `ready` with the identity, or `failed` with the sentence) in React state; ⌘1 to ⌘9 open the pages in sidebar order. [`pages.ts`](../../app/src/renderer/src/pages.ts) lists the page keys, labels, Lucide icons and the sidebar's groups. [`loadout.ts`](../../app/src/renderer/src/loadout.ts) holds the one copy of `loadout.rows` and the last `usage.scan` for every equipment page. It reads the rows first and scans after, so the list shows while the logs are read; it reads again when the window gets focus and scans again when the last scan is over 5 minutes old or the core restarted. Every write goes through its `write`: one write or Undo at a time, one toast whose Undo calls `journal.undo` (offered again when it fails), then a new read. [`equipment/item-rows.ts`](../../app/src/renderer/src/equipment/item-rows.ts) turns the rows into a page's list with pure functions (who has an item, who reads it through another agent's folder, what a removal takes), following the [readers map](inventory.md#readers-map). `planRemoval` repeats the core's removal rules so that the Remove dialog can say what goes before the write; [`removal-plan.test.ts`](../../app/test/unit/removal-plan.test.ts) compares it with `loadout.removeFrom`, so a rule changed in the core fails there.

Skills is the first page with data. The other pages, the overlays and the glance widget are rebuilt one by one, in the order of EP2 in the [equipment pages spec](../specs/2026-12-22-equipment-pages.md), each bringing its own reads and writes. Every write a page adds goes through the core and its journal; the renderer never edits a file.

## Verification

`scripts/test.sh` runs the app's typecheck, the Vitest unit tests in `app/test/unit` against the built core on a synthetic home, and the Playwright smoke test [`smoke.spec.ts`](../../app/test/e2e/smoke.spec.ts), which launches the built app on a fixture home and checks that the core answered, that the renderer has no `require` or `process`, and that the bridge refuses `initialize`. [`skills.spec.ts`](../../app/test/e2e/skills.spec.ts) drives the Skills page the same way and checks the files on disk after each write and its Undo.
