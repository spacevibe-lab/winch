// Changes and a status-line reading in a fixture home, for the Settings tests and its UI review.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { coreBinary, type FixtureHome } from './fixture'

// Installs the capture as the person would and gives it one reading of a made-up account.
export function addReading(home: FixtureHome): void {
  const { env, dir } = home
  writeFileSync(join(dir, '.claude', '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'synthetic-account', organizationUuid: 'synthetic-org' } }))
  execFileSync(coreBinary(), ['statusline', 'install'], { env, stdio: 'ignore' })
  const input = JSON.stringify({ session_id: 'synthetic', rate_limits: { five_hour: { used_percentage: 10, resets_at: Math.floor(Date.now() / 1000) + 3600 } } })
  execFileSync(coreBinary(), ['statusline', 'capture', env.SPACEVIBE_HOME!, env.CLAUDE_CONFIG_DIR!, 'cat >/dev/null'], { env, input, stdio: ['pipe', 'ignore', 'ignore'] })
}

const LABELS = ['Changed Bash(node:*) from allow to ask (global)', 'Removed 2 hooks from Claude Code', 'Copied skill explain to Codex', 'Moved 412 files to the Trash: Claude Code logs', 'Kept a finding']

// A journal of `n` older changes, the second one undone. Their Undo finds nothing to put back, so tests use it to read only.
export function addChanges(home: FixtureHome, n: number): void {
  const entries = Array.from({ length: n }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    at: new Date(Date.now() - (i * 5 + 1) * 3_600_000).toISOString(),
    label: LABELS[i % LABELS.length],
    ops: [],
    undone: i === 1,
  }))
  writeFileSync(join(home.dir, '.spacevibe', 'journal.json'), JSON.stringify(entries), { mode: 0o600 })
}
