// Changes to a fixture home that the Activity tests and its UI review share.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from './fixture'

export const RUNNING_PID = 41001

const statusFile = (home: FixtureHome, pid: number) => join(home.dir, '.claude', 'sessions', `${pid}.json`)

export function editStatus(home: FixtureHome, pid: number, over: Record<string, unknown>): void {
  const file = statusFile(home, pid)
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...over }))
}

export function editProcesses(home: FixtureHome, change: (list: { alive: number[]; starts?: Record<string, string>; threads: { pid: number; threadId: string | null }[] }) => void): void {
  const file = home.env.SPACEVIBE_PROC_FIXTURE!
  const list = JSON.parse(readFileSync(file, 'utf8'))
  change(list)
  writeFileSync(file, JSON.stringify(list))
}

// The core stops a Claude Code session only when its status file and the process list agree on the start time.
export function makeStoppable(home: FixtureHome, pid = RUNNING_PID): void {
  const start = 'Thu Dec 24 08:00:00 2026'
  editStatus(home, pid, { procStart: start })
  editProcesses(home, (list) => (list.starts = { ...list.starts, [pid]: start }))
}

export const noSessions = (home: FixtureHome): void => editProcesses(home, (list) => Object.assign(list, { alive: [], threads: [] }))

export const ODD_TITLE = 'Move every checkout webhook'
const SECRET_COMMAND = `curl -H "Authorization: Bearer FAKEFAKEFAKEFAKE" https://api.example.test/v1/${'deployments/'.repeat(12)}`

// A session with a long title, project and target, and a failed command that is too long and holds a credential.
export function addOddActivity(home: FixtureHome): void {
  const session = 'c0000001-0000-4000-8000-000000000000'
  const cwd = join(home.dir, 'work', 'spacevibe-bench-with-a-very-long-folder-name-for-a-project')
  mkdirSync(cwd, { recursive: true })
  const log = join(home.dir, '.claude', 'projects', '-work-spacevibe-bench', `${session}.jsonl`)
  const line = (record: Record<string, unknown>) => `${JSON.stringify({ timestamp: new Date().toISOString(), cwd, sessionId: session, ...record })}\n`
  const bash = (id: string, command: string) => line({ type: 'assistant', message: { id: `m-${id}`, model: 'claude-sonnet-5-5', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })
  editStatus(home, RUNNING_PID, { cwd })
  appendFileSync(
    log,
    line({ type: 'ai-title', aiTitle: `${ODD_TITLE} to the new signing key and retire the old one` }) +
      bash('odd-1', SECRET_COMMAND) +
      line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'odd-1', is_error: true, content: 'Exit code 22\ncurl: (22) The requested URL returned error: 503' }] } }) +
      bash('odd-2', `pnpm vitest run ${'test/checkout/webhooks/signing.test.ts '.repeat(4)}`),
  )
}
