// Session logs with token counts for the Usage page: thirty days of made-up work in six projects.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from './fixture'

const HOUR = 3_600_000
const M = 1_000_000
const CLAUDE_DAYS = [14, 16, 11, 2, 1, 18, 21, 17, 24, 13, 0, 4, 19, 22, 26, 15, 20, 3, 2, 17, 23, 28, 19, 25, 6, 3, 21, 24, 31, 12]
const CODEX_DAYS = [4, 6, 3, 0, 0, 5, 7, 4, 9, 6, 0, 1, 5, 8, 6, 4, 7, 0, 1, 6, 9, 8, 5, 7, 2, 0, 8, 6, 10, 5]
const PROJECTS = ['acme-api', 'leaderboard', 'docs-site', 'mobile-app', 'infra', 'dotfiles']

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const lines = (all: object[]) => `${all.map((l) => JSON.stringify(l)).join('\n')}\n`

export interface ClaudeUse {
  n: number // makes the session id
  at: number // ms
  cwd: string
  model: string
  input: number
  output: number
  read?: number
}

export function writeClaudeUse(home: FixtureHome, use: ClaudeUse): string {
  const dir = join(home.dir, '.claude', 'projects', use.cwd.replaceAll('/', '-'))
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${uuid(use.n)}.jsonl`)
  const usage = { input_tokens: use.input, output_tokens: use.output, cache_read_input_tokens: use.read ?? 0, cache_creation_input_tokens: 0 }
  writeFileSync(file, lines([{ type: 'assistant', timestamp: new Date(use.at).toISOString(), cwd: use.cwd, message: { id: `m${use.n}`, model: use.model, usage, content: [] } }]))
  return file
}

export function writeCodexUse(home: FixtureHome, use: { n: number; at: number; cwd: string; model: string; input: number; output: number }): void {
  const dir = join(home.dir, '.codex', 'sessions', '2026', 'usage')
  mkdirSync(dir, { recursive: true })
  const timestamp = new Date(use.at).toISOString()
  const total_token_usage = { input_tokens: use.input, cached_input_tokens: 0, output_tokens: use.output }
  writeFileSync(
    join(dir, `rollout-${uuid(use.n)}.jsonl`),
    lines([
      { timestamp, type: 'session_meta', payload: { id: uuid(use.n), cwd: use.cwd } },
      { timestamp, type: 'turn_context', payload: { model: use.model } },
      { timestamp, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage } } },
    ]),
  )
}

export function clearLogs(home: FixtureHome): void {
  rmSync(join(home.dir, '.claude', 'projects'), { recursive: true, force: true })
  rmSync(join(home.dir, '.codex', 'sessions'), { recursive: true, force: true })
}

// What the approved drawing shows (US1): both agents on most days, and one model nobody has a price for.
export function writeTypicalUsage(home: FixtureHome): void {
  clearLogs(home)
  const now = Date.now()
  let n = 0
  CLAUDE_DAYS.forEach((size, day) => {
    const at = now - (29 - day) * 24 * HOUR - 2 * HOUR
    for (let i = 0; i < Math.ceil(size / 5); i++) {
      const cwd = join(home.dir, 'work', PROJECTS[(day * i + i) % PROJECTS.length])
      writeClaudeUse(home, { n: n++, at, cwd, model: i % 3 === 2 ? 'claude-sonnet-5-5' : 'claude-opus-5-5', input: 0.2 * M, output: 0.08 * M, read: 2.4 * M })
    }
    for (let i = 0; i < Math.ceil(CODEX_DAYS[day] / 5); i++) {
      writeCodexUse(home, { n: n++, at, cwd: join(home.dir, 'work', PROJECTS[(day + i) % 3]), model: 'gpt-6.1-sol', input: 1.1 * M, output: 0.1 * M })
    }
  })
  writeClaudeUse(home, { n: n++, at: now - 26 * HOUR, cwd: join(home.dir, 'work', 'infra'), model: 'claude-unreleased-9', input: 1.2 * M, output: 0 })
}

// Long names, a very large and a very small figure, a project nobody can price, a record with no time and a log with no
// folder.
export function writeEdgeUsage(home: FixtureHome): void {
  clearLogs(home)
  const now = Date.now()
  const work = (name: string) => join(home.dir, 'work', name)
  writeClaudeUse(home, { n: 1, at: now - HOUR, cwd: work('a-repository-with-a-very-long-name-that-does-not-fit-in-its-column'), model: 'claude-opus-5-5', input: 900 * M, output: 400 * M })
  writeClaudeUse(home, { n: 2, at: now - 50 * HOUR, cwd: work('tiny'), model: 'claude-opus-5-5', input: 12, output: 3 })
  writeClaudeUse(home, { n: 3, at: now - 80 * HOUR, cwd: work('unpriced'), model: 'claude-unreleased-9', input: 3 * M, output: 0 })
  writeClaudeUse(home, { n: 4, at: now - 81 * HOUR, cwd: '', model: 'claude-opus-5-5', input: M, output: 0 })
  const file = writeClaudeUse(home, { n: 5, at: now, cwd: work('tiny'), model: 'claude-opus-5-5', input: 7000, output: 0 })
  writeFileSync(file, lines([{ type: 'assistant', cwd: work('tiny'), message: { id: 'x', model: 'claude-opus-5-5', usage: { input_tokens: 7000, output_tokens: 0 }, content: [] } }]))
}
