// The usage-limit records the fixture home lacks: Claude Code's usage cache and a Codex log line.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from './fixture'

const MIN = 60_000
const HOUR = 60 * MIN

export interface FixtureWindow {
  used: number
  resetsIn: number // hours from now, negative when it has passed
  minutes: 300 | 10080
  scope?: string
  active?: boolean
}

export function writeClaudeLimits(home: FixtureHome, readAgo: number, windows: FixtureWindow[]): void {
  const now = Date.now()
  const limits = windows.map((w) => ({
    kind: w.minutes === 300 ? 'session' : w.scope ? 'weekly_scoped' : 'weekly_all',
    group: w.minutes === 300 ? 'session' : 'weekly',
    percent: w.used,
    severity: 'normal',
    resets_at: new Date(now + w.resetsIn * HOUR).toISOString(),
    scope: w.scope ? { model: { id: null, display_name: w.scope }, surface: null } : null,
    is_active: w.active ?? true,
  }))
  writeFileSync(join(home.dir, '.claude', '.claude.json'), JSON.stringify({ cachedUsageUtilization: { fetchedAtMs: now - readAgo * HOUR, utilization: { limits } } }))
}

export function writeCodexLimits(home: FixtureHome, readAgo: number, windows: [FixtureWindow, FixtureWindow]): void {
  const now = Date.now()
  const [primary, secondary] = windows.map((w) => ({ used_percent: w.used, window_minutes: w.minutes, resets_at: Math.floor((now + w.resetsIn * HOUR) / 1000) }))
  const dir = join(home.dir, '.codex', 'sessions', '2026', '12', '24')
  mkdirSync(dir, { recursive: true })
  const line = { timestamp: new Date(now - readAgo * HOUR).toISOString(), type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: { primary, secondary, plan_type: 'plus' } } }
  writeFileSync(join(dir, 'rollout-limits.jsonl'), `${JSON.stringify(line)}\n`)
}

// What the approved drawing shows (LM1).
export function writeTypicalLimits(home: FixtureHome): void {
  writeClaudeLimits(home, 0.2, [
    { used: 38, resetsIn: 2.24, minutes: 300 },
    { used: 66, resetsIn: 42.7, minutes: 10080 },
    { used: 88, resetsIn: 42.7, minutes: 10080, scope: 'Opus' },
  ])
  writeCodexLimits(home, 0.06, [
    { used: 12, resetsIn: 3.76, minutes: 300 },
    { used: 29, resetsIn: 116.7, minutes: 10080 },
  ])
}

// Reset passed, nearly used up and counting, over the limit; Codex read long ago.
export function writeEdgeLimits(home: FixtureHome): void {
  writeClaudeLimits(home, 1, [
    { used: 40, resetsIn: -0.2, minutes: 300 },
    { used: 96, resetsIn: 0.7, minutes: 10080 },
    { used: 103, resetsIn: 0.7, minutes: 10080, scope: 'Opus' },
  ])
  writeCodexLimits(home, 9, [
    { used: 90, resetsIn: -5, minutes: 300 },
    { used: 60, resetsIn: 116, minutes: 10080 },
  ])
}
