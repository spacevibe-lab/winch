# Review rules

What a code review of this repository flags, and how hard. The project rules are in [AGENTS.md](AGENTS.md), whose ids (S-R1, B3)
are cited here. When a review is needed and who runs it: [review guide](docs/operations/review.md).

Winch edits the files that make a person's coding agents work. A failure is one of three things: **it damages or loses their
configuration**, **it says something about an agent that is not true**, or **it leaks a secret**.

## How to report

- Hunt for bugs first, then apply the sections below that match the diff. A section with nothing to match stays silent.
- Every finding names `file:line`, the input or state that triggers it, the wrong result, and why the existing guards miss
  it. No trigger, no finding.
- **important**: a reachable bug, or a rule marked important here. **nit**: the rest, at most 3 per review.
- **pre-existing**: a bug the diff did not add or make worse. List it apart; it does not hold up the pull request.
- Name the class of the bug and every place in the diff that shares it, in one finding.
- A trade-off the docs state is not a bug. If no owner decision stands behind it, list it as a question for the owner.
- Start the report with the count: `2 important, 1 nit`, or `Nothing to fix`. End with what could not be checked by reading.
- Skip lock files, `core/testdata/` goldens and `mocks/`, and what `scripts/test.sh` or a hook already refuses. No nits on
  prose; a wrong command, path or contract in a doc is a finding.

## Writing to the user's files

Applies when the diff touches `mutate`, `fsx`, `clean`, `rules` writes, `statusline` install, `roots`, or a control in the app that
calls a write method. All important:

- More changes than the person picked: another hook, rule, skill or key in the same file, a file another agent still reads, or
  the last working copy, without a question first.
- An edit that rewrites a file it could not fully parse, loses its comments, indent, mode or link, or writes an existing TOML file
  ([mutations](docs/internals/mutations.md#rules-that-are-easy-to-get-wrong)).
- A write that skips the lock, the re-check right before the rename, or the journal entry its Undo needs.
- An Undo that writes over a newer change, or half succeeds and reports success.
- A path from a file, the journal or the shell used without checking that it is inside the folders Winch may touch, with links
  resolved.
- A write method listed as a read in `READ_METHODS`: it would be sent twice after a core restart.
- A test that can reach the real home (S-R1).

## Telling the truth about an agent

Applies when the diff changes the inventory, usage, limits, activity, rules display, or text about any of them.

- important: a file or folder that could not be read shown as missing, empty, dead or "not installed".
- important: Winch says an agent has something that agent ignores, or lacks something it still loads. The agent's own loading
  rules decide, not the file's presence.
- important: a rule cell worded as what the agent will do. A grid describes one file.
- important: Claude Code's behavior assumed for Codex, or the other way, with no source.
- important: a run that failed or was partial shown as done.

## Secrets, processes and network

Applies to every diff in `core/` or `app/src/main`, `preload` and `shared`. All important:

- File content, a command or a parameter in an error, a log line or a journal field that reaches the shell without the
  masking of S-R3.
- A new process, signal, listener or request, or anything that runs a hook or a recorded command (S-R4, S-R5, S-R6).
- A renderer with more access than the preload bridge's fixed method list, or a method the main process does not check again.
- A real name, path or configuration in a fixture, picture or doc (S-R2).

## Interface

Applies when the diff changes `app/src/renderer`. The look itself belongs to the [`ui-review` skill](.claude/skills/ui-review/SKILL.md);
a code review reads for:

- important: a result that arrives after the person moved on and overwrites the newer state, or a list that stays old after a
  write.
- important: an action with no way to see that it failed, or whose reason is covered or dropped.
- important: a control that works by mouse only.
- nit: a raw colour, font size, radius or spacing value in a screen instead of a token or a shared component. No check
  refuses these yet.

## Fixes

Applies when the title starts with `fix`.

- important: the change hides the symptom and leaves the cause, or leaves the same wrong result for the other agent or in a
  sibling path. A sibling that is only less clear is a nit.
- important: the added test passes on the code before the fix.
