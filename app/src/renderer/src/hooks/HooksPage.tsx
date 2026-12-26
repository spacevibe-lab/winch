import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, Clock, FileX, Power, Search, TriangleAlert } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { MetricTabs, type Metric } from '../equipment/MetricTabs'
import { shortPath } from '../equipment/item-rows'
import { dayText, NoMatch, Note, Notices, problemsOf } from '../equipment/page-parts'
import type { Loadout } from '../loadout'
import { useHeldRows } from '../mcp/use-held-rows'
import { HookList } from './HookList'
import { HookPanel } from './HookPanel'
import { RemoveDeadDialog, RemoveHookDialog } from './HookDialogs'
import { buildHookRows, countHooks, filterHooks, hookAgents, hookNames, idsOf, knownCount, removableDead, type HookFilter, type HookRow, type HookSlot } from './hook-rows'

const hooks = (n: number) => `${n} ${n === 1 ? 'hook' : 'hooks'}`

// The Hooks page (HK1): which hook runs on which event, which had errors and which lost its script,
// laid out as the Skills page is (LB5).
export function HooksPage({ start = null, loadout, now, home }: { start?: string | null; loadout: Loadout; now: Date; home: string | null }) {
  const [filter, setFilter] = useState<HookFilter>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(start)
  const [removing, setRemoving] = useState<{ key: string; agents: string[] } | null>(null) // the row the dialog was opened for
  const [removingDead, setRemovingDead] = useState(false)

  const scanFailed = loadout.scanError !== null && !loadout.scanning
  const short = (text: string) => (home ? text.replaceAll(`${home}/`, '~/') : text)
  const all = useMemo(() => {
    const rows = loadout.rows ? buildHookRows(loadout.rows, loadout.registry, scanFailed) : []
    const hint = (path: string) => shortPath(path, home)
    return rows.map((r) => ({ ...r, slots: r.slots.map((s) => (s.copyTo ? { ...s, hint: hint(s.copyTo) } : s)) }))
  }, [loadout.rows, loadout.registry, scanFailed, home])
  const counts = useMemo(() => countHooks(all, now), [all, now])
  const matching = useMemo(() => filterHooks(all, filter, query, now), [all, filter, query, now])
  const view = JSON.stringify([filter, query])
  const { rows, track } = useHeldRows(matching, all, view)
  const agents = loadout.rows ? hookAgents(loadout.rows, loadout.registry) : []
  // The panel stays on a row that a write took out of the filter; a filter picked later that hides the row closes it.
  const seenIn = useRef<string | null>(null)
  const listed = rows.some((r) => r.key === selected)
  useEffect(() => {
    if (listed) seenIn.current = view
    else if (seenIn.current !== view) seenIn.current = null // back in the first filter, it must not open by itself
  }, [listed, view])
  const row = (listed || seenIn.current === view ? all.find((r) => r.key === selected) : null) ?? null
  const dead = removableDead(all)
  // A row, or the last hook without a script, can go away under an open dialog; the dialog must not come back later.
  const dialogRow = all.find((r) => r.key === removing?.key) ?? null
  const askDead = removingDead && dead.length > 0
  useEffect(() => {
    if (removing && !dialogRow) setRemoving(null)
    if (removingDead && !askDead) setRemovingDead(false)
  }, [removing, dialogRow, removingDead, askDead])

  const problems = problemsOf(loadout)
  const oldest = loadout.usage?.windows.claude?.oldest
  const since = oldest ? dayText(oldest) : null
  const claudeOff = loadout.off.some((a) => a.id === 'claude')
  const runs = !loadout.usage
    ? loadout.scanError ? 'Runs are not known: the session logs could not be scanned' : 'Scanning session logs…'
    : since ? `Runs from Claude Code logs since ${since}` : 'No Claude Code logs found'
  const subtitle = [!claudeOff && runs, agents.some((a) => a.id === 'codex') && 'Codex hooks are unmeasurable'].filter(Boolean).join(' · ')

  const known = (kind: Exclude<HookFilter['kind'], 'all' | 'event'>) => knownCount(kind, counts[kind], all, loadout.rows?.unreadable)
  const metrics: Metric[] = [
    { key: 'all', label: 'All hooks', value: all.length, hint: `${counts.global} global` },
    { key: 'errors', label: 'Errors', value: known('errors'), hint: 'in 7 days', icon: <TriangleAlert className="size-3.5 shrink-0 text-warn" strokeWidth={1.75} aria-hidden /> },
    { key: 'scriptMissing', label: 'Script missing', short: 'Missing', value: known('scriptMissing'), icon: <FileX className="size-3.5 shrink-0 text-warn" strokeWidth={1.75} aria-hidden /> },
    // Rare, so the figure stands there only when it says something.
    ...(counts.notRunning > 0 || filter.kind === 'notRunning' ? [{ key: 'notRunning', label: 'Not running', short: 'Inactive', value: known('notRunning'), icon: <Power className="size-3.5 shrink-0 text-warn" strokeWidth={1.75} aria-hidden /> }] : []),
    { key: 'neverRan', label: 'Never ran', short: 'Never', value: known('neverRan'), icon: <Clock className="size-3.5 shrink-0 text-warn" strokeWidth={1.75} aria-hidden /> },
    { key: 'addedRecently', label: 'Added recently', short: 'New', value: known('addedRecently'), icon: <CalendarPlus className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden /> },
  ]
  const files = (loadout.rows?.folders ?? []).filter((f) => f.kind === 'hook' && f.copyTarget && !loadout.off.some((a) => a.id === f.ownedBy)).flatMap((f) => (f.ownedBy === 'codex' ? [f.path, f.path.replace(/[^/]+$/, 'config.toml')] : [f.path])).map(short)
  const looked = `Hooks are commands an agent runs by itself at set moments, such as before it uses a tool. Winch looked in ${new Intl.ListFormat('en', { type: 'conjunction' }).format([...files, ...(claudeOff ? [] : ['your Claude Code plugins and projects'])])}.`
  const remove = (r: HookRow, agentIds: string[]) => {
    setRemoving(null)
    void loadout.write('loadout.removeMany', { ids: idsOf(r, agentIds) }, hookNames([r]))
  }
  const removeDead = () => {
    setRemovingDead(false)
    // By id, never "every dead hook of this agent": the core would look again and could take one the dialog did not list.
    void loadout.write('loadout.removeMany', { ids: dead.flatMap((r) => idsOf(r, r.members.map((m) => m.cli))), dead: true }, hookNames(dead))
  }
  const toggle = (r: HookRow, { agent, toggle }: HookSlot) => {
    if (toggle.does === 'copy') void loadout.write('loadout.copyToOther', { id: r.members[0].id }, hookNames([r]))
    if (toggle.does === 'remove') remove(r, [agent.id])
    if (toggle.does === 'ask') setRemoving({ key: r.key, agents: toggle.agents })
  }

  return (
    <>
      <PageHeader page="hooks" />
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
          <div className="mx-auto w-full max-w-260">
            {!loadout.rows ? (
              loadout.loadError ? (
                <Note title="Hooks could not be read" text={loadout.loadError} action={{ label: 'Try Again', run: () => void loadout.reload() }} />
              ) : (
                <Note title="Reading hooks…" />
              )
            ) : (
              <div className="flex flex-col gap-5">
                {all.length === 0 ? (
                  <Note title={problems.length > 0 ? 'No hooks found' : 'No hooks yet'} text={looked} />
                ) : (
                  <div className="flex flex-col gap-1 tabular-nums">
                    <h1 className="text-xl font-medium">Hooks</h1>
                    <p className="text-muted-foreground">{subtitle}</p>
                  </div>
                )}
                <Notices loadout={loadout} problems={problems} home={home} />
                {all.length > 0 && (
                  <>
                    <MetricTabs metrics={metrics} selected={filter.kind} onSelect={(key) => setFilter({ kind: key as Exclude<HookFilter['kind'], 'event'> })} />
                    <div className="flex items-center gap-2">
                      <InputGroup size="lg" className="w-auto flex-1">
                        <InputGroupAddon>
                          <Search strokeWidth={1.75} />
                        </InputGroupAddon>
                        <InputGroupInput aria-label="Filter hooks" placeholder="Filter hooks" value={query} onChange={(e) => setQuery(e.target.value)} />
                      </InputGroup>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Chip size="lg" pressed={filter.kind === 'event'} menu>
                              {filter.kind === 'event' ? filter.event : 'Event'}
                            </Chip>
                          }
                        />
                        <DropdownMenuContent align="end" className="w-auto min-w-44">
                          <DropdownMenuItem onClick={() => setFilter({ kind: 'all' })}>Any event</DropdownMenuItem>
                          {counts.events.map(({ event, count }) => (
                            <DropdownMenuItem key={event} onClick={() => setFilter({ kind: 'event', event })}>
                              {event}
                              <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{count}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    {filter.kind === 'scriptMissing' && counts.scriptMissing > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-3">
                        <p className="min-w-0 flex-1">
                          {counts.scriptMissing === 1 ? 'The script of 1 hook is missing.' : `The scripts of ${counts.scriptMissing} hooks are missing.`}
                          {dead.length < counts.scriptMissing && <span className="text-muted-foreground"> {counts.scriptMissing - dead.length} read-only.</span>}
                        </p>
                        {dead.length > 0 && (
                          <>
                            <span className="text-xs text-muted-foreground">You can undo this.</span>
                            <Button variant="outline" disabled={loadout.busy} onClick={() => setRemovingDead(true)}>
                              Remove {hooks(dead.length)}…
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                    {rows.length > 0 ? (
                      <div ref={track}>
                        <HookList rows={rows} selected={selected} now={now} busy={loadout.busy} short={short} onSelect={setSelected} onToggle={toggle} onRemove={(r) => setRemoving({ key: r.key, agents: [] })} />
                      </div>
                    ) : (
                      <NoMatch
                        noun="hook"
                        onClear={() => {
                          setFilter({ kind: 'all' })
                          setQuery('')
                        }}
                      />
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        {row && (
          <>
            <div className="absolute inset-0 z-20 bg-scrim @[920px]:hidden" aria-hidden onClick={(e) => e.detail < 2 && setSelected(null)} />
            <HookPanel
              row={row}
              since={since}
              busy={loadout.busy}
              short={short}
              onClose={() => setSelected(null)}
              onToggle={(slot) => toggle(row, slot)}
              onRemove={() => setRemoving({ key: row.key, agents: [] })}
            />
          </>
        )}
        {dialogRow && (
          <RemoveHookDialog
            row={dialogRow}
            asked={removing!.agents}
            busy={loadout.busy}
            short={short}
            onClose={() => setRemoving(null)}
            onRemove={(ids) => remove(dialogRow, ids)}
          />
        )}
        {askDead && <RemoveDeadDialog rows={dead} busy={loadout.busy} short={short} onClose={() => setRemovingDead(false)} onRemove={removeDead} />}
      </div>
    </>
  )
}
