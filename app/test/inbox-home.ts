// What the fixture home lacks of the approved Inbox picture (LB7): a limit that runs out too fast and caches worth a look.
// Its missing scripts, failing hooks, whole-tool rules, gaps and the waiting session are its own.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { editProcesses, noSessions } from './activity-home'
import type { FixtureHome } from './fixture'
import { reviewCodexHooks } from './hooks-home'
import { writeClaudeLimits } from './limits-home'

export function addFindings(home: FixtureHome): void {
  writeClaudeLimits(home, 0.2, [
    { used: 20, resetsIn: 2.5, minutes: 300 },
    { used: 82, resetsIn: 74.5, minutes: 10080 },
  ])
  // Codex has no open session, so its caches can be moved while a session of Claude Code waits.
  editProcesses(home, (list) => (list.threads = []))
  const dir = join(home.dir, '.codex', 'cache', 'catalog')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'plugins.json'), Buffer.alloc(120_000_000)) // the core counts what a file takes on the disk, so no hole
}

// An agent with nothing to decide: Claude Code alone, with no equipment, log or session.
export function clearHome(home: FixtureHome): void {
  noSessions(home)
  rmSync(join(home.dir, '.codex'), { recursive: true })
  for (const own of ['skills', 'agents', 'plugins', 'projects']) rmSync(join(home.dir, '.claude', own), { recursive: true, force: true })
  rmSync(join(home.dir, '.agents'), { recursive: true, force: true })
  mkdirSync(join(home.dir, '.claude', 'skills'))
  writeFileSync(join(home.dir, '.claude', 'settings.json'), '{}')
}

export const REPEATED = 'deck-codex-hook.sh'
// One missing script that Codex calls on four events, `times` on each, and that two projects have a missing copy of:
// 4 x times + 4 hooks. Those of the projects are read-only.
export function addRepeatedHooks(home: FixtureHome, times = 2): void {
  const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Stop']
  const group = (event: string, command: string) => ({ ...(event === 'PreToolUse' ? { matcher: 'Bash' } : {}), hooks: [{ type: 'command', command }] })
  const file = join(home.dir, '.codex', 'hooks.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  for (const event of EVENTS) {
    const own = Array.from({ length: times }, (_, i) => group(event, `sh '${join(home.dir, '.deck', REPEATED)}' --pane ${i + 1}`))
    config.hooks[event] = [...(config.hooks[event] ?? []), ...own]
  }
  writeFileSync(file, JSON.stringify(config, null, 2))
  const places: Record<string, string> = { SessionStart: 'session_start', UserPromptSubmit: 'user_prompt_submit', PreToolUse: 'pre_tool_use', Stop: 'stop' }
  reviewCodexHooks(home, file, EVENTS.flatMap((event) => config.hooks[event].map((_: unknown, i: number) => `${places[event]}:${i}:0`)))
  for (const project of ['spacevibe-api', 'spacevibe-bench']) {
    const dir = join(home.dir, 'work', project, '.codex')
    mkdirSync(dir, { recursive: true })
    const hooks = Object.fromEntries(['SessionStart', 'Stop'].map((event) => [event, [group(event, `sh '${join(dir, REPEATED)}'`)]]))
    writeFileSync(join(dir, 'hooks.json'), JSON.stringify({ hooks }))
    reviewCodexHooks(home, join(dir, 'hooks.json'), ['session_start:0:0', 'stop:0:0'])
  }
}
