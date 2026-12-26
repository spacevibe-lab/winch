---
name: verify
description: Prove a Winch change works, in the background and on synthetic homes — the test script, headless pictures of the Electron app's pages, the Go core CLI, and the site gates. Use before reporting a change done, before a commit or PR, or when the owner asks whether something works. Never shows a window to the owner and never reads the real ~/.claude or ~/.codex.
---

# Verify Winch

Run everything in the background. No window on the owner's screen, no real config (S-R1), no Keychain. A check that can only run in a visible window → stop and ask the owner first.

## Never, unless the owner asks

- `scripts/dev.sh` or `cd app && npm run dev`: opens a window and reads the real `~/.claude` and `~/.codex`.
- `scripts/dev-fixture.sh` with no flag (opens a window); opening a built `Winch.app` (reads the real config).
- `scripts/build-app.sh` in any mode: signing uses the Keychain (B3). Anything that publishes a build, tag or release (B9), or deploys `site/`.
- Writing into `/private/tmp/spacevibe-fixture-home` (shared, read-only; B6).

## 1. Run the checks the change can break

| Change touches | Command | Pass when |
| --- | --- | --- |
| `core/` or `app/` | `scripts/test.sh` | exit 0, Vitest's `Tests N passed` and Playwright's `N passed`, each N above 0 |
| the status line capture | `scripts/test-statusline.sh` | exit 0 and a `PASS:` line |
| `site/` | `cd site && npm ci && npm run lint && npm run build && node --test tests/*.test.mjs` | exit 0 |
| docs only | open each link you added; after the commit, `git diff origin/main...HEAD \| grep '^+' \| scripts/check-english.sh` | links resolve, exit 0 unless the line quotes the owner (B11, W20) |

- While fixing, run one test at a time (commands in [CLAUDE.md](../../../CLAUDE.md#running-one-test)), then `scripts/test.sh` once at the end. Playwright alone tests a stale `app/out` unless `npm run build` ran first (B2).
- The core is a child process of the app, so a change in `core/` needs the app's tests too, not only `go test`.
- A failure in files the change did not touch may be older than the change: report it, leave it. Never `git stash` or reset to find out.
- Never pipe a run into `tail` or `head` directly: the pipe hides a failure behind exit 0. Write to a log, print `$?`, then read the log.

## 2. Look at the pages without a window

```bash
OUT=$(mktemp -d "${TMPDIR:-/tmp}/winch-verify.XXXXXX")
SPACEVIBE_SHOT_SCREEN=skills,settings scripts/dev-fixture.sh --shots "$OUT" > "$OUT.log" 2>&1; echo "exit=$?"
tail -20 "$OUT.log"; ls "$OUT"   # <page key>.png, 1440x900
```

- It builds the core and the app, writes a synthetic home, starts the real app hidden, opens each page and deletes the home. Without `SPACEVIBE_SHOT_SCREEN` it shoots every page.
- Page keys: `inbox`, `hooks`, `rules`, `mcp`, `skills`, `subagents`, `limits`, `usage`, `activity`, `storage`, `agents`, `settings` ([`pages.ts`](../../../app/src/renderer/src/pages.ts)).
- On Linux Electron needs a display: put `xvfb-run -a` before the script, here and for `scripts/test.sh` (`Missing X server or $DISPLAY`). Run the tests as a normal user: root can read every file, so the tests of unreadable files fail for it.
- Open each PNG yourself and compare it with the page's decision in the [equipment pages spec](../../../docs/specs/2026-12-22-equipment-pages.md).
- A shot shows a page as it opens. A panel, a dialog, hover, focus, a toast, or an empty, failed or loading state needs `scripts/ui-review.sh <page> <new empty folder>`, which draws every state registered for the page in [`states.ts`](../../../app/test/ui-review/states.ts). A visible change also goes through the [`ui-review` skill](../ui-review/SKILL.md) before the owner's eye.
- What a click does is proven by a Playwright test in `app/test/e2e`, not by a picture. Motion, speed and the real macOS window are proven by neither: say so in the report.

## 3. Ask the core directly

```bash
scripts/dev-fixture.sh --prepare   # builds the core, keeps the synthetic home, prints the exports
# run the printed export lines in the same shell as the commands below:
"$SPACEVIBE_CORE_BINARY" inventory --json > /tmp/inventory.json; echo "exit=$?"
```

- One-shots: `inventory`, `usage`, `activity`, `limits` and `rules`, each with `--json`; `rules` also takes `--dir <project>`. Everything else goes through `"$SPACEVIBE_CORE_BINARY" rpc`, which speaks JSON-RPC 2.0, one message a line, `initialize` first ([core-protocol.md](../../../docs/internals/core-protocol.md)).
- Never run a one-shot without the exports: it would read the real config.
- Look for the field or row the change adds, and check that no real home path or user name appears (S-R2).
- The home it kept is the `winch-fixture.…` folder named in the output. To delete it, write that path out in full; never `rm -rf "$HOME"`, which is the real home in a shell without the exports.

## 4. What to look at

| Change | Proof beside the checks in 1 |
| --- | --- |
| A page or shared component | shots of every page that uses it; `ui-review.sh` for the states it changes |
| Frame, sidebar, colours or type | shots of every page |
| A write or its Undo | a Go test on a temporary home, and a Playwright test that clicks it and undoes it on a home from [`app/test/fixture.ts`](../../../app/test/fixture.ts) |
| A core method or its JSON | the contract transcripts (`core/cmd/winch/contract*_test.go`), the one-shot where there is one, and the page that shows it |
| The bridge or the process boundary | `app/test/unit/connection.test.ts` and `app/test/e2e/crash.spec.ts` |
| The landing page | the site gates, and the built page at 1440 and 390 wide; `og.jpg` shows the hero, so retake it when the hero changes |

## 5. Report and clean up

- Per check: the command, pass or fail, what the picture or JSON showed, and what nothing here could prove.
- Three fix rounds still failing → stop and report what was tried.
- Do not edit the checks that judge this change (tests, goldens, approved pictures, this skill) to make it pass. The one exception: when the task or a cited decision asks for the new behavior, its test is updated in the same pull request, which names the old and the new expectation. Never the frozen goldens (SV5). A wrong check is fixed in its own change, named to the owner.
- Pictures stay out of git, except the approved ones `ui-review.sh --approve` keeps after the owner's yes. Delete your output folder unless the report links to it.
- Commit trailer: `Verified: <what ran>`, e.g. `Verified: scripts/test.sh + shots skills,rules`.
