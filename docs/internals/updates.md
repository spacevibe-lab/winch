# Updates

How a release build of Winch finds, downloads and installs a newer version (EL-R7). Making a release is in the [release runbook](../operations/release.md).

Code: [`updates.ts`](../../app/src/main/updates.ts) decides (when to check, what to ask, which phase the menu shows) and holds no Electron, [`updater.ts`](../../app/src/main/updater.ts) gives it the feed, the dialogs, the settings file and the menu. All of it runs in the main process; the renderer and the bridge take no part. Tests: `cd app && npx vitest run test/unit/updates.test.ts`.

## What happens

1. 15 seconds after the start and then every hour, the app looks whether a day has passed since the last check. If so, and automatic checks are on, the Mac is online and a window is on screen, it reads the feed. "Check for Updates…" in the Winch menu reads it at once.
2. A newer version is offered: Download or Later. Nothing newer, or a failure, is shown only when the person asked for the check.
3. Download starts Electron's `autoUpdater` (Squirrel.Mac), which reads the feed again, downloads the ZIP, compares it with the feed's `sha256` and `size`, unpacks it and checks that it is signed like the running app.
4. Restart Now quits and opens the new version. After Later the menu item reads "Restart to Update…"; macOS puts the new version in place the next time Winch starts either way.

## The feed

`winch-mac-arm64.json`, a file of each GitHub release, written by [`update-feed.mjs`](../../scripts/update-feed.mjs) in Squirrel.Mac's JSON file format: `currentRelease` and one entry whose `updateTo` names the ZIP. The app reads it at `releases/latest/download/`, so GitHub's "latest" release is what every copy is offered.

`build-app.sh --release` writes that address into the packaged `package.json` as `updateFeed`. No other build has it, and without it the menu item says that the build has no update source and nothing is requested.

## Rules that are easy to get wrong

- **`autoUpdater.checkForUpdates()` downloads.** It takes no question in between, so the app calls it only after the click on Download, and does the check itself.
- **Only `x.y.z`.** Any other version in the feed counts as a failed check, never as "up to date". An older version is never offered.
- **No cookie.** The check runs in a session kept in memory, with cookies left out: the ones GitHub sets would be a lasting id of the copy. **Squirrel's download can still carry one:** it goes through macOS's networking with the app's own cookie store, and GitHub sets `_octo`, a unique value kept for a year, which would come back with the next download. The app cannot turn that off, so it happens only after a click on Download.
- **The settings file fails closed.** `updates.json` in Electron's `userData` holds the switch and the time of the last check. No file means the checks are on; one that cannot be read means off, because it may have said so. The time is written before the request, and an automatic check that cannot write it is not made.
- **Not from a disk image.** From a read-only volume, or a copy macOS runs from a hidden read-only place (App Translocation), the app cannot be replaced, so the person is told to move it to Applications first.
- **After a failed restart, nothing more until Winch is opened again.** Squirrel would answer the next download with "no update", because GitHub says the ZIP has not changed, and Electron would restart the app when its last window closes.
- **A question needs a window.** Without one, Electron's `showMessageBox` stops the main process on macOS until it is answered, core replies included.
- **An `error` event needs a listener.** Without one, Electron's updater takes the main process down.
- **A changed bundle id or team stops updates** (B3): Squirrel refuses an app signed by someone else.
