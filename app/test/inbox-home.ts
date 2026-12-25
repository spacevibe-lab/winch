// What the fixture home lacks of the approved Inbox picture (LB7): a limit that runs out too fast and caches worth a look.
// Its missing scripts, failing hooks, whole-tool rules, gaps and the waiting session are its own.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { editProcesses, noSessions } from './activity-home'
import type { FixtureHome } from './fixture'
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
