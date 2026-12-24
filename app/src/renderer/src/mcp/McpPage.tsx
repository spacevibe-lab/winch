import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Lock, Search } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { AgentTile } from '../equipment/AgentTile'
import type { Sort } from '../equipment/item-rows'
import { dayText, NoMatch, Note, Notices } from '../equipment/page-parts'
import type { Loadout } from '../loadout'
import { McpList } from './McpList'
import { McpPanel } from './McpPanel'
import { RemoveMcpDialog } from './RemoveMcpDialog'
import { buildMcpRows, countServers, countText, filterServers, headline, mayBeMore, PROJECT_SERVERS, sortServers, subtitle, type McpFilter, type McpRow, type McpSlot } from './mcp-rows'
import { useMcp } from './use-mcp'

function Legend({ rows }: { rows: McpRow[] }) {
  const slots = rows.flatMap((r) => r.slots)
  const find = (test: (s: McpSlot) => boolean) => slots.find((s) => test(s) && s.toggle.does !== 'none') ?? slots.find(test)
  const framed = (s: McpSlot) => s.toggle.does !== 'none'
  // A missing logo has a frame only where a click copies the server, so each look has its own words.
  const labels: [McpSlot | undefined, string][] = [
    [find((s) => s.state === 'has' && !s.look), 'on'],
    [find((s) => s.look === 'off'), 'off'],
    [find((s) => s.look === 'waiting'), 'waiting for approval'],
    [slots.find((s) => s.state === 'missing' && framed(s)), 'missing'],
    [slots.find((s) => s.state === 'missing' && !framed(s)), 'missing, cannot be copied'],
    [find((s) => s.state === 'unknown'), 'not known, files could not be read'],
  ]
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
      {labels.map(
        ([slot, text]) =>
          slot && (
            <span key={text} className="flex items-center gap-1.5">
              <span aria-hidden>
                <AgentTile slot={slot} className="size-4 rounded-sm [&>svg]:size-2.5" />
              </span>
              {text}
            </span>
          ),
      )}
      {slots.some((s) => s.state === 'notRead') && <span>no logo: {PROJECT_SERVERS}</span>}
      {rows.some((r) => r.readOnly) && (
        <span className="flex items-center gap-1.5">
          <Lock className="size-3" strokeWidth={1.75} aria-hidden />
          plugin or shared project: no Copy or Remove
        </span>
      )}
    </div>
  )
}

// The MCP servers page (MS1 to MS4): which server an agent has, which runs a tool without asking and which was never used.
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
  const rows = useMemo(() => sortServers(filterServers(all, filter, query, now), sort, now), [all, filter, query, sort, now])
  const projects = mcp.data?.projects ?? []
  const row = rows.find((r) => r.key === selected) ?? null
  // The row can leave the list under an open dialog; the dialog must not come back later, or for another server.
  const dialogRow = rows.find((r) => r.key === removing?.key) ?? null
  useEffect(() => {
    if (removing && !dialogRow) setRemoving(null)
  }, [removing, dialogRow])

  const busy = loadout.busy || mcp.stale
  const problems = [...new Set([...(mcp.data?.problems ?? []), ...(loadout.usage?.problems ?? [])])]
  const reload = async () => {
    await Promise.all([loadout.reload(), mcp.reload()])
  }
  const oldest = Object.values(loadout.usage?.windows ?? {}).map((w) => w.oldest).filter((d) => d !== null).sort()[0]
  const usage =
    mcp.data?.usage === 'ready' && loadout.usage
      ? oldest ? `usage since ${dayText(oldest)}` : 'no session logs found'
      : scanFailed ? 'usage not known: the session logs could not be scanned' : 'Scanning session logs…'
  const more = (f: McpFilter) => mayBeMore(all, f, mcp.data?.rulesRead ?? true)
  const agents = all[0]?.slots.map((s) => s.agent) ?? []
  const missingAgent =
    (filter.kind === 'missingIn' && agents.find((a) => a.id === filter.agent)) || agents.toSorted((a, b) => counts.missingIn[b.id] - counts.missingIn[a.id])[0]

  // A chip with nothing behind it is not drawn; with a file unread it says "?", because the file could change that.
  const chip = (kind: Exclude<McpFilter['kind'], 'all' | 'missingIn'>, label: string, dot = false) =>
    (counts[kind] > 0 || more({ kind }) || filter.kind === kind) && (
      <Chip
        pressed={filter.kind === kind}
        dot={dot}
        count={countText(counts[kind], more({ kind }))}
        title={more({ kind }) ? 'Not known in full: some files could not be read' : undefined}
        onClick={() => setFilter({ kind })}
      >
        {label}
      </Chip>
    )

  const remove = (r: McpRow, agentIds: string[]) => {
    setRemoving(null)
    void loadout.write('mcp.remove', { id: r.key, agents: agentIds })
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
      <PageHeader page="mcp">
        <InputGroup className="max-w-50 min-w-24">
          <InputGroupAddon>
            <Search strokeWidth={1.75} />
          </InputGroupAddon>
          <InputGroupInput aria-label="Filter servers" placeholder="Filter servers" value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
      </PageHeader>
      <div className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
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
                    text="MCP servers give an agent more tools, from a program on this Mac or a service on the web. Winch looked in Claude Code's and Codex's settings, in your projects' .mcp.json files and in your Claude Code plugins."
                  />
                )
              ) : (
                <div className="flex flex-col gap-1 tabular-nums">
                  <h1 className="text-xl font-medium">{headline(all, projects, short, mcp.data.rulesRead)}</h1>
                  <p className="text-muted-foreground">{subtitle(all, usage)}</p>
                </div>
              )}
              <Notices loadout={{ ...loadout, loadError: mcp.error ?? loadout.loadError, reload }} problems={problems} home={home} />
              {all.length > 0 && (
                <>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
                    <Chip pressed={filter.kind === 'all'} onClick={() => setFilter({ kind: 'all' })}>All</Chip>
                    {chip('runs', 'Runs without asking')}
                    {chip('remote', 'Remote')}
                    {chip('scriptMissing', 'Script missing', true)}
                    {chip('off', 'Turned off somewhere')}
                    {chip('neverRan', 'Never ran')}
                    {agents.length > 1 && missingAgent && (more({ kind: 'missingIn', agent: missingAgent.id }) || filter.kind === 'missingIn' || counts.missingIn[missingAgent.id] > 0) && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Chip pressed={filter.kind === 'missingIn'}>
                              Missing in {missingAgent.name} <span className="tabular-nums">{countText(counts.missingIn[missingAgent.id], more({ kind: 'missingIn', agent: missingAgent.id }))}</span>
                              <ChevronDown strokeWidth={1.75} />
                            </Chip>
                          }
                        />
                        <DropdownMenuContent className="w-auto min-w-44">
                          {agents.map((a) => (
                            <DropdownMenuItem key={a.id} onClick={() => setFilter({ kind: 'missingIn', agent: a.id })}>
                              {a.name}
                              <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{countText(counts.missingIn[a.id], more({ kind: 'missingIn', agent: a.id }))}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <Legend rows={all} />
                  {rows.length > 0 ? (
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
                    />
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
