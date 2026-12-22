import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Lock, Search } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import type { ItemKind } from '@shared/wire'
import { coreText } from '../core-text'
import type { Loadout } from '../loadout'
import { AgentTile } from './AgentTile'
import { DetailPanel } from './DetailPanel'
import { ItemList } from './ItemList'
import { RemoveDialog } from './RemoveDialog'
import { allCopies, buildItemRows, countFilters, filterRows, holds, planRemoval, shortPath, sortRows, type Copies, type Filter, type ItemRow, type Slot, type SlotState, type Sort } from './item-rows'
import { KIND_WORDS, type KindWords } from './kind-words'

const NO_COPIES: Copies = { members: [], on: new Map(), folders: new Set() }
const dayText = (day: string) => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function Note({ title, text, action }: { title: string; text?: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <h1 className="text-xl font-medium">{title}</h1>
      {text && <p className="text-muted-foreground">{text}</p>}
      {action && (
        <Button variant="outline" className="mt-3" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  )
}

function Legend({ rows, words }: { rows: ItemRow[]; words: KindWords }) {
  const slots = rows.flatMap((r) => r.slots)
  // A logo that can be clicked, when there is one: a read-only one has no frame.
  const sample = (state: SlotState) => slots.find((s) => s.state === state && s.toggle.does !== 'none') ?? slots.find((s) => s.state === state)
  const labels: [SlotState, string][] = [
    ['has', 'has it'],
    ['via', "reads another agent's folder"],
    ['missing', 'missing'],
    ['unknown', 'not known, files could not be read'],
  ]
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {labels.map(([state, text]) => {
        const slot = sample(state)
        return (
          slot && (
            <span key={state} className="flex items-center gap-1.5">
              <span aria-hidden>
                <AgentTile slot={slot} className="size-4 rounded-sm [&_svg]:size-2.5" />
              </span>
              {text}
            </span>
          )
        )
      })}
      {rows.some((r) => r.readOnly) && (
        <span className="flex items-center gap-1.5">
          <Lock className="size-3" strokeWidth={1.75} aria-hidden />
          {words.readOnly}
        </span>
      )}
    </div>
  )
}

// The page of one kind of equipment: its list, filters, detail panel and writes. App gives each kind its own `key`, so a
// filter or a selection never carries over from one page to the other.
export function ItemPage({ kind, loadout, now, home }: { kind: ItemKind; loadout: Loadout; now: Date; home: string | null }) {
  const words = KIND_WORDS[kind]
  const some = (n: number) => `${n} ${n === 1 ? words.one : words.many}`
  const [filter, setFilter] = useState<Filter>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>({ by: 'name', dir: 'asc' })
  const [selected, setSelected] = useState<string | null>(null)
  const [removing, setRemoving] = useState<{ key: string; agents: string[] } | null>(null) // the row the dialog was opened for

  const scanFailed = loadout.scanError !== null && !loadout.scanning
  const all = useMemo(
    () => (loadout.rows ? buildItemRows(loadout.rows, loadout.registry, kind, scanFailed) : []),
    [loadout.rows, loadout.registry, kind, scanFailed],
  )
  const counts = useMemo(() => countFilters(all, now), [all, now])
  const rows = useMemo(() => sortRows(filterRows(all, filter, query, now), sort, now), [all, filter, query, sort, now])
  const copies = useMemo(() => (loadout.rows ? allCopies(loadout.rows) : NO_COPIES), [loadout.rows])
  const row = rows.find((r) => r.key === selected) ?? null
  const removals = row?.slots.filter(holds).map((s) => planRemoval(row, copies, [s.agent.id]).blocked) ?? []
  const removeBlocked = removals.includes(null) ? null : (removals[0] ?? 'no agent has it')
  // The row can leave the list under an open dialog; the dialog must not come back later, or for another item.
  const dialogRow = rows.find((r) => r.key === removing?.key) ?? null
  useEffect(() => {
    if (removing && !dialogRow) setRemoving(null)
  }, [removing, dialogRow])
  const agents = all[0]?.slots.map((s) => s.agent) ?? []
  // The Subagents mock counts every row and names the two agents; Skills counts global skills only.
  const inEveryOf = kind === 'agent' ? some(all.length) : `${counts.comparable} ${counts.comparable < all.length ? 'global ' : ''}${counts.comparable === 1 ? 'skill' : 'skills'}`
  const everyAgent = kind === 'agent' && agents.length === 2 ? `both ${agents[0].name} and ${agents[1].name}` : 'every pinned agent'
  const unknown = all.some((r) => r.slots.some((s) => s.state === 'unknown'))

  const short = (path: string) => shortPath(path, home)
  // The core's sentences hold absolute paths, so each path in a sentence is shortened on its own.
  const shortText = (text: string) => coreText(text).replace(/\/[^\s,;:"']+/g, short)
  const problems = [
    ...(loadout.rows ? [...loadout.rows.problems, ...loadout.rows.extraProblems] : []),
    ...(loadout.usage?.problems ?? []),
  ]

  const windows = Object.values(loadout.usage?.windows ?? {})
  const oldest = windows.map((w) => w.oldest).filter((d) => d !== null).sort()[0]
  const since = oldest ? dayText(oldest) : null
  const sessions = Object.values(loadout.usage?.sessions ?? {}).reduce((a, b) => a + b, 0)
  const subtitle = !loadout.usage
    ? loadout.scanError ? 'Usage is not known: the session logs could not be scanned' : 'Scanning session logs…'
    : since ? `Usage from logs since ${since} · ${sessions} ${sessions === 1 ? 'session' : 'sessions'} scanned` : 'No session logs found'

  const missingAgent =
    (filter.kind === 'missingIn' && agents.find((a) => a.id === filter.agent)) ||
    agents.toSorted((a, b) => counts.missingIn[b.id] - counts.missingIn[a.id])[0]
  const chip = (kind: Exclude<Filter['kind'], 'missingIn'>) => ({ pressed: filter.kind === kind, onClick: () => setFilter({ kind }) })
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
      <PageHeader page={words.page}>
        <InputGroup className="max-w-50 min-w-24">
          <InputGroupAddon>
            <Search strokeWidth={1.75} />
          </InputGroupAddon>
          <InputGroupInput aria-label={`Filter ${words.many}`} placeholder={`Filter ${words.many}`} value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
      </PageHeader>
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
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
                  <h1 className="text-xl font-medium">
                    {agents.length === 1
                      ? `${some(all.filter((r) => r.slots.some(holds)).length)} in ${agents[0].name}`
                      : unknown
                        ? `${some(all.length)} found` // no claim about every agent while one could not be read
                        : `${counts.inEvery} of ${inEveryOf} ${counts.inEvery === 1 ? 'is' : 'are'} in ${everyAgent}`}
                  </h1>
                  <p className="text-muted-foreground">{subtitle}</p>
                </div>
              )}
              {loadout.loadError && (
                <div className="flex items-center gap-3">
                  <p className="text-destructive-text">This list may be out of date. {loadout.loadError}</p>
                  <Button variant="outline" onClick={() => void loadout.reload()}>
                    Try Again
                  </Button>
                </div>
              )}
              {loadout.scanError && !loadout.scanning && (
                <div className="flex items-center gap-3">
                  <p className="text-destructive-text">{loadout.scanError}</p>
                  <Button variant="outline" onClick={() => void loadout.rescan()}>
                    Scan Again
                  </Button>
                </div>
              )}
              {problems.length > 0 && (
                <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded-xl border bg-card px-4 py-3 text-xs text-muted-foreground" aria-label="Could not be read">
                  {problems.map((p) => (
                    <li key={p} className="flex gap-2 break-words">
                      <span className="mt-1.25 size-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
                      {shortText(p)}
                    </li>
                  ))}
                </ul>
              )}
              {all.length > 0 && (
                <>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
                    <Chip {...chip('all')}>All</Chip>
                    {agents.length > 1 && <Chip {...chip('notInEvery')} count={counts.notInEvery}>Not in every agent</Chip>}
                    <Chip {...chip('neverRan')} dot count={counts.neverRan}>Never ran</Chip>
                    <Chip {...chip('ran')} count={counts.ran}>Ran</Chip>
                    <Chip {...chip('addedRecently')} count={counts.addedRecently}>Added recently</Chip>
                    {agents.length > 1 && missingAgent && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Chip pressed={filter.kind === 'missingIn'}>
                              Missing in {missingAgent.name} <span className="tabular-nums">{counts.missingIn[missingAgent.id]}</span>
                              <ChevronDown strokeWidth={1.75} />
                            </Chip>
                          }
                        />
                        <DropdownMenuContent className="w-auto min-w-44">
                          {agents.map((a) => (
                            <DropdownMenuItem key={a.id} onClick={() => setFilter({ kind: 'missingIn', agent: a.id })}>
                              {a.name}
                              <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{counts.missingIn[a.id]}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <Legend rows={all} words={words} />
                  {rows.length > 0 ? (
                    <ItemList
                      words={words}
                      rows={rows}
                      selected={selected}
                      sort={sort}
                      now={now}
                      busy={loadout.busy}
                      onSort={setSort}
                      onSelect={setSelected}
                      onToggle={toggle}
                    />
                  ) : (
                    <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-4">
                      <p className="text-muted-foreground">No {words.one} matches this filter.</p>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setFilter({ kind: 'all' })
                          setQuery('')
                        }}
                      >
                        Clear Filters
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
        {row && (
          <>
            <div className="absolute inset-0 z-20 bg-scrim @[920px]:hidden" aria-hidden onClick={(e) => e.detail < 2 && setSelected(null)} />
            <DetailPanel
              row={row}
              removeBlocked={removeBlocked}
              noun={words.one}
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
