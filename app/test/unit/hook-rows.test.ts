import { describe, expect, it } from 'vitest'
import { buildHookRows, canRemoveHook, countHooks, eventOrder, filterHooks, hookName, hookNames, idsOf, isNew, knownCount, lastRun, offSlots, removableDead, removalsByFile, runsText, weekBars, whyOff } from '../../src/renderer/src/hooks/hook-rows'
import type { Folder, HookCell, InventoryHook, LoadoutRows, RegistryAgent } from '../../src/shared/wire'

const NOW = new Date('2026-12-22T01:00:00Z')
const supports = { skill: true, agent: true, hook: true, rule: true, logs: true, limits: true }
const AGENTS: RegistryAgent[] = [
  { id: 'claude', name: 'Claude Code', supports },
  { id: 'codex', name: 'Codex', supports },
]
const SETTINGS = '/h/.claude/settings.json'
const CODEX = '/h/.codex/hooks.json'
const folder = (path: string, ownedBy: string): Folder => ({ path, realPath: path, kind: 'hook', readBy: [ownedBy], ownedBy, copyTarget: true })
const EVENTS = { claude: ['SessionStart', 'PreToolUse', 'Notification', 'Stop', 'SessionEnd'], codex: ['SessionStart', 'PreToolUse', 'Interrupt', 'Stop', 'SessionEnd'] }

const ran = (runs: number, last: string | null, errorsLast7Days = 0, note?: string): HookCell => ({ state: 'counted', runs, errors: errorsLast7Days, errorsLast7Days, last7Days: [], last, note })
const missing: HookCell = { state: 'missing' }
const unmeasurable: HookCell = { state: 'unmeasurable', reason: 'Codex does not log hook runs' }

function hook(cli: string, event: string, command: string, more: Partial<InventoryHook> = {}): InventoryHook {
  const hash = `${event}|${command}`
  return {
    id: `${cli}:hook:${more.owner ?? ''}|${hash}|${more.matcher ?? ''}|${more.project ?? ''}|${more.file ?? ''}`,
    cli, event, command, hash,
    matcher: null, owner: 'user', removable: !more.project && !more.owner, dead: false, paths: [], async: false,
    file: cli === 'claude' ? SETTINGS : CODEX,
    scope: more.project ? 'project' : 'global', project: null,
    key: `hook:${more.project ?? ''}:${hash}`,
    cliCells: cli === 'claude' ? { claude: ran(3, '2026-12-21'), codex: missing } : { claude: missing, codex: unmeasurable },
    ...more,
  }
}
const loadout = (hooks: InventoryHook[], folders = [folder(SETTINGS, 'claude'), folder(CODEX, 'codex')]): LoadoutRows => ({
  usage: 'ready', items: [], hooks, events: EVENTS, extraItems: [], problems: [], extraProblems: [], folders, roots: {},
})
const rowsOf = (...hooks: InventoryHook[]) => buildHookRows(loadout(hooks), AGENTS)

describe('names', () => {
  it.each([
    ["sh '/h/my scripts/guard.sh' --fast", ['/h/my scripts/guard.sh'], 'guard.sh'],
    ['~/.claude/hooks/block-env-edit.sh', [], 'block-env-edit.sh'],
    ['python3 "${CLAUDE_PLUGIN_ROOT}/hooks/security_reminder.py"', [], 'security_reminder.py'],
    ['prettier --write "$FILE"', [], 'prettier --write "$FILE"'],
    ['curl -s https://hooks.example.com/notify', [], 'curl -s https://hooks.example.com/notify'],
  ])('%s', (command, paths, name) => expect(hookName({ command, paths })).toBe(name))
})

it('puts an event only Codex has before the one that follows it there, and an unknown event last', () => {
  expect(eventOrder(EVENTS)).toEqual(['SessionStart', 'PreToolUse', 'Notification', 'Interrupt', 'Stop', 'SessionEnd'])
  expect(rowsOf(hook('claude', 'NewEvent', 'a'), hook('claude', 'Stop', 'b'), hook('codex', 'Interrupt', 'c')).map((r) => r.event)).toEqual(['Interrupt', 'Stop', 'NewEvent'])
})

describe('with Codex turned off (MC3)', () => {
  const [CLAUDE, OFF] = AGENTS
  const build = (hooks: InventoryHook[], folders?: Folder[]) => buildHookRows({ ...loadout(hooks, folders), off: [OFF] }, [CLAUDE])

  it('leaves out its hooks and its slot', () => {
    const rows = build([hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x'), hook('codex', 'Stop', 'y')])
    expect(rows.map((r) => [r.name, r.slots.map((s) => s.agent.id), r.slots[0].offToo, r.offHas, r.slots[0].toggle])).toEqual([
      ['x', ['claude'], [], true, { does: 'ask', agents: ['claude'], why: 'no other agent that is on has it' }],
    ])
  })

  it('names it before a removal from a file it reads too', () => {
    const linked = [folder(SETTINGS, 'claude'), { ...folder(CODEX, 'codex'), realPath: SETTINGS }]
    const [row] = build([hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x')], linked)
    expect(row.slots[0]).toMatchObject({ offToo: ['Codex'], toggle: { does: 'ask', agents: ['claude'], why: 'Codex, turned off in Winch, reads the same file' } })
  })
})

describe('a hook its agent does not run', () => {
  const all = { why: 'all' as const, file: SETTINGS, runsIn: ['/h/work/a'] }
  const waits = { why: 'untrusted' as const, file: '/h/.codex/config.toml' }

  it('is marked for that agent only, and counted', () => {
    const rows = rowsOf(hook('claude', 'Stop', 'x', { off: all }), hook('codex', 'Stop', 'x'), hook('codex', 'Stop', 'y', { off: waits }), hook('claude', 'Stop', 'z'))
    expect(rows.map((r) => offSlots(r).map((s) => [s.agent.id, s.look]))).toEqual([[['claude', 'off']], [['codex', 'waiting']], []])
    expect(countHooks(rows, NOW).notRunning).toBe(2)
    expect(filterHooks(rows, { kind: 'notRunning' }, '', NOW).map((r) => r.name)).toEqual(['x', 'y'])
  })

  it('is not marked while another copy of it runs', () => {
    const [row] = rowsOf(hook('codex', 'Stop', 'x', { off: waits }), hook('codex', 'Stop', 'x', { file: '/h/.codex/config.toml', removable: false }))
    expect(offSlots(row)).toEqual([])
  })

  it('says why', () => {
    const short = (t: string) => t.replace('/h/', '~/')
    expect(whyOff('Claude Code', all, short)).toBe('Every Claude Code hook is turned off in ~/.claude/settings.json, but not in ~/work/a')
    expect(whyOff('Codex', waits, short)).toBe('Codex does not run it until you review it with /hooks in Codex')
    expect(whyOff('Codex', { ...waits, why: 'hook' }, short)).toBe('Turned off in Codex, in ~/.codex/config.toml')
  })
})

it('shows a line break in a command that is its own name', () => {
  expect(hookName({ command: 'echo ok # lint\n  rm -rf x\n', paths: [] })).toBe('echo ok # lint ↵ rm -rf x')
})

describe('rows', () => {
  it('gives the same hook of both agents one row, and another matcher its own', () => {
    const cells = { claude: ran(1, null), codex: unmeasurable }
    const rows = rowsOf(
      hook('claude', 'PreToolUse', 'x', { matcher: 'Bash', cliCells: cells }),
      hook('claude', 'PreToolUse', 'x', { matcher: 'Edit', cliCells: cells }),
      hook('codex', 'PreToolUse', 'x', { matcher: 'Bash', cliCells: cells }),
    )
    expect(rows.map((r) => [r.matcher, r.slots.map((s) => s.state)])).toEqual([['Bash', ['has', 'has']], ['Edit', ['has', 'missing']]])
    expect(rows.every((r) => r.countShared)).toBe(true)
  })

  it('reads an empty matcher as none', () => {
    expect(rowsOf(hook('claude', 'Stop', 'x', { matcher: '' }), hook('codex', 'Stop', 'x'))).toHaveLength(1)
  })

  it('leaves the slot empty for an event the agent does not have and for a project hook of another agent', () => {
    const [a, b] = rowsOf(hook('claude', 'Notification', 'x'), hook('claude', 'Stop', 'y', { project: '/h/work/acme', file: '/h/work/acme/.claude/settings.json' }))
    expect([a.slots[1].state, a.slots[1].title]).toEqual(['notRead', 'no such event'])
    expect([b.slots[1].state, b.slots[1].title, b.readOnly]).toEqual(['notRead', 'set up for another agent in this project', 'project'])
  })

  it('offers a copy into Claude Code only', () => {
    const [stop, only] = rowsOf(hook('codex', 'Stop', 'x'), hook('claude', 'Stop', 'y'))
    expect(stop.slots[0]).toMatchObject({ state: 'missing', copyTo: SETTINGS, toggle: { does: 'copy' } })
    expect(only.slots[1]).toMatchObject({ state: 'missing', copyTo: null, toggle: { does: 'none', why: 'Winch does not add hooks to Codex' } })
    expect(rowsOf(hook('codex', 'Interrupt', 'x'))[0].slots[0].state).toBe('notRead')
  })

  it('asks before the last agent loses it or more than one copy goes, and acts at once otherwise', () => {
    expect(rowsOf(hook('claude', 'Stop', 'x'))[0].slots[0].toggle).toEqual({ does: 'ask', agents: ['claude'], why: 'no other agent has it' })
    const both = rowsOf(hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x'))[0]
    expect(both.slots.map((s) => s.toggle.does)).toEqual(['remove', 'remove'])
    const twice = rowsOf(hook('claude', 'Stop', 'x'), hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x'))[0]
    expect(twice.slots[0].toggle).toEqual({ does: 'ask', agents: ['claude'], why: '2 copies go' })
    expect(idsOf(twice, ['claude'])).toHaveLength(1)
  })

  it('switches nothing of a plugin or project', () => {
    const [row] = rowsOf(hook('claude', 'Stop', 'x', { owner: 'neon', file: '/p/hooks.json' }))
    expect(row.slots.map((s) => s.toggle)).toEqual(Array(2).fill({ does: 'none', why: 'Read-only: it belongs to a plugin' }))
  })

  it("joins a hook of Codex's config.toml to its row, and takes away only what stands in hooks.json", () => {
    const inline = { removable: false, file: '/h/.codex/config.toml' }
    const [only] = rowsOf(hook('codex', 'Stop', 'x', inline))
    expect(only).toMatchObject({ readOnly: 'config', slots: [{ state: 'missing', copyTo: SETTINGS, toggle: { does: 'copy' } }, { state: 'has', removable: false, toggle: { does: 'none' } }] })
    const [both, ...rest] = rowsOf(hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x'), hook('codex', 'Stop', 'x', inline))
    expect(rest).toEqual([])
    expect(both).toMatchObject({ readOnly: null, slots: [{ toggle: { does: 'remove' } }, { file: CODEX, keeps: inline.file, copies: 1, toggle: { does: 'remove' } }] })
    expect(idsOf(both, ['codex'])).toEqual([hook('codex', 'Stop', 'x').id])
    // Claude Code is not the last agent that has it.
    expect(rowsOf(hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x', inline))[0].slots.map((s) => s.toggle.does)).toEqual(['remove', 'none'])
  })

  it('asks first when another hook file of the agent could not be read', () => {
    const both = loadout([hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x')])
    const [row] = buildHookRows({ ...both, unreadable: { codex: ['hook'] } }, AGENTS)
    expect(row.slots.map((s) => [s.partlyRead, s.toggle.does])).toEqual([[false, 'remove'], [true, 'ask']])
  })

  it('says it does not know when the other hook file could not be read', () => {
    const [row] = rowsOf(hook('claude', 'Stop', 'x', { cliCells: { claude: ran(1, null), codex: { state: 'unknown' } } }))
    expect(row.slots[1].state).toBe('unknown')
    expect(row.slots[0].toggle).toMatchObject({ does: 'ask', why: 'no other agent is known to have it' })
  })

  it('does not claim a scan is running after one failed', () => {
    const scanning = hook('claude', 'Stop', 'x', { cliCells: { claude: { state: 'scanning' }, codex: missing } })
    expect(lastRun(buildHookRows(loadout([scanning]), AGENTS)[0], NOW).label).toBe('Scanning…')
    expect(lastRun(buildHookRows(loadout([scanning]), AGENTS, true)[0], NOW).label).toBe('Unmeasurable')
  })
})

it('counts and filters by errors, script, run state and event', () => {
  const cell = (c: HookCell) => ({ cliCells: { claude: c, codex: missing } })
  const rows = rowsOf(
    hook('claude', 'PreToolUse', 'today.sh', cell(ran(5, '2026-12-22', 2))),
    hook('claude', 'PreToolUse', 'old errors', cell({ ...ran(9, '2026-12-01'), errors: 4 } as HookCell)),
    hook('claude', 'Stop', 'dead', { ...cell(ran(0, null)), dead: true, paths: ['/h/x.sh'] }),
    hook('claude', 'Stop', 'project dead', { ...cell(ran(0, null)), dead: true, paths: ['/h/y.sh'], project: '/h/acme', file: '/h/acme/.claude/settings.json' }),
    hook('claude', 'Stop', 'new', cell(ran(0, null, 0, 'Added in the last 24 hours'))),
    hook('codex', 'Stop', 'codex'),
  )
  expect(countHooks(rows, NOW)).toEqual({
    global: 5, errors: 1, scriptMissing: 2, notRunning: 0, neverRan: 2, addedRecently: 1,
    events: [{ event: 'PreToolUse', count: 2 }, { event: 'Stop', count: 4 }],
  })
  expect(filterHooks(rows, { kind: 'event', event: 'Stop' }, 'DEAD', NOW).map((r) => r.command)).toEqual(['dead', 'project dead'])
  expect(removableDead(rows).map((r) => r.command)).toEqual(['dead'])
  expect(rows.filter((r) => !canRemoveHook(r)).map((r) => r.command)).toEqual(['project dead'])
})

it('does not know a 0 that an unread hook file could change', () => {
  const codex = { codex: ['hook' as const] }
  const counted = rowsOf(hook('claude', 'Stop', '~/a.sh', { cliCells: { claude: ran(2, null), codex: unmeasurable } }))
  expect([knownCount('scriptMissing', 0, counted, codex), knownCount('errors', 0, counted, codex), knownCount('scriptMissing', 2, counted, codex)]).toEqual([null, 0, 2])
  expect([knownCount('errors', 0, counted, { claude: ['hook'] }), knownCount('neverRan', 0, counted, { claude: ['hook'] })]).toEqual([null, null])
  expect([knownCount('scriptMissing', 0, counted, { codex: ['skill'] }), knownCount('scriptMissing', 0, counted)]).toEqual([0, 0])
})

it('does not know a figure of runs that nothing was measured for', () => {
  const codexOnly = rowsOf(hook('codex', 'Stop', '~/a.sh', { cliCells: { claude: { state: 'missing' }, codex: unmeasurable } }))
  const scanning = rowsOf(hook('claude', 'Stop', '~/a.sh', { cliCells: { claude: { state: 'scanning' }, codex: unmeasurable } }))
  for (const rows of [codexOnly, scanning]) {
    expect([knownCount('errors', 0, rows), knownCount('neverRan', 0, rows), knownCount('addedRecently', 0, rows), knownCount('scriptMissing', 0, rows)]).toEqual([null, null, null, 0])
  }
})

it('groups what goes by file, and shortens the names in a toast', () => {
  const rows = rowsOf(
    hook('claude', 'PreToolUse', '~/a.sh', { matcher: 'Edit' }),
    hook('claude', 'PreToolUse', '~/a.sh', { matcher: 'Edit' }),
    hook('claude', 'Stop', '~/b.sh'),
    hook('codex', 'Stop', '~/b.sh'),
  )
  const going = rows.flatMap((row) => row.slots.filter((s) => s.state === 'has').map((slot) => ({ row, slot })))
  expect(removalsByFile(going).map(([file, own]) => [file, own.map(({ row }) => row.name)])).toEqual([[SETTINGS, ['a.sh', 'b.sh']], [CODEX, ['b.sh']]])
  expect(going.map(runsText)).toEqual(['Runs on PreToolUse, for Edit · written 2 times', 'Runs on Stop', 'Runs on Stop'])
  expect(hookNames(rowsOf(...['a', 'b', 'c', 'd', 'e'].map((c) => hook('claude', 'Stop', c))))).toBe('a, b, c and 2 more')
  expect(hookNames(rowsOf(hook('claude', 'Stop', 'x'.repeat(80))))).toBe(`${'x'.repeat(59)}…`)
})

it('calls a hook new only while it has no runs', () => {
  expect([ran(0, null, 0, 'Added in the last 24 hours'), ran(2, null, 0, 'Added in the last 24 hours'), ran(0, null)].map(isNew)).toEqual([true, false, false])
})

it('draws an error no smaller than 3 px and never above the runs', () => {
  const day = (runs: number, errors: number) => ({ day: '2026-12-21', runs, errors })
  expect(weekBars([day(1000, 1), day(0, 0), day(1, 1)]).map((b) => [b.label, b.errorPx, b.okPx])).toEqual([['Mon', 3, 53], ['Mon', 0, 0], ['Mon', 2, 0]])
})

it('counts every row that the Errors figure lists, also two that share the event and command', () => {
  const failing = (matcher: string) => hook('claude', 'PreToolUse', 'x', { matcher, cliCells: { claude: ran(4, '2026-12-21', 1), codex: missing } })
  expect(countHooks(rowsOf(failing('Bash'), failing('Edit')), NOW).errors).toBe(2)
})

it('treats two agents that read one hook file through a link as one hook', () => {
  const linked = [folder(SETTINGS, 'claude'), { ...folder(CODEX, 'codex'), realPath: SETTINGS }]
  const [row] = buildHookRows(loadout([hook('claude', 'Stop', 'x'), hook('codex', 'Stop', 'x')], linked), AGENTS)
  expect(row.slots.map((s) => s.toggle)).toMatchObject([{ does: 'ask', agents: ['claude', 'codex'] }, { does: 'ask', agents: ['codex', 'claude'] }])
  expect(idsOf(row, ['claude', 'codex'])).toHaveLength(1)
})
