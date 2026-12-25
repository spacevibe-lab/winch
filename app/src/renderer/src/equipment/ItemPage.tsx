import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarPlus, Clock, Search } from 'lucide-react'
import { AgentMark } from '@/components/agent-mark'
import { PageHeader } from '@/components/page-header'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import type { ItemKind } from '@shared/wire'
import type { Loadout } from '../loadout'
import { DetailPanel } from './DetailPanel'
import { ItemList } from './ItemList'
import { MetricTabs, type Metric } from './MetricTabs'
import { dayText, NoMatch, Note, Notices, problemsOf } from './page-parts'
import { RemoveDialog } from './RemoveDialog'
import { allCopies, buildItemRows, countFilters, filterRows, groupRows, holdGroups, holds, measuredCount, planRemoval, shortPath, sortRows, type Copies, type Filter, type Group, type ItemRow, type Slot, type Sort } from './item-rows'
import { KIND_WORDS } from './kind-words'
import { SOURCES, SourceIcon } from './SourceIcon'

const NO_COPIES: Copies = { members: [], on: new Map(), folders: new Set() }

// The page of one kind of equipment: its list, filters, detail panel and writes. App gives each kind its own `key`, so a
// filter or a selection never carries over from one page to the other.
export function ItemPage({ kind, start, loadout, now, home }: { kind: ItemKind; start?: Filter; loadout: Loadout; now: Date; home: string | null }) {
  const words = KIND_WORDS[kind]
  const [filter, setFilter] = useState<Filter>(start ?? { kind: 'all' })
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [removing, setRemoving] = useState<{ key: string; agents: string[] } | null>(null) // the row the dialog was opened for

  const scanFailed = loadout.scanError !== null && !loadout.scanning
  const all = useMemo(
    () => (loadout.rows ? buildItemRows(loadout.rows, loadout.registry, kind, scanFailed) : []),
    [loadout.rows, loadout.registry, kind, scanFailed],
  )
  const counts = useMemo(() => countFilters(all, now), [all, now])
  // Until the person picks an order: the most used first, all agents together, once the logs are scanned.
  const byUse = loadout.rows?.usage === 'ready'
  const newOrder = useMemo((): Sort => sort ?? (byUse ? { by: 'sessions', dir: 'desc' } : { by: 'name', dir: 'asc' }), [sort, byUse])
  const newGroups = useMemo(() => groupRows(sortRows(filterRows(all, filter, query, now), newOrder, now)), [all, filter, query, newOrder, now])
  // While the pointer is on the list, or the arrow keys move through it, only what the person picks (a filter, a word, an order) may move its rows.
  // `:hover` also knows a list that opened or scrolled under a pointer that did not move. When the pointer leaves, the
  // browser's own event draws the list anew: React's needs a `pointerout`, which never comes when the click replaced the
  // icon under the pointer. The keys hold the rows until the focus leaves, or the pointer or Escape takes over: else the next
  // press would skip the rows that moved past the selected one.
  const list = useRef<HTMLDivElement>(null)
  const byKeys = useRef(false)
  const [left, setLeft] = useState(0)
  const trackHands = useCallback((el: HTMLDivElement) => {
    const onLeave = () => setLeft((n) => n + 1)
    const onKey = (e: KeyboardEvent) => {
      if (!(e.target as Element).closest('[role="listbox"]')) return // a header's keys move no selection
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) byKeys.current = true
      else if (e.key === 'Escape') letGo()
    }
    const letGo = () => {
      if (!byKeys.current) return
      byKeys.current = false
      onLeave()
    }
    list.current = el
    el.addEventListener('pointerleave', onLeave)
    el.addEventListener('keydown', onKey)
    el.addEventListener('focusout', letGo)
    el.addEventListener('pointerdown', letGo)
    return () => {
      list.current = null
      byKeys.current = false
      el.removeEventListener('pointerleave', onLeave)
      el.removeEventListener('keydown', onKey)
      el.removeEventListener('focusout', letGo)
      el.removeEventListener('pointerdown', letGo)
    }
  }, [])
  const view = JSON.stringify([filter, query, sort])
  const shown = useRef<{ view: string; order: Sort; groups: Group[] } | null>(null)
  const { order, groups } = useMemo(() => {
    const last = shown.current
    const held = last?.view === view && (byKeys.current || list.current?.matches(':hover')) ? holdGroups(last.groups, newGroups, all) : []
    return last && held.length > 0 ? { order: last.order, groups: held } : { order: newOrder, groups: newGroups }
    // `left` stands for the `:hover` and `byKeys` read above
  }, [left, view, newOrder, newGroups, all])
  useEffect(() => {
    shown.current = { view, order, groups }
  }, [view, order, groups])
  const sizes = useMemo(() => new Map(newGroups.map((g) => [g.id, g.rows.length])), [newGroups])
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups])
  const copies = useMemo(() => (loadout.rows ? allCopies(loadout.rows) : NO_COPIES), [loadout.rows])
  // The panel stays on a row that a write took out of the filter; a filter picked later that hides the row closes it.
  const seenIn = useRef<string | null>(null)
  const listed = rows.some((r) => r.key === selected)
  const filtered = JSON.stringify([filter, query])
  useEffect(() => {
    if (listed) seenIn.current = filtered
    else if (seenIn.current !== filtered) seenIn.current = null // back in the first filter, it must not open by itself
  }, [listed, filtered])
  const row = (listed || seenIn.current === filtered ? all.find((r) => r.key === selected) : null) ?? null
  const removals = row?.slots.filter(holds).map((s) => planRemoval(row, copies, [s.agent.id]).blocked) ?? []
  const removeBlocked = removals.includes(null) ? null : (removals[0] ?? 'no agent has it')
  // The item can go away under an open dialog; the dialog must not come back later, or for another item. A row that only
  // left the filter keeps its dialog.
  const dialogRow = all.find((r) => r.key === removing?.key) ?? null
  useEffect(() => {
    if (removing && !dialogRow) setRemoving(null)
  }, [removing, dialogRow])

  const short = (path: string) => shortPath(path, home)
  const problems = problemsOf(loadout)

  const windows = Object.values(loadout.usage?.windows ?? {})
  const oldest = windows.map((w) => w.oldest).filter((d) => d !== null).sort()[0]
  const since = oldest ? dayText(oldest) : null
  const sessions = Object.values(loadout.usage?.sessions ?? {}).reduce((a, b) => a + b, 0)
  const subtitle = !loadout.usage
    ? loadout.scanError ? 'Usage is not known: the session logs could not be scanned' : 'Scanning session logs…'
    : since ? `Usage from logs since ${since} · ${sessions} ${sessions === 1 ? 'session' : 'sessions'} scanned` : 'No session logs found'

  const cells = all.flatMap((r) => r.slots.filter(holds).map((s) => s.cell))
  const unread = Object.values(loadout.rows?.unreadable ?? {}).some((kinds) => kinds.includes(kind))
  const measured = (count: number) => (all.length === 0 ? count : measuredCount(count, cells, unread))

  // The figures over the list, each the number of rows it lists. An agent that lacks nothing has none.
  const lacking = counts.agents.filter((c) => c.missing > 0 || c.unknown > 0 || (filter.kind === 'missingIn' && filter.agent === c.agent.id))
  const metrics: Metric[] = [
    { key: 'all', label: `All ${words.many}`, value: all.length, hint: lacking.length === 0 && counts.agents.length > 1 ? 'nothing missing' : `${counts.from.global} global` },
    ...lacking.map(({ agent, missing, copyable, unknown }) => ({
      key: `missing:${agent.id}`,
      icon: <span className="shrink-0 text-foreground"><AgentMark id={agent.id} name={agent.name} /></span>,
      label: `Missing in ${agent.name}`,
      short: 'Missing',
      value: unknown > 0 ? null : missing,
      hint: unknown > 0 ? 'some files unreadable' : copyable === missing ? 'can be added' : `${copyable} can be added`,
    })),
    { key: 'neverRan', label: 'Never ran', value: measured(counts.neverRan), icon: <Clock className="size-3.5 shrink-0 text-warn" strokeWidth={1.75} aria-hidden /> },
    { key: 'addedRecently', label: 'Added recently', short: 'New', value: measured(counts.addedRecently), icon: <CalendarPlus className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden /> },
  ]
  const metric = filter.kind === 'missingIn' ? `missing:${filter.agent}` : filter.kind
  const pick = (key: string) => {
    if (key === 'neverRan' || key === 'addedRecently') setFilter({ kind: key })
    else setFilter(key === 'all' ? { kind: 'all' } : { kind: 'missingIn', agent: key.slice('missing:'.length) })
  }
  const remove = async (r: ItemRow, agentIds: string[]) => {
    setRemoving(null)
    // The files change outside Winch: the core refuses when the removal is no longer the one shown here.
    const { paths, stillHave } = planRemoval(r, copies, agentIds)
    await loadout.write('loadout.removeFrom', { id: r.writeId, clis: agentIds, expect: { name: r.name, paths, stillHave } })
  }
  const toggle = (r: ItemRow, { agent, toggle }: Slot) => {
    if (toggle.does === 'copy') void loadout.write('loadout.copyTo', { id: r.writeId, targets: [agent.id] })
    if (toggle.does === 'remove') void remove(r, [agent.id])
    if (toggle.does === 'ask') setRemoving({ key: r.key, agents: toggle.agents })
  }

  return (
    <>
      <PageHeader page={words.page} />
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
          <div className="mx-auto w-full max-w-260">
            {!loadout.rows ? (
              loadout.loadError ? (
                <Note title={`${words.column}s could not be read`} text={loadout.loadError} action={{ label: 'Try Again', run: () => void loadout.reload() }} />
              ) : (
                <Note title={`Reading ${words.many}…`} />
              )
            ) : (
              <div className="flex flex-col gap-5">
                {all.length === 0 ? (
                  problems.length > 0 ? <Note title={`No ${words.many} found`} /> : <Note title={`No ${words.many} yet`} text={words.empty} />
                ) : (
                  <div className="flex flex-col gap-1 tabular-nums">
                    <h1 className="text-xl font-medium">{words.column}s</h1>
                    <p className="text-muted-foreground">{subtitle}</p>
                  </div>
                )}
                <Notices loadout={loadout} problems={problems} home={home} />
                {all.length > 0 && (
                  <>
                    <MetricTabs metrics={metrics} selected={metric} onSelect={pick} />
                    <div className="flex items-center gap-2">
                      <InputGroup size="lg" className="w-auto flex-1">
                        <InputGroupAddon>
                          <Search strokeWidth={1.75} />
                        </InputGroupAddon>
                        <InputGroupInput aria-label={`Filter ${words.many}`} placeholder={`Filter ${words.many}`} value={query} onChange={(e) => setQuery(e.target.value)} />
                      </InputGroup>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Chip size="lg" pressed={filter.kind === 'from'} menu>
                              {filter.kind === 'from' ? <><SourceIcon source={filter.source} />{SOURCES[filter.source].label}</> : 'Where'}
                            </Chip>
                          }
                        />
                        <DropdownMenuContent align="end" className="w-auto min-w-44">
                          <DropdownMenuItem onClick={() => setFilter({ kind: 'all' })}>Anywhere</DropdownMenuItem>
                          {(['global', 'project', 'plugin'] as const).map((source) => (
                            <DropdownMenuItem key={source} onClick={() => setFilter({ kind: 'from', source })}>
                              <SourceIcon source={source} />
                              {SOURCES[source].label}
                              <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{counts.from[source]}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    {rows.length > 0 ? (
                      <div ref={trackHands}>
                        <ItemList
                          words={words}
                          groups={groups}
                          sizes={sizes}
                          selected={selected}
                          sort={order}
                          now={now}
                          busy={loadout.busy}
                          onSort={setSort}
                          onSelect={setSelected}
                          onToggle={toggle}
                          onRemove={(r) => setRemoving({ key: r.key, agents: [] })}
                        />
                      </div>
                    ) : (
                      <NoMatch
                        noun={words.one}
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
            <DetailPanel
              row={row}
              removeBlocked={removeBlocked}
              noun={words.one}
              since={since}
              now={now}
              busy={loadout.busy}
              short={short}
              onClose={() => setSelected(null)}
              onToggle={(slot) => toggle(row, slot)}
              onRemove={() => setRemoving({ key: row.key, agents: [] })}
            />
          </>
        )}
        {dialogRow && (
          <RemoveDialog
            row={dialogRow}
            asked={removing!.agents}
            copies={copies}
            busy={loadout.busy}
            short={short}
            onClose={() => setRemoving(null)}
            onRemove={(ids) => void remove(dialogRow, ids)}
          />
        )}
      </div>
    </>
  )
}
