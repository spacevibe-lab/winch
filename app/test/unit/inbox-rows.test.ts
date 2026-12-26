import { describe, expect, it } from 'vitest'
import type { SessionRow } from '../../src/renderer/src/activity/activity-rows'
import { buildFindings, groupHooks, hash, jobHint, keptAs, STORAGE_FROM, storedId, type InboxInput } from '../../src/renderer/src/inbox/inbox-rows'
import { buildLimits } from '../../src/renderer/src/limits/limit-rows'
import type { ActivitySession, CleanScan, InventoryHook, InventoryItem, LoadoutRows, RegistryAgent } from '../../src/shared/wire'

const NOW = new Date('2026-12-24T10:00:00Z')
const seconds = NOW.getTime() / 1000
const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const registry: RegistryAgent[] = [{ id: 'claude', name: 'Claude Code', supports }, { id: 'codex', name: 'Codex', supports }]
const folder = (id: string) => ({ path: `/h/.${id}/skills`, realPath: `/h/.${id}/skills`, kind: 'skill' as const, readBy: [id], ownedBy: id, copyTarget: true })
const skill = (name: string, sessions = 0): InventoryItem =>
  ({
    id: name, cli: 'claude', kind: 'skill', name, description: 'd', key: `skill::${name}`, entry: name, folder: '/h/.claude/skills', path: `/h/.claude/skills/${name}`, realPath: `/h/.claude/skills/${name}`,
    owner: 'user', scope: 'global', project: null, removable: true, cliCells: { claude: { state: 'counted', sessions, days: [], last: sessions > 0 ? '2026-12-23' : null }, codex: { state: 'missing' } },
  }) as unknown as InventoryItem
const rowsWith = (...items: InventoryItem[]): LoadoutRows => ({ usage: 'ready', items, hooks: [], events: {}, extraItems: [], problems: [], extraProblems: [], folders: [folder('claude'), folder('codex')], roots: { claude: '/h/.claude', codex: '/h/.codex' } })
const NONE: InboxInput = { rows: null, registry, scanFailed: false, files: [], limits: [], sessions: [], sessionsAt: 0, scan: null }
const find = (over: Partial<InboxInput>, now = NOW) => buildFindings({ ...NONE, ...over }, now)

const waiting = (wroteAgo: number | null) =>
  [{ key: 'claude:s1:1', state: 'waiting', title: 'Pick a schema', now: null, stopBlocked: null, session: { cli: 'claude', id: 's1', project: '/h/work/api', lastWriteAgoMs: wroteAgo } as ActivitySession }] as SessionRow[]
const weekly = (resetsAt: number) => buildLimits([{ cli: 'claude', state: 'measured', plan: null, source: null, at: seconds - 60, windows: [{ id: 'weekly_all', minutes: 10_080, scope: null, usedPercent: 97, resetsAt, active: true, current: true }] }], registry, seconds)
const caches = (bytes: number, lock: CleanScan['clis'][0]['locks']['caches'] = null): CleanScan => ({
  clis: [{ cli: 'codex', logs: { state: 'measured', buckets: [] }, caches: [{ id: 'codex:cache', path: '/h/.codex/cache', entries: 1, files: 1, bytes }], locks: { logs: null, caches: lock } }],
  items: [],
})

const deadHook = (event: string, path: string, project: string | null = null): InventoryHook =>
  ({
    id: `${event}|${path}|${project}`, key: `${event}|sh ${path}`, cli: 'codex', event, matcher: null, command: `sh ${path}`, timeout: null, async: false, owner: 'user', removable: !project,
    dead: true, paths: [path], hash: `${event}|${path}`, file: project ? `${project}/.codex/hooks.json` : '/h/.codex/hooks.json', scope: project ? 'project' : 'global', project, cliCells: { codex: { state: 'unmeasurable' } },
  }) as unknown as InventoryHook
const hooksOf = (...hooks: InventoryHook[]) => find({ rows: { ...rowsWith(), hooks, events: { codex: ['Start', 'Stop'] } } })

describe('hooks of one missing script', () => {
  const deck = [deadHook('Start', '/d/deck.sh'), deadHook('Stop', '/d/deck.sh'), deadHook('Stop', '/w/api/deck.sh', '/w/api')]

  it('are one row, and a script one hook calls keeps the row of its hook', () => {
    const rows = groupHooks(hooksOf(...deck, deadHook('Stop', '/d/other.sh')))
    expect(rows.map((f) => [f.name, f.state.text, f.members?.length])).toEqual([['deck.sh', '3', 3], ['other.sh', 'Missing', undefined]])
    expect(rows[0]).toMatchObject({ why: 'Called by 3 hooks, but its 2 files are missing', where: { text: '2 places' } })
    expect(rows[0].members!.map((m) => [m.name, m.why])).toEqual([['Start', 'sh /d/deck.sh'], ['Stop', 'sh /d/deck.sh'], ['Stop', 'sh /w/api/deck.sh']])
    expect(jobHint(rows, 'control')).toBe('2 scripts missing')
  })

  it('are not said to be called when their agent does not run them', () => {
    const off = { ...deck[0], off: { why: 'hook', file: '/h/.codex/config.toml' } } as InventoryHook
    const hooks = [deck[0], { ...off, id: 'off', key: 'off', event: 'Stop', hash: 'off' }]
    const folders = [{ ...folder('codex'), path: '/h/.codex/hooks.json', realPath: '/h/.codex/hooks.json', kind: 'hook' as const }]
    expect(find({ rows: { ...rowsWith(), hooks, folders, events: { codex: ['Start', 'Stop'] } } }).map((f) => f.why).sort()).toEqual(['Called on Start, but its script is missing', 'Does not run now, and its script is missing'])
  })

  it('stay kept with their script, also one that calls it later, and not one whose own file went missing later', () => {
    const [row] = groupHooks(hooksOf(...deck.slice(0, 2)))
    const kept = [storedId(row)]
    expect(kept[0].length).toBeLessThan(1024)
    const later = hooksOf(...deck.slice(0, 2), deadHook('Start', '/d/deck.sh', '/w/web'), deck[2])
    expect(later.map((f) => keptAs(f, kept).length > 0)).toEqual([true, true, true, false])
    // Down to one hook, it is still kept.
    expect(keptAs(hooksOf(deck[0])[0], kept)).toEqual(kept)
  })
})

describe('Keep', () => {
  it('holds for the same wait read twice, and not for the next one', () => {
    const [first] = find({ sessions: waiting(180_000), sessionsAt: NOW.getTime() })
    const kept = [storedId(first)]
    const later = new Date(NOW.getTime() + 60_000)
    const [again] = find({ sessions: waiting(238_500), sessionsAt: later.getTime() }, later)
    expect(keptAs(again, kept)).toEqual(kept)
    const soon = new Date(NOW.getTime() - 160_000) // answered, and the next question came 20 seconds after the first
    const [next] = find({ sessions: waiting(0), sessionsAt: soon.getTime() }, soon)
    expect(keptAs(next, kept)).toEqual([])
  })

  it('holds for a limit window until the next one', () => {
    const at = seconds + 3600
    const kept = [storedId(find({ limits: weekly(at) })[0])]
    expect(keptAs(find({ limits: weekly(at + 5) })[0], kept)).toEqual(kept)
    expect(keptAs(find({ limits: weekly(at + 7 * 86_400) })[0], kept)).toEqual([])
    // Another window ended, so this one has another place in the agent's list.
    const [moved] = weekly(at)
    const limits = [{ ...moved, windows: moved.windows.map((w) => ({ ...w, key: 'claude:5:weekly_all' })) }]
    expect(keptAs(find({ limits })[0], kept)).toEqual(kept)
  })

  it('ends for a list of names when another one joins it', () => {
    const kept = find({ rows: rowsWith(skill('one', 3)) }).map(storedId)
    expect(kept).toHaveLength(1)
    expect(find({ rows: rowsWith(skill('one', 4)) }).flatMap((f) => keptAs(f, kept))).toEqual(kept)
    expect(find({ rows: rowsWith(skill('one', 3), skill('two', 3)) }).flatMap((f) => keptAs(f, kept))).toEqual([])
  })

  it('holds for a list of names that gets shorter', () => {
    const kept = [storedId(find({ rows: rowsWith(skill('one', 3), skill('two', 3), skill('three', 3)) })[0])]
    expect(find({ rows: rowsWith(skill('three', 3), skill('one', 3)) }).flatMap((f) => keptAs(f, kept))).toEqual(kept)
  })

  it('gives every id of a list that was kept again after it had grown', () => {
    const [a, b, c] = ['one', 'two', 'three'].map((name) => skill(name, 3))
    const kept = [rowsWith(a, b), rowsWith(a, b, c)].map((rows) => storedId(find({ rows })[0]))
    expect(keptAs(find({ rows: rowsWith(a, b) })[0], kept)).toEqual(kept)
    expect(keptAs(find({ rows: rowsWith(a, b, c) })[0], kept)).toEqual([kept[1]])
  })

  it('stores at most 1024 bytes for a very long list, which any change then ends', () => {
    const many = Array.from({ length: 300 }, (_, i) => skill(`skill-${i}`, 3))
    for (const n of [200, 300]) expect(storedId(find({ rows: rowsWith(...many.slice(0, n)) })[0]).length).toBeLessThan(1024)
    const kept = [storedId(find({ rows: rowsWith(...many) })[0])]
    expect(keptAs(find({ rows: rowsWith(...many) })[0], kept)).toEqual(kept)
    expect(keptAs(find({ rows: rowsWith(...many.slice(1)) })[0], kept)).toEqual([])
  })

  it('ends for old logs and caches once their size has doubled', () => {
    const at = (bytes: number) => find({ rows: rowsWith(), scan: caches(bytes) })[0]
    const kept = [storedId(at(199_000_000))]
    for (const bytes of [110_000_000, 201_000_000, 397_000_000]) expect(keptAs(at(bytes), kept)).toEqual(kept)
    expect(keptAs(at(398_000_000), kept)).toEqual([])
  })

  it('stores an id that is short and holds no command or path', () => {
    expect(hash('/h/.claude curl -H "Bearer x"')).toMatch(/^[0-9a-z]{1,11}$/)
    expect(hash('a')).not.toBe(hash('b'))
  })
})

describe('what counts', () => {
  it('lists what an agent lacks and what never ran, each with the number its page shows', () => {
    const findings = find({ rows: rowsWith(skill('used', 3), skill('unused')) })
    expect(findings.map((f) => [f.job, f.name, f.state.text, f.why])).toEqual([
      ['balance', 'Skills missing in Codex', '2', 'used, unused'],
      ['clean', 'Skills that never ran', '1', 'unused'],
    ])
    expect(jobHint(findings, 'balance')).toBe('2 missing')
  })

  it('leaves out old logs and caches that are small or in use', () => {
    const rows = rowsWith()
    expect(find({ rows, scan: caches(STORAGE_FROM) })).toHaveLength(1)
    expect(find({ rows, scan: caches(STORAGE_FROM - 1) })).toHaveLength(0)
    expect(find({ rows, scan: caches(STORAGE_FROM, { reason: 'processes', sessions: [], message: '' }) })).toHaveLength(0)
  })

  it('does not guess how long a session has waited', () => {
    expect(find({ sessions: waiting(null) })[0]).toMatchObject({ keep: { mark: null }, state: { text: 'Waiting', hint: 'Waiting for you' } })
  })
})
