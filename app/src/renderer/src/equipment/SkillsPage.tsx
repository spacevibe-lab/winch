import { useMemo, useState } from 'react'
import { ChevronDown, Lock, Search } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import type { Loadout } from '../loadout'
import { AgentTile } from './AgentTile'
import { DetailPanel } from './DetailPanel'
import { ItemList } from './ItemList'
import { RemoveDialog } from './RemoveDialog'
import { buildItemRows, countFilters, filterRows, shortPath, sortRows, type Filter, type ItemRow, type SlotState, type Sort } from './item-rows'

const skills = (n: number) => `${n} ${n === 1 ? 'skill' : 'skills'}`
const dayText = (day: string) => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function Note({ title, text, action }: { title: string; text?: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <h1 className="text-xl font-medium tracking-[-0.01em]">{title}</h1>
      {text && <p className="text-muted-foreground">{text}</p>}
      {action && (
        <Button variant="outline" className="mt-3" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  )
}

function Legend({ rows }: { rows: ItemRow[] }) {
  const sample = (state: SlotState) => rows.flatMap((r) => r.slots).find((s) => s.state === state)
  const labels: [SlotState, string][] = [
    ['has', 'has it'],
    ['via', "reads another agent's folder"],
    ['missing', 'missing'],
    ['unknown', 'folder could not be read'],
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
          plugin or project: no Copy or Remove
        </span>
      )}
    </div>
  )
}

export function SkillsPage({ loadout, now }: { loadout: Loadout; now: Date }) {
  const [filter, setFilter] = useState<Filter>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>({ by: 'name', dir: 'asc' })
  const [selected, setSelected] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  const all = useMemo(() => (loadout.rows ? buildItemRows(loadout.rows, loadout.registry, 'skill') : []), [loadout.rows, loadout.registry])
  const counts = useMemo(() => countFilters(all, now), [all, now])
  const rows = useMemo(() => sortRows(filterRows(all, filter, query, now), sort, now), [all, filter, query, sort, now])
  const row = rows.find((r) => r.key === selected) ?? null
  const agents = all[0]?.slots.map((s) => s.agent) ?? []
  const unknown = all.some((r) => r.slots.some((s) => s.state === 'unknown'))

  const roots = loadout.rows?.roots ?? {}
  const short = (path: string) => shortPath(path, roots)
  // The core's sentences hold absolute paths, so each path in a sentence is shortened on its own.
  const shortText = (text: string) => text.replace(/\/[^\s,;:"']+/g, short)
  const problems = [
    ...(loadout.rows ? [...loadout.rows.problems, ...loadout.rows.extraProblems] : []),
    ...(loadout.usage?.problems ?? []),
    ...(loadout.scanError ? [`The session logs could not be scanned. ${loadout.scanError}`] : []),
  ]

  const windows = Object.values(loadout.usage?.windows ?? {})
  const oldest = windows.map((w) => w.oldest).filter((d) => d !== null).sort()[0]
  const since = oldest ? dayText(oldest) : null
  const sessions = Object.values(loadout.usage?.sessions ?? {}).reduce((a, b) => a + b, 0)
  const subtitle = !loadout.usage
    ? loadout.scanError ? 'Usage is not known' : 'Scanning session logs…'
    : since ? `Usage from logs since ${since} · ${sessions} ${sessions === 1 ? 'session' : 'sessions'} scanned` : 'No session logs found'

  const missingAgent =
    (filter.kind === 'missingIn' && agents.find((a) => a.id === filter.agent)) ||
    agents.toSorted((a, b) => counts.missingIn[b.id] - counts.missingIn[a.id])[0]
  const chip = (kind: Exclude<Filter['kind'], 'missingIn'>) => ({ pressed: filter.kind === kind, onClick: () => setFilter({ kind }) })
  const copy = (r: ItemRow, agentId: string) => void loadout.write('loadout.copyTo', { id: r.copyId, targets: [agentId] })
  const remove = async (r: ItemRow, agentIds: string[]) => {
    const id = r.copyId
    setRemoving(false)
    await loadout.write('loadout.removeFrom', { id, clis: agentIds })
  }

  return (
    <>
      <PageHeader page="skills">
        <InputGroup className="max-w-50 min-w-24">
          <InputGroupAddon>
            <Search strokeWidth={1.75} />
          </InputGroupAddon>
          <InputGroupInput aria-label="Filter skills" placeholder="Filter skills" value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
      </PageHeader>
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
          {!loadout.rows ? (
            loadout.loadError ? (
              <Note title="Skills could not be read" text={loadout.loadError} action={{ label: 'Try Again', run: () => void loadout.reload() }} />
            ) : (
              <Note title="Reading skills…" />
            )
          ) : (
            <div className="flex flex-col gap-5">
              {all.length === 0 ? (
                <Note title="No skills yet" text="Skills in your agents' skills folders show here." />
              ) : (
                <div className="flex flex-col gap-1 tabular-nums">
                  <h1 className="text-xl font-medium tracking-[-0.01em]">
                    {agents.length === 1
                      ? `${skills(all.length)} in ${agents[0].name}`
                      : unknown
                        ? `${skills(all.length)} found` // no claim about every agent while one could not be read
                        : `${counts.inEvery} of ${skills(all.length)} ${counts.inEvery === 1 ? 'is' : 'are'} in every pinned agent`}
                  </h1>
                  <p className="text-muted-foreground">{subtitle}</p>
                </div>
              )}
              {loadout.loadError && <p className="text-destructive-text">This list may be out of date. {loadout.loadError}</p>}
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
                  <Legend rows={all} />
                  {rows.length > 0 ? (
                    <ItemList
                      label="Skill"
                      rows={rows}
                      selected={selected}
                      sort={sort}
                      now={now}
                      busy={loadout.busy}
                      onSort={setSort}
                      onSelect={setSelected}
                      onCopy={copy}
                    />
                  ) : (
                    <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-4">
                      <p className="text-muted-foreground">No skill matches this filter.</p>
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
            <div className="absolute inset-0 z-20 bg-black/60 @[920px]:hidden" aria-hidden onClick={() => setSelected(null)} />
            <DetailPanel
              row={row}
              noun="skill"
              since={since}
              busy={loadout.busy}
              short={short}
              onClose={() => setSelected(null)}
              onCopy={(agentId) => copy(row, agentId)}
              onRemove={() => setRemoving(true)}
            />
            {removing && <RemoveDialog row={row} busy={loadout.busy} onClose={() => setRemoving(false)} onRemove={(ids) => void remove(row, ids)} />}
          </>
        )}
      </div>
    </>
  )
}
