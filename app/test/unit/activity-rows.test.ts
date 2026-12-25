import { describe, expect, it } from 'vitest'
import type { ActivityFailure, ActivityReport, ActivitySession, InventoryHook } from '../../src/shared/wire'
import {
  costSummary,
  costText,
  countFailures,
  countSessions,
  failureRows,
  filterFailures,
  filterSessions,
  missingSessions,
  projectsOf,
  projectText,
  sessionRows,
  shortSpan,
} from '../../src/renderer/src/activity/activity-rows'

const MIN = 60_000
const session = (over: Partial<ActivitySession>): ActivitySession => ({
  cli: 'claude', id: 's1', title: 'Fix it', project: 'web', pid: 1, state: 'running', stateReason: '', reasonCode: null, currentTool: null,
  ageMs: 5 * MIN, lastWriteAgoMs: MIN, cost: { usd: 1, estimated: true }, costNote: null, ...over,
})
const failure = (over: Partial<ActivityFailure>): ActivityFailure => ({
  kind: 'command', cli: 'claude', key: 'k', title: 'pnpm tsc', count: 1, exit: 1, reason: 'Exit 1', projects: ['web'], sessions: 1,
  first: '2026-12-20T10:00:00Z', last: '2026-12-20T10:00:00Z', laterPass: null, hook: null, ...over,
})
const report = (over: Partial<ActivityReport>): ActivityReport => ({ sessions: [], failures: [], unmeasurable: [], stats: { logs: 0, truncated: 0 }, ...over })
const same = (text: string) => text

describe('sessions', () => {
  it('lists what waits first, the longest wait on top, then the oldest, and leaves out what has ended', () => {
    const rows = sessionRows(report({
      sessions: [
        session({ id: 'new', ageMs: MIN }),
        session({ id: 'ended', state: 'ended' }),
        session({ id: 'old', ageMs: 60 * MIN }),
        session({ id: 'unread', ageMs: null, lastWriteAgoMs: null, state: 'unmeasurable' }),
        session({ id: 'asked', state: 'waiting', lastWriteAgoMs: MIN, ageMs: 90 * MIN }),
        session({ id: 'askedLongAgo', state: 'waiting', lastWriteAgoMs: 9 * MIN }),
        session({ id: 'rests', state: 'idle' }),
      ],
    }))
    expect(rows.map((r) => r.session.id)).toEqual(['askedLongAgo', 'asked', 'old', 'new', 'rests', 'unread'])
    expect(countSessions(rows)).toEqual({ all: 6, waiting: 2, running: 2, idle: 1, unmeasurable: 1, longestWait: 9 * MIN })
  })

  it('says what a session works on: the target, else the tool, and nothing while it waits', () => {
    const now = (over: Partial<ActivitySession>) => sessionRows(report({ sessions: [session(over)] }))[0].now
    expect(now({ currentTool: { name: 'Bash', target: 'pnpm test' } })).toBe('pnpm test')
    expect(now({ currentTool: { name: 'mcp__docs__search', target: '' } })).toBe('mcp__docs__search')
    expect(now({ state: 'waiting', currentTool: { name: 'AskUserQuestion', target: '' } })).toBeNull()
    expect(now({})).toBeNull()
  })

  it('names a Codex process with no thread yet, and can stop it', () => {
    const [row] = sessionRows(report({ sessions: [session({ cli: 'codex', id: 'pid:52003:179', title: '2026-12-24 · pid 52003', project: null })] }))
    expect(row.title).toBe('New session')
    expect(projectText(row.session)).toBe('No project yet')
    expect(row.stopBlocked).toBeNull()
  })

  it('claims nothing about a Codex process it could not check', () => {
    const over = { cli: 'codex', id: 'pid:52001:unknown', title: '2026-12-24 · pid 52001', project: null, state: 'unmeasurable', reasonCode: 'codex-process-unknown' } as const
    const [row] = sessionRows(report({ sessions: [session(over)] }))
    expect(row.title).toBe('2026-12-24 · pid 52001')
    expect(projectText(row.session)).toBe('Project not known')
    expect(row.stopBlocked).toContain('could not be checked')
    expect(missingSessions(report({}))).toBeNull()
    expect(missingSessions(report({ unmeasurable: [{ cli: 'codex', code: 'codex-process-unknown', text: 'The check failed.' }] }))).toBe('The check failed.')
  })

  it('offers no Stop where two processes have one session id', () => {
    const rows = sessionRows(report({ sessions: [session({ pid: 1 }), session({ pid: 2 }), session({ id: 'other', pid: 3 }), session({ id: 'other', pid: 4, state: 'ended' })] }))
    expect(new Set(rows.map((r) => r.key)).size).toBe(3)
    expect(rows.map((r) => [r.session.pid, r.stopBlocked !== null])).toEqual(expect.arrayContaining([[1, true], [2, true], [3, false]]))
  })

  it('adds up only the costs it knows, and never shows 0 for an unknown one', () => {
    const of = (...costs: (number | null)[]) => costSummary(sessionRows(report({ sessions: costs.map((usd, i) => session({ id: `${i}`, cost: usd === null ? null : { usd, estimated: true } })) })))
    expect(of(1.25, 0.5)).toBe('About $1.75 so far in 2 sessions, at API rates')
    expect(of(1.25, null)).toBe('About $1.25 so far in 1 of 2 sessions, at API rates')
    expect(of(null)).toBe('Cost is not known for 1 session')
    expect(costText(0.004)).toBe('<$0.01')
    expect(costText(0)).toBe('$0.00')
  })

  it('filters by state, project and text', () => {
    const rows = sessionRows(report({ sessions: [session({ id: 'a' }), session({ id: 'b', state: 'idle', project: 'api', title: 'Add limits' })] }))
    expect(filterSessions(rows, 'idle', null, '')).toHaveLength(1)
    expect(filterSessions(rows, 'all', 'web', '')[0].session.id).toBe('a')
    expect(filterSessions(rows, 'all', null, ' LIMITS ')[0].session.id).toBe('b')
    expect(filterSessions(rows, 'running', 'api', '')).toEqual([])
    expect(projectsOf(['web', null, 'api', 'web'])).toEqual([{ name: 'api', count: 1 }, { name: 'web', count: 2 }])
  })
})

describe('failures', () => {
  const hook = { hash: 'h1', command: "sh '/home/x/.claude/scripts/block-env.sh'", paths: ['/home/x/.claude/scripts/block-env.sh'] } as InventoryHook
  const rows = failureRows(
    report({
      failures: [
        failure({ key: 'passed', laterPass: '2026-12-24T10:00:00Z', last: '2026-12-24T09:00:00Z' }),
        failure({ key: 'older' }),
        failure({ key: 'h1', kind: 'hook', title: hook.command, last: '2026-12-22T09:00:00Z', projects: ['api'], hook: { hash: 'h1', event: 'PreToolUse' } }),
        failure({ key: 'h2', kind: 'hook', title: "sh '/home/x/gone.sh'", last: '2026-12-19T09:00:00Z', hook: { hash: 'h2', event: 'Stop' } }),
      ],
    }),
    [hook],
    (text) => text.replace('/home/x/', '~/'),
  )

  it('puts commands that still fail first, then hooks, of which no later pass is known, and names a hook as the Hooks page does', () => {
    expect(rows.map((r) => r.failure.key)).toEqual(['older', 'h1', 'h2', 'passed'])
    expect(rows.map((r) => r.name)).toEqual(['pnpm tsc', 'block-env.sh', "sh '~/gone.sh'", 'pnpm tsc'])
    expect(countFailures(rows)).toEqual({ all: 4, failing: 1, passed: 1, command: 2, hook: 2 })
  })

  it('never calls a hook still failing', () => {
    expect(rows.map((r) => r.since)).toEqual(['failing', 'unknown', 'unknown', 'passed'])
    expect(filterFailures(rows, 'failing', null, '')).toHaveLength(1)
  })

  it('filters by what happened since, kind, project and text', () => {
    expect(filterFailures(rows, 'passed', null, '')).toHaveLength(1)
    expect(filterFailures(rows, 'hook', 'api', '')).toHaveLength(1)
    expect(filterFailures(rows, 'all', null, 'GONE')).toHaveLength(1)
  })

  it('leaves the text alone when there is no home to shorten', () => {
    expect(failureRows(report({ failures: [failure({})] }), [], same)[0].name).toBe('pnpm tsc')
  })
})

it('writes a span as one figure and a letter', () => {
  expect([0, 59_999, MIN, 59 * MIN, 60 * MIN, 24 * 60 * MIN, 49 * 60 * MIN].map(shortSpan)).toEqual(['<1m', '<1m', '1m', '59m', '1h', '1d', '2d'])
})
