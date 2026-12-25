// Old session logs and caches in a fixture home, for the Storage tests and its UI review.
import { existsSync, mkdirSync, readdirSync, renameSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { noSessions } from './activity-home'
import type { FixtureHome } from './fixture'

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000)

function write(file: string, bytes: number, age: number): void {
  mkdirSync(dirname(file), { recursive: true })
  const line = `${JSON.stringify({ type: 'system', timestamp: daysAgo(age).toISOString(), text: 'x' })}\n`
  writeFileSync(file, line.repeat(Math.ceil(bytes / line.length)))
  utimesSync(file, daysAgo(age), daysAgo(age))
}

export const OLD_CLAUDE_LOG = join('.claude', 'projects', '-work-old', 'd0000120-0000-4000-8000-000000000000.jsonl')

// Two old logs and two caches per agent. Codex's old logs are all younger than 180 days.
export function addStorage(home: FixtureHome): void {
  const at = (...parts: string[]) => join(home.dir, ...parts)
  write(at('.claude', 'projects', '-work-old', 'd0000040-0000-4000-8000-000000000000.jsonl'), 900_000, 40)
  write(at(OLD_CLAUDE_LOG), 2_400_000, 120)
  write(at('.claude', 'projects', '-work-old', 'd0000200-0000-4000-8000-000000000000.jsonl'), 1_300_000, 200)
  write(at('.codex', 'sessions', '2026', '08', '01', 'rollout-2026-08-01T10-00-00-e0000100-0000-4000-8000-000000000000.jsonl'), 700_000, 100)
  write(at('.codex', 'sessions', '2026', '11', '01', 'rollout-2026-11-01T10-00-00-e0000050-0000-4000-8000-000000000000.jsonl'), 400_000, 50)
  write(at('.claude', 'shell-snapshots', 'snapshot-zsh-1.sh'), 96_000, 2)
  write(at('.claude', 'debug', 'old.txt'), 310_000, 3)
  write(at('.codex', 'cache', 'catalog', 'plugins.json'), 184_000, 1)
  write(at('.codex', 'shell_snapshots', 'one.sh'), 36_000, 1)
}

export function freeStorage(home: FixtureHome): void {
  addStorage(home)
  noSessions(home)
}

// What a core that died during a move leaves: a log in Winch's staging folder, and gone from its own. It answers that folder.
export function interruptMove(home: FixtureHome): string {
  freeStorage(home)
  const staging = join(home.dir, '.spacevibe', 'clean', '1700000000000-0a1b2c3d')
  const staged = join(staging, 'claude', OLD_CLAUDE_LOG.slice('.claude/'.length))
  mkdirSync(dirname(staged), { recursive: true })
  renameSync(join(home.dir, OLD_CLAUDE_LOG), staged)
  return staging
}

// What the Trash of a test holds; the core never uses the real one under SPACEVIBE_TEST (S-R1).
export function trashed(home: FixtureHome): string[] {
  const dir = join(home.dir, '.spacevibe', 'test-trash')
  return existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(jsonl?|txt|sh)$/.test(f)) : []
}
