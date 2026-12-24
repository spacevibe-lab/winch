import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Lock, Search } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { AgentTile } from '../equipment/AgentTile'
import { shortPath, type SlotState } from '../equipment/item-rows'
import { dayText, NoMatch, Note, Notices, problemsOf } from '../equipment/page-parts'
import type { Loadout } from '../loadout'
import { HookList } from './HookList'
import { HookPanel } from './HookPanel'
import { RemoveDeadDialog, RemoveHookDialog } from './HookDialogs'
import { buildHookRows, chipCount, countHooks, filterHooks, hookAgents, hookNames, idsOf, removableDead, type HookFilter, type HookRow, type HookSlot } from './hook-rows'

const hooks = (n: number) => `${n} ${n === 1 ? 'hook' : 'hooks'}`

function Legend({ rows }: { rows: HookRow[] }) {
  const slots = rows.flatMap((r) => r.slots)
  const find = (state: SlotState, click: boolean) => slots.find((s) => s.state === state && (s.toggle.does !== 'none') === click)
  // A missing logo has a frame only where a click copies the hook, so each look has its own words.
  const labels: [HookSlot | undefined, string][] = [
    [find('has', true) ?? find('has', false), 'has it'],
    [find('missing', true), 'missing, click to copy'],
    [find('missing', false), 'missing'],
    [find('unknown', false), 'not known, files could not be read'],
  ]
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {labels.map(
        ([slot, text]) =>
          slot && (
            <span key={text} className="flex items-center gap-1.5">
              <span aria-hidden>
                <AgentTile slot={slot} className="size-4 rounded-sm [&_svg]:size-2.5" />
              </span>
              {text}
            </span>
          ),
      )}
      {slots.some((s) => s.state === 'notRead') && <span>empty slot: no such event, or not read</span>}
      {rows.some((r) => r.readOnly) && (
        <span className="flex items-center gap-1.5">
          <Lock className="size-3" strokeWidth={1.75} aria-hidden />
          read-only (plugin{rows.some((r) => r.readOnly === 'config') ? ", project or Codex's config.toml" : ' or project'})
        </span>
      )}
    </div>
  )
}

// The Hooks page (HK1): which hook runs on which event, which had errors and which lost its script.
export function HooksPage({ loadout, now, home }: { loadout: Loadout; now: Date; home: string | null }) {
  const [filter, setFilter] = useState<HookFilter>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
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
  const rows = useMemo(() => filterHooks(all, filter, query, now), [all, filter, query, now])
  const agents = loadout.rows ? hookAgents(loadout.rows, loadout.registry) : []
  const row = rows.find((r) => r.key === selected) ?? null
  const dead = removableDead(all)
  // A row, or the last hook without a script, can leave the list under an open dialog; the dialog must not come back later.
  const dialogRow = rows.find((r) => r.key === removing?.key) ?? null
  const askDead = removingDead && dead.length > 0
  useEffect(() => {
    if (removing && !dialogRow) setRemoving(null)
    if (removingDead && !askDead) setRemovingDead(false)
  }, [removing, dialogRow, removingDead, askDead])

  const problems = problemsOf(loadout)
  const oldest = loadout.usage?.windows.claude?.oldest
  const since = oldest ? dayText(oldest) : null
  const runs = !loadout.usage
    ? loadout.scanError ? 'Runs are not known: the session logs could not be scanned' : 'Scanning session logs…'
    : since ? `Runs from Claude Code logs since ${since}` : 'No Claude Code logs found'
  const subtitle = [runs, agents.some((a) => a.id === 'codex') && 'Codex hooks are unmeasurable'].filter(Boolean).join(' · ')

  const chip = (kind: Exclude<HookFilter['kind'], 'event'>) => ({ pressed: filter.kind === kind, onClick: () => setFilter({ kind }) })
  const countChip = (kind: Exclude<HookFilter['kind'], 'all' | 'event'>) => {
    const count = chipCount(kind, counts[kind], loadout.rows?.unreadable)
    return { ...chip(kind), count, title: count === '?' ? 'Not known: some hook files could not be read' : undefined }
  }
  const files = (loadout.rows?.folders ?? []).filter((f) => f.kind === 'hook' && f.copyTarget).flatMap((f) => (f.ownedBy === 'codex' ? [f.path, f.path.replace(/[^/]+$/, 'config.toml')] : [f.path])).map(short)
  const looked = `Hooks are commands an agent runs by itself at set moments, such as before it uses a tool. Winch looked in ${new Intl.ListFormat('en', { type: 'conjunction' }).format([...files, 'your Claude Code plugins and projects'])}.`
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
      <PageHeader page="hooks">
        <InputGroup className="max-w-50 min-w-24">
          <InputGroupAddon>
            <Search strokeWidth={1.75} />
          </InputGroupAddon>
          <InputGroupInput aria-label="Filter hooks" placeholder="Filter hooks" value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
      </PageHeader>
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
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
                  <h1 className="text-xl font-medium">
                    {counts.measured > 0 ? `${counts.measuredErrors} of ${counts.measured} measured ${counts.measured === 1 ? 'hook' : 'hooks'} had errors in the last 7 days` : hooks(all.length)}
                  </h1>
                  <p className="text-muted-foreground">{subtitle}</p>
                </div>
              )}
              <Notices loadout={loadout} problems={problems} home={home} />
              {all.length > 0 && (
                <>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
                    <Chip {...chip('all')}>All</Chip>
                    <Chip {...countChip('errors')} dot>Errors</Chip>
                    <Chip {...countChip('scriptMissing')}>Script missing</Chip>
                    <Chip {...countChip('neverRan')}>Never ran</Chip>
                    <Chip {...countChip('ran')}>Ran</Chip>
                    <Chip {...countChip('addedRecently')}>Added recently</Chip>
                    <Chip {...countChip('unmeasurable')}>Unmeasurable</Chip>
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Chip pressed={filter.kind === 'event'}>
                            {filter.kind === 'event' ? filter.event : 'Event'}
                            <ChevronDown strokeWidth={1.75} />
                          </Chip>
                        }
                      />
                      <DropdownMenuContent className="w-auto min-w-44">
                        {counts.events.map(({ event, count }) => (
                          <DropdownMenuItem key={event} onClick={() => setFilter({ kind: 'event', event })}>
                            {event}
                            <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{count}</span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <Legend rows={all} />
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
                    <HookList rows={rows} selected={selected} now={now} busy={loadout.busy} onSelect={setSelected} onToggle={toggle} />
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
