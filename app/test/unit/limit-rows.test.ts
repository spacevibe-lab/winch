import { describe, expect, it } from 'vitest'
import { ago, buildLimits, midnights, needsSeconds, nextResets, resetsIn, shareHint, shareText, tightest, windowName } from '../../src/renderer/src/limits/limit-rows'
import type { LimitsEntry, LimitsWindow, RegistryAgent } from '../../src/shared/wire'

const NOW = 1_800_000_000
const HOUR = 3600
const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const AGENTS: RegistryAgent[] = [{ id: 'claude', name: 'Claude Code', supports }, { id: 'codex', name: 'Codex', supports }]

const win = (usedPercent: number, hours: number, over: Partial<LimitsWindow> = {}): LimitsWindow => ({
  id: 'weekly_all', minutes: 10_080, scope: null, usedPercent, resetsAt: NOW + hours * HOUR, active: true, current: hours > 0, ...over,
})
const entry = (windows: LimitsWindow[], over: Partial<LimitsEntry> = {}): LimitsEntry => ({ cli: 'claude', state: 'measured', plan: null, source: 'claudeCache', at: NOW - 60, windows, ...over })
const rows = (windows: LimitsWindow[], over?: Partial<LimitsEntry>) => buildLimits([entry(windows, over)], AGENTS, NOW)[0].windows
const row = (w: LimitsWindow, over?: Partial<LimitsEntry>) => rows([w], over)[0]

describe('buildLimits', () => {
  it('shows the share left, and calls a window that was reset unknown, never 0 or 100', () => {
    expect(row(win(38, 42))).toMatchObject({ name: 'Weekly', scope: 'All models', left: 62, timeLeft: 25 })
    const passed = row(win(96, -1))
    expect(passed).toMatchObject({ left: null, tone: null, timeLeft: null })
    expect([shareText(passed), resetsIn(passed, NOW)]).toEqual(['?', 'Passed'])
    // The core said "current" but the reset has passed since.
    expect(row(win(96, -0.01, { current: true })).left).toBeNull()
  })

  it('judges pace once a tenth of the window has passed, and 5% left always', () => {
    const at = (left: number, timeLeft: number) => row(win(100 - left, timeLeft * 1.68))
    expect(at(22, 25)).toMatchObject({ tone: null, behind: false }) // 3 points behind
    expect(at(21, 25)).toMatchObject({ tone: 'warn', behind: true })
    expect(at(10, 25)).toMatchObject({ tone: 'warn' }) // 15 points
    expect(at(9, 25)).toMatchObject({ tone: 'bad', behind: true })
    expect(at(50, 95)).toMatchObject({ tone: null, behind: false }) // too early to say
    expect(at(5, 2)).toMatchObject({ tone: 'bad', behind: false })
    expect(at(6, 2)).toMatchObject({ tone: null })
    expect(row(win(96, 42, { minutes: null }))).toMatchObject({ tone: 'bad', timeLeft: null })
    // Judged as written: 5.4% reads "5%" and is red; a share left of 0.4% is not 0%.
    expect(row(win(94.6, 2))).toMatchObject({ left: 5, tone: 'bad' })
    expect(shareText(row(win(99.6, 42)))).toBe('1%')
  })

  it('never judges a reading of 6 hours or more', () => {
    expect(row(win(96, 42), { at: NOW - 6 * HOUR })).toMatchObject({ left: 4, tone: null, behind: false })
    expect(row(win(96, 42), { at: NOW - 6 * HOUR + 1 }).tone).toBe('bad')
  })

  it('says Over past the limit, and 0% at it', () => {
    expect(shareText(row(win(103, 42)))).toBe('Over')
    expect(shareText(row(win(100, 42)))).toBe('0%')
    expect(shareHint(row(win(88, 42)))).toBe('12% left, 25% of the time to go')
  })

  it('leaves out agents that are not here or not in the registry, and windows that do not apply', () => {
    const agents = buildLimits([entry([win(1, 1, { active: false })]), entry([], { cli: 'codex', state: 'notInstalled', at: null }), entry([], { cli: 'gemini', state: 'notMeasurable', at: null })], AGENTS, NOW)
    expect(agents).toMatchObject([{ id: 'claude', windows: [], note: 'No usage window applies right now.' }])
    expect(buildLimits([entry([], { cli: 'codex', state: 'notRecorded', at: null, plan: 'pro' })], AGENTS, NOW)[0]).toMatchObject({ plan: 'Pro', stale: false, note: 'No reading yet. Codex records one with its next reply.' })
  })

  it('names the tightest window it knows', () => {
    const [agent] = buildLimits([entry([win(99, -1), win(66, 42), win(88, 42, { scope: 'Opus' })])], AGENTS, NOW)
    expect(tightest(agent)?.scope).toBe('Opus')
    expect(tightest(buildLimits([entry([win(99, -1)])], AGENTS, NOW)[0])).toBeNull()
    expect(tightest(buildLimits([entry([win(100, 42), win(103, 42, { scope: 'Opus' })])], AGENTS, NOW)[0])?.scope).toBe('Opus')
  })

  it('never calls a scoped window without a name "All models", and keeps two of them apart', () => {
    const [a, b] = rows([win(1, 42, { id: 'weekly_scoped' }), win(2, 42, { id: 'weekly_scoped' })])
    expect([a.scope, b.scope]).toEqual(['Some models', 'Some models'])
    expect(a.key).not.toBe(b.key)
  })

  it('keeps a reset no date can hold within what can be written', () => {
    expect(() => new Intl.DateTimeFormat('en').format(row(win(1, 1, { resetsAt: 9e15 })).resetsAt * 1000)).not.toThrow()
  })
})

describe('times', () => {
  it('counts down only the last hour of a 5-hour or weekly window', () => {
    const text = (w: LimitsWindow) => resetsIn(row(w), NOW)
    expect(text(win(1, 42 / 60 + 17 / 3600))).toBe('42:17')
    expect(text(win(1, 1))).toBe('1:00:00')
    expect(text(win(1, 0.5, { scope: 'Opus' }))).toBe('30:00')
    expect(text(win(1, 0.5, { minutes: 43_200 }))).toBe('30m')
    expect(text(win(1, 2.25))).toBe('2h 15m')
    expect(text(win(1, 42.5))).toBe('1d 18h')
    const seconds = (w: LimitsWindow) => needsSeconds(buildLimits([entry([w])], AGENTS, NOW), NOW)
    expect([seconds(win(1, 0.5)), seconds(win(1, 1.01)), seconds(win(1, 1.1)), seconds(win(1, -0.1))]).toEqual([true, true, false, false])
  })

  it('says how old a reading is, and names windows of any length', () => {
    expect([0, 720, 9 * HOUR, 50 * HOUR].map((s) => ago(NOW - s, NOW))).toEqual(['just now', '12m ago', '9h ago', '2d ago'])
    expect([300, 1440 * 30, null].map((minutes) => windowName({ id: 'some_window:x', minutes }))).toEqual(['5-hour', '30-day', 'Some window'])
  })
})

describe('nextResets', () => {
  const of = (...windows: LimitsWindow[]) => nextResets(buildLimits([entry(windows)], AGENTS, NOW)[0], NOW)
  it('puts windows reset together on one dot, and leaves out what is past or beyond the week', () => {
    expect(of(win(1, 42), win(1, 42, { scope: 'Opus' }), win(1, 2, { minutes: 300 }), win(1, -1), win(1, 200)).map((r) => r.names)).toEqual(['5-hour', 'Weekly'])
    expect(of(win(1, 42), win(1, 90, { scope: 'Opus' })).map((r) => r.names)).toEqual(['Weekly', 'Weekly Opus'])
  })
  it('moves words that would cover others to the next line, and turns them at the end of the axis', () => {
    expect(of(win(1, 2, { minutes: 300 }), win(1, 12), win(1, 60, { minutes: 1440 })).map((r) => r.level)).toEqual([0, 1, 0])
    expect(of(win(1, 160))[0]).toMatchObject({ flip: true, level: 0 })
  })
  it('has the midnights of the week in order', () => {
    const days = midnights(NOW)
    expect(days.length).toBeGreaterThanOrEqual(6)
    expect(days.every((d, i) => new Date(d.at * 1000).getHours() === 0 && (i === 0 || d.from > days[i - 1].from))).toBe(true)
  })
})
