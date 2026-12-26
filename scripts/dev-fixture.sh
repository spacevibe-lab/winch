#!/usr/bin/env bash
# Runs Winch against a SYNTHETIC home, never the real ~/.claude and ~/.codex.
#
#   scripts/dev-fixture.sh                    build the core, then open the app (electron-vite dev) on a fresh synthetic home
#   scripts/dev-fixture.sh --shots <dir>      build, then write headless screenshots (no window) into <dir>, one per page
#   scripts/dev-fixture.sh --prepare          build the core and print the environment, do not start the app
#
# SPACEVIBE_SHOT_SCREEN picks the pages to shoot, a comma list of page keys (inbox, hooks, rules, mcp,
# skills, subagents, limits, usage, activity, storage, agents, settings); every page by default. Shots are 1440x900.
#
# What the fake process list says (written by fixture-home.mjs to <home>/.spacevibe/activity-proc.json, used because
# SPACEVIBE_TEST=1 and SPACEVIBE_PROC_FIXTURE name it; the pids are made up and only the fake answers for them):
#   alive 41001, 41002, 41003   the three Claude Code status files (running, waiting for you, idle)
#   codex threads 52001, 52002  two Codex rollouts (a silent tool call = not measurable, a running turn)
#   codex thread 52003          a Codex process with no rollout yet (not measurable)
# Nothing real is started or signalled; Stop in this mode only edits the in-memory list.
#
# Refuses to run when the folder it made is under the real home. The core itself refuses a root under the real home
# when SPACEVIBE_TEST=1 (roots.Resolve).
set -euo pipefail

cd "$(dirname "$0")/.."

MODE="run"
SHOT_DIR=""
case "${1:-}" in
  --shots) MODE="shots"; SHOT_DIR="${2:?usage: scripts/dev-fixture.sh --shots <dir>}" ;;
  --prepare) MODE="prepare" ;;
  "") ;;
  *) echo "usage: scripts/dev-fixture.sh [--shots <dir> | --prepare]" >&2; exit 2 ;;
esac

[ -d app/node_modules ] || (cd app && npm ci)
export SPACEVIBE_CORE_BINARY="${PWD}/.build/winch-core/winch"
scripts/build-core.sh "${SPACEVIBE_CORE_BINARY}"

# Build first, then write the fixture: its ages are relative to the moment it is written.
REAL_HOME="$(node -e 'process.stdout.write(require("os").userInfo().homedir)')"
FIX="$(mktemp -d "${TMPDIR:-/tmp}/winch-fixture.XXXXXX")"
FIX="$(cd "${FIX}" && pwd -P)"
case "${FIX}/" in
  "${REAL_HOME}/"*) echo "refusing: ${FIX} is under the real home ${REAL_HOME}" >&2; rmdir "${FIX}"; exit 1 ;;
esac
[ "${FIX}" != "${REAL_HOME}" ] || { echo "refusing: fixture dir is the real home" >&2; exit 1; }
[ "${MODE}" = "prepare" ] || trap 'rm -rf "${FIX}"' EXIT

echo "==> synthetic home ${FIX}"
node scripts/fixture-home.mjs "${FIX}" >/dev/null
# Empty programs, so the Agents page finds both agents. Winch only looks whether they are there.
mkdir -p "${FIX}/.local/bin"
install -m 755 /dev/null "${FIX}/.local/bin/claude"
install -m 755 /dev/null "${FIX}/.local/bin/codex"

export HOME="${FIX}"
export CLAUDE_CONFIG_DIR="${FIX}/.claude"
export CODEX_HOME="${FIX}/.codex"
export SPACEVIBE_HOME="${FIX}/.spacevibe"
export SPACEVIBE_TEST=1
export WINCH_USER_DATA="${FIX}/Library/Application Support/Electron"
export SPACEVIBE_PROC_FIXTURE="${FIX}/.spacevibe/activity-proc.json"
[ -f "${SPACEVIBE_PROC_FIXTURE}" ] || { echo "missing ${SPACEVIBE_PROC_FIXTURE}" >&2; exit 1; }

case "${MODE}" in
  prepare)
    for v in HOME CLAUDE_CONFIG_DIR CODEX_HOME SPACEVIBE_HOME SPACEVIBE_TEST SPACEVIBE_PROC_FIXTURE SPACEVIBE_CORE_BINARY WINCH_USER_DATA; do printf "export %s='%s'\n" "$v" "${!v}"; done ;;
  shots)
    case "${SHOT_DIR}" in /*) ;; *) SHOT_DIR="${PWD}/${SHOT_DIR}" ;; esac
    (cd app && npm run --silent build && WINCH_SHOT_DIR="${SHOT_DIR}" WINCH_FIXTURE_HOME="${FIX}" npx playwright test -c playwright.shots.config.ts) ;;
  run)
    echo "==> starting Winch (the home is deleted when it quits)"
    (cd app && npm run dev) ;;
esac
