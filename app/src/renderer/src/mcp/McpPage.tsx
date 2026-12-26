import { useEffect, useMemo, useRef, useState } from 'react'
import { Clock, FileX, Power, Search, ShieldAlert } from 'lucide-react'
import { cn } from 'cn'
import { PageHeader } from '@/components/page-header'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { MetricTabs, type Metric } from '../equipment/MetricTabs'
import type { Sort } from '../equipment/item-rows'
import { dayText, NoMatch, Note, Notices } from '../equipment/page-parts'
import type { Loadout } from '../loadout'
import { McpList } from './McpList'
import { McpPanel } from './McpPanel'
import { RemoveMcpDialog } from './RemoveMcpDialog'
import { buildMcpRows, countServers, countText, figure, filterServers, mayBeMore, runsWhere, sortServers, subtitle, type McpFilter, type McpRow, type McpSlot } from './mcp-rows'
import { useHeldRows } from './use-held-rows'
import { useMcp } from './use-mcp'

// The MCP servers page (MS1 to MS4): which server an agent has, which runs a tool without asking and which was never used,
// laid out as the other lists are (LB1 to LB6).
export function McpPage({ loadout, now, home, onOpenRules }: { loadout: Loadout; now: Date; home: string | null; onOpenRules: () => void }) {
  const mcp = useMcp(loadout)
  const [filter, setFilter] = useState<McpFilter>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>({ by: 'name', dir: 'asc' })
  const [selected, setSelected] = useState<string | null>(null)
  const [removing, setRemoving] = useState<{ key: string; agents: string[] } | null>(null) // the row the dialog was opened for

  const scanFailed = loadout.scanError !== null && !loadout.scanning
  const short = (text: string) => (home ? text.replaceAll(`${home}/`, '~/') : text)
  const all = useMemo(() => (mcp.data ? buildMcpRows(mcp.data, loadout.registry, scanFailed) : []), [mcp.data, loadout.registry, scanFailed])
  const counts = useMemo(() => countServers(all, now), [all, now])
  const matching = useMemo(() => sortServers(filterServers(all, filter, query, now), sort, now), [all, filter, query, sort, now])
  const projects = mcp.data?.projects ?? []
  const filtered = JSON.stringify([filter, query])
  const { rows, track } = useHeldRows(matching, all, JSON.stringify([filter, query, sort]))
  // The panel stays on a row that a write took out of the filter; a filter picked later that hides the row closes it.
  const seenIn = useRef<string | null>(null)
  const listed = rows.some((r) => r.key === selected)
  useEffect(() => {
    if (listed) seenIn.current = filtered
    else if (seenIn.current !== filtered) seenIn.current = null // back in the first filter, it must not open by itself
  }, [listed, filtered])
  const row = (listed || seenIn.current === filtered ? all.find((r) => r.key === selected) : null) ?? null
  // The server can go away under an open dialog; the dialog must not come back later, or for another server.
  const dialogRow = all.find((r) => r.key === removing?.key) ?? null
  useEffect(() => {
    if (removing && !dialogRow) setRemoving(null)
  }, [removing, dialogRow])

  const { busy } = mcp
  const problems = [...new Set([...(mcp.data?.problems ?? []), ...(loadout.usage?.problems ?? [])])]
  const reload = async () => {
    await Promise.all([loadout.reload(), mcp.reload()])
  }
  const oldest = Object.values(loadout.usage?.windows ?? {}).map((w) => w.oldest).filter((d) => d !== null).sort()[0]
  const isOff = (id: string) => loadout.off.some((a) => a.id === id)
  const looked = isOff('claude') ? "Codex's settings" : `Claude Code's ${isOff('codex') ? '' : "and Codex's "}settings, in your projects' .mcp.json files and in your Claude Code plugins`
  const usage =
    mcp.data?.usage === 'ready' && loadout.usage
      ? oldest ? `usage since ${dayText(oldest)}` : 'no session logs found'
      : scanFailed ? 'usage not known: the session logs could not be scanned' : 'Scanning session logs…'
  const more = (f: McpFilter) => mcp.data !== null && mayBeMore(f, mcp.data)
  const agents = all[0]?.slots.map((s) => s.agent) ?? []

  const icon = { runs: ShieldAlert, scriptMissing: FileX, off: Power, neverRan: Clock }
  const metric = (key: keyof typeof icon, label: string, hint?: string, shortLabel?: string): Metric => {
    const Icon = icon[key]
    return { key, label, short: shortLabel, icon: <Icon className={cn('size-3.5 shrink-0', key !== 'off' && 'text-warn')} strokeWidth={1.75} aria-hidden />, hint, ...(mcp.data && figure(key, counts[key], all, mcp.data)) } as Metric
  }
  const whole = mcp.data?.claudeRead && mcp.data.codexRead
  const metrics: Metric[] = [
    { key: 'all', label: 'All servers', value: all.length, ...(whole ? { hint: `${all.filter((r) => r.server.source === 'user').length} global` } : { text: `${all.length}+`, hint: 'some files unreadable' }) },
    metric('runs', 'Runs without asking', runsWhere(all, projects, short), 'No prompt'),
    metric('scriptMissing', 'Script missing', undefined, 'Missing'),
    metric('off', 'Turned off', undefined, 'Off'),
    metric('neverRan', 'Never ran'),
  ]
  // The filters that are no figure of the strip.
  const shows: { filter: McpFilter; label: string; count: number | string }[] = [
    { filter: { kind: 'remote' }, label: 'Remote', count: countText(counts.remote, more({ kind: 'remote' })) },
    { filter: { kind: 'local' }, label: 'Local', count: countText(counts.local, more({ kind: 'local' })) },
    ...(agents.length > 1 ? agents : []).map((a) => {
      const filter: McpFilter = { kind: 'missingIn', agent: a.id }
      return { filter, label: `Missing in ${a.name}`, count: countText(counts.missingIn[a.id], more(filter)) }
    }),
  ]
  const shown = shows.find((s) => JSON.stringify(s.filter) === JSON.stringify(filter))

  const remove = (r: McpRow, agentIds: string[]) => {
    setRemoving(null)
    // The files change outside Winch: the core refuses when other agents keep the server by now than the list says, so the
    // last one never loses it unasked.
    const shown = Object.entries(r.server.cells).flatMap(([id, cell]) => (cell.definition && !agentIds.includes(id) ? id : []))
    const stillHave = [...shown, ...(r.server.offKeep ?? [])]
    void loadout.write('mcp.remove', { id: r.key, agents: agentIds, expect: { stillHave } })
  }
  const toggle = (r: McpRow, { agent, toggle }: McpSlot) => {
    if (toggle.does === 'copy') void loadout.write('mcp.copy', { id: r.key, to: agent.id })
    if (toggle.does === 'remove') remove(r, [agent.id])
    if (toggle.does === 'ask') setRemoving({ key: r.key, agents: toggle.agents })
  }
  const setEnabled = (r: McpRow, { agent }: McpSlot, enabled: boolean, project?: string) =>
    void loadout.write('mcp.setEnabled', { id: r.key, agent: agent.id, ...(project ? { project } : {}), enabled })

  return (
    <>
      <PageHeader page="mcp" />
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
          <div className="mx-auto w-full max-w-260">
            {!mcp.data ? (
              mcp.error ? (
                <Note title="MCP servers could not be read" text={mcp.error} action={{ label: 'Try Again', run: () => void reload() }} />
              ) : (
                <Note title="Reading MCP servers…" />
              )
            ) : (
              <div className="flex flex-col gap-5">
                {all.length === 0 ? (
                  problems.length > 0 ? (
                    <Note title="No MCP servers found" />
                  ) : (
                    <Note
                      title="No MCP servers yet"
                      text={`MCP servers give an agent more tools, from a program on this Mac or a service on the web. Winch looked in ${looked}.`}
                    />
                  )
                ) : (
                  <div className="flex flex-col gap-1 tabular-nums">
                    <h1 className="text-xl font-medium">MCP servers</h1>
                    <p className="text-muted-foreground">{subtitle(all, mcp.data.agents, usage)}</p>
                  </div>
                )}
                <Notices loadout={{ ...loadout, loadError: mcp.error ?? loadout.loadError, reload }} problems={problems} home={home} />
                {all.length > 0 && (
                  <>
                    <MetricTabs metrics={metrics} selected={filter.kind} onSelect={(key) => setFilter({ kind: key as Exclude<McpFilter['kind'], 'missingIn'> })} />
                    <div className="flex items-center gap-2">
                      <InputGroup size="lg" className="w-auto flex-1">
                        <InputGroupAddon>
                          <Search strokeWidth={1.75} />
                        </InputGroupAddon>
                        <InputGroupInput aria-label="Filter servers" placeholder="Filter servers" value={query} onChange={(e) => setQuery(e.target.value)} />
                      </InputGroup>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Chip size="lg" pressed={!!shown} menu>
                              {shown?.label ?? 'Show'}
                            </Chip>
                          }
                        />
                        <DropdownMenuContent align="end" className="w-auto min-w-44">
                          <DropdownMenuItem onClick={() => setFilter({ kind: 'all' })}>Any server</DropdownMenuItem>
                          {shows.map(({ filter, label, count }) => (
                            <DropdownMenuItem key={label} onClick={() => setFilter(filter)}>
                              {label}
                              <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{count}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    {rows.length > 0 ? (
                      <div ref={track}>
                        <McpList
                          rows={rows}
                          projects={projects}
                          selected={selected}
                          sort={sort}
                          now={now}
                          busy={busy}
                          short={short}
                          onSort={setSort}
                          onSelect={setSelected}
                          onToggle={toggle}
                          onRemove={(r) => setRemoving({ key: r.key, agents: [] })}
                        />
                      </div>
                    ) : (
                      <NoMatch
                        noun="server"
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
            <McpPanel
              row={row}
              projects={projects}
              now={now}
              busy={busy}
              short={short}
              onClose={() => setSelected(null)}
              onToggle={(slot) => toggle(row, slot)}
              onEnabled={(slot, enabled, project) => setEnabled(row, slot, enabled, project)}
              onRemove={() => setRemoving({ key: row.key, agents: [] })}
              onOpenRules={onOpenRules}
            />
          </>
        )}
        {dialogRow && (
          <RemoveMcpDialog
            row={dialogRow}
            asked={removing!.agents}
            projects={projects}
            busy={busy}
            short={short}
            onClose={() => setRemoving(null)}
            onRemove={(ids) => remove(dialogRow, ids)}
          />
        )}
      </div>
    </>
  )
}
