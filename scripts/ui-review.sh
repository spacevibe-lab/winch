#!/usr/bin/env bash
# Collects the evidence for a UI review of one page, on synthetic homes and with no window (S-R1).
#
#   scripts/ui-review.sh <page> <dir> [--mock <dir>] [--plant] [--approve]
#
#   --mock <dir>   the folder with the page's approved mock files (EP1); without it nothing is compared with a mock
#   --plant        put known faults into the page, to test a reviewer; the answer key goes to <dir>.key.ts
#   --approve      keep this run's pictures as the approved ones (app/test/ui-review/approved); only after the owner's yes
#
# Writes <dir>/shots (2x pictures), <dir>/pairs (mock beside app), <dir>/data and <dir>/measured.md.
# How to review with it: .claude/skills/ui-review/SKILL.md.
set -euo pipefail

usage() { echo "usage: scripts/ui-review.sh <page> <dir> [--mock <dir>] [--plant] [--approve]" >&2; exit 2; }
[ $# -ge 2 ] || usage
export WINCH_REVIEW_PAGE="$1"
OUT="$2"
shift 2
while [ $# -gt 0 ]; do
  case "$1" in
    --mock) [ -d "${2:-}" ] || { echo "no mock folder: ${2:-}" >&2; exit 2; }; WINCH_MOCK_DIR="$(cd "$2" && pwd)"; export WINCH_MOCK_DIR; shift 2 ;;
    --plant) export WINCH_REVIEW_PLANT=1; shift ;;
    --approve) export WINCH_REVIEW_APPROVE=1; shift ;;
    *) usage ;;
  esac
done
[ -z "${WINCH_REVIEW_PLANT:-}" ] || [ -z "${WINCH_REVIEW_APPROVE:-}" ] || { echo "planted faults cannot be approved" >&2; exit 2; }
# Old pictures must not pass for this run's.
if [ -d "${OUT}" ] && [ -n "$(ls -A "${OUT}")" ]; then echo "not empty: ${OUT}" >&2; exit 2; fi
mkdir -p "${OUT}"
WINCH_REVIEW_DIR="$(cd "${OUT}" && pwd)"
export WINCH_REVIEW_DIR

cd "$(dirname "$0")/.."
[ -d app/node_modules ] || (cd app && npm ci)
export SPACEVIBE_TEST=1
export SPACEVIBE_CORE_BINARY="${PWD}/.build/winch-core/winch"
scripts/build-core.sh "${SPACEVIBE_CORE_BINARY}"
cd app
npm run --silent build
npx playwright test -c playwright.review.config.ts
[ -z "${WINCH_REVIEW_PLANT:-}" ] || cp test/ui-review/planted.ts "${WINCH_REVIEW_DIR}.key.ts"
echo "==> ${WINCH_REVIEW_DIR}/measured.md"
