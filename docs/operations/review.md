# Reviewing a pull request

What to flag is in [REVIEW.md](../../REVIEW.md); this page says how much review a change needs.

Review costs time and usage, so a change gets the least that covers its risk. The level comes from **what the code
touches**, never from the number of lines or who wrote it. One line in the code that edits `settings.json` is High.

## Pick the level

Read the final diff and take the first row that matches. A pull request with parts at different levels takes the highest.

| Level | The change | Review | Who merges |
| --- | --- | --- | --- |
| **High** | touches a [high-risk area](#high-risk-areas) | find, check, then try to break it | the owner |
| **Medium** | a page, a visible interface change, a new dependency, or behavior that no other row covers | find, then check | the owner |
| **Light** | a bug fix with a confirmed cause, a regression test and no interface change; a script or tool that never ships; this repository's own agent rules, agent permissions and git hooks | one reviewer, one pass | the agent, when the checks pass |
| **None** | other docs, tests only, a wording change, a small cleanup with the same behavior | none; [`scripts/test.sh`](../../scripts/test.sh) where code or tests changed | the agent, when the checks pass; the owner for wording the user sees |

- Unsure between two rows: take the higher one and say so.
- "The checks pass" means that every check the diff can break ran on the final commit and passed. One that was not run, was
  skipped or was cancelled has not passed, and the merge waits for the owner.
- This repository's own agent rules, agent permissions and git hooks are never None, however small the edit: `AGENTS.md`,
  `CLAUDE.md`, `REVIEW.md`, this page, `.claude/` and `scripts/git-hooks/`. They need no approval from the owner, but one fresh
  agent that did not write the change reads the final diff and asks what it now lets through (owner, 2026-12-24).
- A change to the test guard of the real home (S-R1), or to the fixture that stands in for it, is not "tests only": it is High.
- Dependency updates: a patch or minor bump with passing checks is Light; a major one, or any of Electron, is Medium. The owner merges both.
- A built page or a visible change also goes through the [`ui-review` skill](../../.claude/skills/ui-review/SKILL.md) before the owner's eye. That
  looks at the picture, this at the code; run both on the same commit.
- The owner can raise or lower the level of any pull request.

### High-risk areas

| Area | Where |
| --- | --- |
| Writing, removing and undoing in the user's configuration | `core/internal/mutate`, `fsx`, `roots`, the write paths of `rules`, `statusline` install |
| Moving files to the Trash | `core/internal/clean` |
| Stopping a process | `core/internal/activity/stop.go`, `core/internal/proc` |
| Secrets | `core/internal/redact`, and any new text the core sends to the shell from a config file or a log |
| The boundary between page and machine | `app/src/main`, `app/src/preload`, `app/src/shared/methods.ts`, `core/internal/rpc` |
| Network | the update check and download (`app/src/main/updater.ts`, `updates.ts`), and once it exists the download of a pasted link (S-R5) |
| Data Winch keeps | the format of the journal, the archive and the settings in its data folder |
| Shipping | `scripts/build-app.sh`, `app/electron-builder.yml`, the bundle id and signing (B3), `.github/workflows/`, a deploy of `site/` |

The folder is a hint, the behavior decides: a renamed variable in one of these is not High, and a new write to the user's files
anywhere else is.

## Run it

1. **Freeze.** Commit, run `scripts/test.sh`, and write down the commit. A review covers that commit only.
2. **Find.** Start a fresh, read-only agent that did not write the code. Give it the diff range, the pull request's intent and
   [REVIEW.md](../../REVIEW.md); do not give it your own opinion of the change.
3. **Check** (Medium and High). A second fresh agent gets the findings and tries to disprove each one against the code. Keep
   what it confirms. What it cannot settle is reported as unconfirmed, not dropped.
4. **Break** (High). A fresh agent follows each write from the click to the file and back through Undo, and looks for a wrong
   target, a file that changed meanwhile, a link, an unreadable or odd file, a crash halfway, two writes at once, and the
   other agent's rules. It works on a synthetic home only (S-R1). It can run beside step 2, and its findings go through step 3.
5. **Fix together.** Fix every confirmed important finding in scope, run the checks once, then push once. Answer a finding you
   do not fix with a reason. Pre-existing bugs become their own task.
6. **Look again**, only when step 5 changed code: one fresh agent gets the fix diff and the earlier findings, not the whole
   pull request.

Stop after **three rounds** in total. If important findings remain, stop fixing and ask the owner: the approach is probably
wrong.

## Record it

Fill the `Review` part of the [pull request template](../../.github/pull_request_template.md): the level and why, the commit
reviewed, rounds, what was found and fixed, and what nobody checked. A later commit that changes code makes the record stale:
review that diff, then update the commit. A merge of `main` without conflicts does not.

For Medium and High, also send the owner a short summary in plain words: what changes for the user, what could go wrong, what
was checked, what was not, and what to try.
