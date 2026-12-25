import { useState } from 'react'
import { cn } from 'cn'
import { ChevronRight, Globe, KeyRound, Plus, SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import type { McpDefinition, McpRule, McpServer } from '@shared/wire'
import { coreText } from '../core-text'
import { AgentToggle } from '../equipment/AgentTile'
import { holds } from '../equipment/item-rows'
import { PanelFrame } from '../equipment/PanelFrame'
import { argsCount, baseName, differsUnseen, isRemote, lastUsedOf, lastUsedWhy, projectName, PROJECT_SERVERS, readOnlyWhy, runsIn, type McpRow, type McpSlot } from './mcp-rows'

interface Names {
  short: (text: string) => string
  project: (path: string) => string
}

function Definition({ definition, short }: { definition: McpDefinition; short: Names['short'] }) {
  const remote = isRemote(definition)
  const Icon = remote ? Globe : SquareTerminal
  const kind = remote ? 'Remote server' : definition.transport === 'stdio' ? 'Local server' : 'Server of an unknown type'
  const address = remote ? definition.url : definition.command
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5">
          <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
          {kind}
          {definition.transport === 'sse' && ' · SSE'}
          {definition.transport === 'ws' && ' · WebSocket'}
        </p>
        {address && <p className="font-mono text-xs wrap-anywhere">{short(address)}</p>}
        {!remote && !!definition.hiddenArgs && <p className="text-xs text-muted-foreground">{argsCount(definition.hiddenArgs)}, because arguments can hold secrets.</p>}
        {remote && definition.urlHidden && <p className="text-xs text-muted-foreground">{definition.host ? 'The rest of the address' : 'The address'} is hidden, because it can hold secrets.</p>}
        {definition.scriptMissing.map((path) => (
          <p key={path} className="text-xs wrap-anywhere text-warn-text">
            Script missing: <span className="font-mono">{short(path)}</span>
          </p>
        ))}
      </div>
      {definition.hidden.length > 0 && (
        <div className="flex flex-col gap-2">
          <h4 className="text-2xs font-medium text-muted-foreground">Hidden values</h4>
          <ul className="flex flex-col">
            {definition.hidden.map((h, i) => (
              <li key={`${i} ${h.name}`} className="flex items-center justify-between gap-3 border-b py-2">
                <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                  <KeyRound className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                  <span className="truncate font-mono text-xs text-foreground" title={h.name}>{h.name}</span>
                  <span className="shrink-0 text-xs">{h.kind}</span>
                </span>
                <span className={cn('text-xs text-muted-foreground', h.from ? 'min-w-0 truncate' : 'shrink-0')} title={h.from && `from $${h.from}`}>
                  {h.from ? `from $${h.from}` : 'Hidden'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

function ProjectPicker({ projects, busy, names, onPick }: { projects: string[]; busy: boolean; names: Names; onPick: (path: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="xs" className="-ml-2 self-start font-normal text-muted-foreground" disabled={busy} />}>
        Turn off in a project…
      </PopoverTrigger>
      <PopoverContent align="start" className="p-0">
        <Command label="Projects">
          <CommandInput aria-label="Search projects" placeholder="Search projects" />
          <CommandList className="mt-1">
            <CommandEmpty>No project matches.</CommandEmpty>
            {projects.map((path) => (
              <CommandItem
                key={path}
                value={path}
                onSelect={() => {
                  setOpen(false)
                  onPick(path)
                }}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{baseName(path)}</span>
                  <span className="truncate font-mono text-xs text-muted-foreground" title={path}>{names.short(path)}</span>
                </span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

const SCOPE: Record<McpServer['source'], (server: McpServer, names: Names) => string> = {
  user: () => 'user scope',
  plugin: (s) => `from the ${s.plugin} plugin`,
  shared: (s, n) => `shared in ${n.project(s.project!)}`,
  local: (s, n) => `only you, in ${n.project(s.project!)}`,
}

const list = new Intl.ListFormat('en', { type: 'conjunction' })

// What Claude Code does with the server, by project.
function ClaudeLines({ row, slot, projects, busy, names, onEnabled }: {
  row: McpRow
  slot: McpSlot
  projects: string[]
  busy: boolean
  names: Names
  onEnabled: (enabled: boolean, project: string) => void
}) {
  const { server } = row
  const { cell } = slot
  const project = server.project && names.project(server.project)
  const perProject = server.source === 'user' || server.source === 'plugin'
  const others = projects.filter((p) => !row.offIn.includes(p))
  return (
    <>
      {cell.state === 'skipped' && <span className="text-warn-text">Claude Code does not load it. {cell.skipped}.</span>}
      {perProject && cell.state === 'on' && (
        <span>{row.offIn.length === 0 ? 'On in every project.' : `On in every project except ${list.format(row.offIn.map(names.project))}.`}</span>
      )}
      {cell.state === 'waiting' && <span><span className="text-warn-text">Waiting for approval in {project}.</span> Approve it in Claude Code, which asks the next time you open the project.</span>}
      {cell.state === 'rejected' && <span>Turned down in Claude Code's settings for {project}.</span>}
      {server.source === 'shared' && cell.state === 'on' && <span>Approved in {project}.</span>}
      {cell.replacedIn?.length ? (
        <span>In {list.format(cell.replacedIn.map(names.project))}, the project's own server {server.source === 'plugin' ? 'with this address or command' : 'of this name'} is used instead.</span>
      ) : null}
      {perProject && cell.switchable && row.offIn.length > 0 && (
        <span className="mt-1 flex flex-col">
          {row.offIn.map((path) => (
            <span key={path} className="flex h-8 items-center justify-between gap-3 text-sm text-foreground">
              <span className="truncate" title={path}>{names.project(path)}</span>
              <Switch checked={false} disabled={busy} aria-label={`${row.name} in ${names.project(path)}`} onCheckedChange={() => onEnabled(true, path)} />
            </span>
          ))}
        </span>
      )}
      {perProject && cell.state === 'on' && cell.switchable && others.length > 0 && <ProjectPicker projects={others} busy={busy} names={names} onPick={(path) => onEnabled(false, path)} />}
      {server.source === 'local' && cell.state !== 'skipped' && cell.switchable && (
        <span className="mt-1 flex h-8 items-center justify-between gap-3 text-sm text-foreground">
          <span>{cell.state === 'off' ? 'Turned off' : 'Turned on'}</span>
          <Switch checked={cell.state !== 'off'} disabled={busy} aria-label={`${row.name} in ${project}`} onCheckedChange={(on) => onEnabled(on, server.project!)} />
        </span>
      )}
    </>
  )
}

function MissingLines({ row, slot, names }: { row: McpRow; slot: McpSlot; names: Names }) {
  const { cell, agent } = slot
  if (!cell.copy?.ok) {
    const why = slot.toggle.does === 'none' ? slot.toggle.why : ''
    return <span>Missing · {why}</span>
  }
  const definition = row.definition
  const carried = cell.copy.carries > 0
  const keeps = isRemote(definition) ? (carried ? 'the URL and headers' : 'the URL') : carried ? 'the command, arguments and environment' : 'the command and arguments'
  return (
    <>
      <span>
        Missing{cell.file && <> · goes into <span className="font-mono">{names.short(cell.file)}</span></>}
      </span>
      <span>
        Keeps {keeps}
        {carried && '; hidden values are carried, never shown'}.
      </span>
      {cell.copy.drops.length > 0 && <span>Drops {list.format(cell.copy.drops.map(coreText))}.</span>}
      {cell.copy.signIn && <span>{agent.name} may ask you to sign in again.</span>}
    </>
  )
}

function AgentLine({ row, slot, projects, now, busy, names, onToggle, onEnabled }: {
  row: McpRow
  slot: McpSlot
  projects: string[]
  now: Date
  busy: boolean
  names: Names
  onToggle: (slot: McpSlot) => void
  onEnabled: (slot: McpSlot, enabled: boolean, project?: string) => void
}) {
  const { agent, cell } = slot
  const copy = slot.toggle.does === 'copy'
  const last = holds(slot) ? lastUsedOf([cell])(now) : null
  return (
    <li className="flex min-h-13 items-start gap-3 border-b py-2.5 last:border-b-0" data-agent={agent.id}>
      {/* A missing agent's line has its own Add button, so the logo is not a second stop for the Tab key. */}
      <span className="mt-0.5 flex">
        {slot.state === 'notRead' ? <span className="size-6" /> : <AgentToggle slot={slot} item={row.name} busy={busy} tabbable={!copy} onToggle={onToggle} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center justify-between gap-3">
          <span className="font-medium">{agent.name}</span>
          {last && <span className="text-xs whitespace-nowrap text-muted-foreground" title={lastUsedWhy([cell], last)}>{last.label}</span>}
          {copy && (
            <Button variant="outline" disabled={busy} onClick={() => onToggle(slot)} aria-label={`Add to ${agent.name}`}>
              <Plus strokeWidth={1.75} />
              Add
            </Button>
          )}
        </span>
        <span className="flex flex-col gap-0.5 text-xs break-words text-muted-foreground">
          {holds(slot) && (
            <span>
              {cell.file && <span className="font-mono wrap-anywhere">{names.short(cell.file)}</span>}
              {agent.id === 'claude' && <>{cell.file && ' · '}{SCOPE[row.server.source](row.server, names)}</>}
            </span>
          )}
          {holds(slot) && cell.use === 'unmeasurable' && cell.reason && <span>Unmeasurable: {cell.reason}</span>}
          {last?.state === 'addedRecently' && cell.note && <span>{cell.note}</span>}
          {holds(slot) && agent.id === 'claude' && (
            <ClaudeLines row={row} slot={slot} projects={projects} busy={busy} names={names} onEnabled={(on, project) => onEnabled(slot, on, project)} />
          )}
          {holds(slot) && agent.id === 'codex' && cell.switchable && (
            <span className="mt-1 flex h-8 items-center justify-between gap-3 text-sm text-foreground">
              <span>{cell.state === 'off' ? 'Turned off' : 'Turned on'}</span>
              <Switch checked={cell.state !== 'off'} disabled={busy} aria-label={`${row.name} in ${agent.name}`} onCheckedChange={(on) => onEnabled(slot, on)} />
            </span>
          )}
          {slot.state === 'missing' && <MissingLines row={row} slot={slot} names={names} />}
          {slot.state === 'unknown' && <span>Not known: its file could not be read{cell.file && <> (<span className="font-mono">{names.short(cell.file)}</span>)</>}</span>}
          {slot.state === 'notRead' && <span>{PROJECT_SERVERS}</span>}
        </span>
      </span>
    </li>
  )
}

function RuleLine({ rule, only, names, onOpenRules }: { rule: McpRule; only: string[] | null; names: Names; onOpenRules: () => void }) {
  const verdict = rule.verdict[0].toUpperCase() + rule.verdict.slice(1)
  const where = rule.dir === null ? 'every project' : `${names.project(rule.dir)} · ${rule.scope === 'local' ? 'only you' : 'shared'}`
  return (
    <li className="flex items-center justify-between gap-3 border-b py-2 last:border-b-0">
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-mono text-xs" title={rule.rule}>{rule.rule}</span>
        <span className="text-xs text-muted-foreground">
          {verdict} · {where}
          {!!only?.length && ` · runs only in ${list.format(only.map(names.project))}`}
        </span>
      </span>
      <Button variant="ghost" size="xs" className="-mr-2 shrink-0 font-normal text-muted-foreground" onClick={onOpenRules} aria-label={`Rules, for ${rule.rule}`}>
        Rules
        <ChevronRight strokeWidth={1.75} />
      </Button>
    </li>
  )
}

function Rules({ server, names, onOpenRules }: { server: McpServer; names: Names; onOpenRules: () => void }) {
  const runs = (r: McpRule) => runsIn(server, r)?.length !== 0
  const asked = server.rules.filter(runs)
  const rest = server.rules.filter((r) => !runs(r))
  const rows = (rules: McpRule[]) => (
    <ul className="flex flex-col">
      {rules.map((rule) => (
        <RuleLine key={`${rule.verdict} ${rule.scope} ${rule.dir} ${rule.rule}`} rule={rule} only={runsIn(server, rule)} names={names} onOpenRules={onOpenRules} />
      ))}
    </ul>
  )
  return (
    <section className="flex flex-col gap-2" aria-label="Runs without asking in Claude Code">
      <h3 className="text-2xs font-medium text-muted-foreground">Runs without asking in Claude Code</h3>
      {asked.length > 0 ? rows(asked) : rest.length > 0 && <p>Nothing.</p>}
      {rest.length > 0 && (
        <>
          <h3 className="mt-2 text-2xs font-medium text-muted-foreground">Other rules that name it</h3>
          {rows(rest)}
        </>
      )}
      {rest.length === 0 && (
        <p className="text-xs text-muted-foreground">{asked.length > 0 ? 'No other' : 'No'} Claude Code rule in the files read names this server.</p>
      )}
    </section>
  )
}

export function McpPanel({ row, projects, now, busy, writing, short, onClose, onToggle, onEnabled, onRemove, onOpenRules }: {
  row: McpRow
  projects: string[]
  now: Date
  busy: boolean
  writing: boolean
  short: (text: string) => string
  onClose: () => void
  onToggle: (slot: McpSlot) => void
  onEnabled: (slot: McpSlot, enabled: boolean, project?: string) => void
  onRemove: () => void
  onOpenRules: () => void
}) {
  const { server } = row
  const inClaude = row.slots.some((s) => s.agent.id === 'claude' && holds(s))
  const known = [...new Set([...projects, ...row.offIn])]
  const names: Names = { short, project: (path) => projectName(path, known, short) }
  const removable = row.slots.some((s) => holds(s) && s.cell.removable)
  const blocked = row.readOnly ? `${readOnlyWhy(row.readOnly)}.` : removable ? null : 'Cannot be removed: its file could not be read'
  const defined = row.slots.filter((s) => s.cell.definition)
  const copies = row.slots.some((s) => s.toggle.does === 'copy')
  return (
    <PanelFrame name={row.name} busy={busy} writing={writing} removeBlocked={blocked} onRemove={onRemove} onClose={onClose}>
      {row.differs ? (
        defined.map((slot) => (
          <section key={slot.agent.id} className="flex flex-col gap-3" aria-label={`Definition in ${slot.agent.name}`}>
            <h3 className="text-2xs font-medium text-muted-foreground">In {slot.agent.name}</h3>
            <Definition definition={slot.cell.definition!} short={short} />
          </section>
        ))
      ) : row.definition ? (
        <Definition definition={row.definition} short={short} />
      ) : (
        <p>Not known: its file could not be read.</p>
      )}
      {differsUnseen(row) && <p className="-mt-4 text-xs text-muted-foreground">They differ in a part that is not shown here.</p>}
      {defined.some((s) => s.cell.definition!.hidden.length > 0) && (
        <p className="-mt-4 text-xs text-muted-foreground">Env and header values are never shown.{copies && ' Adding the server to an agent carries them.'}</p>
      )}
      <section className="flex flex-col gap-2" aria-label="Agents">
        <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
          <h3 className="text-2xs font-medium">Agents</h3>
          <span className="text-xs">Last used</span>
        </div>
        <ul className="flex flex-col">
          {row.slots.map((slot) => (
            <AgentLine key={slot.agent.id} row={row} slot={slot} projects={projects} now={now} busy={busy} names={names} onToggle={onToggle} onEnabled={onEnabled} />
          ))}
        </ul>
      </section>
      {inClaude || server.rules.length > 0 ? (
        <Rules server={server} names={names} onOpenRules={onOpenRules} />
      ) : (
        <p className="text-xs text-muted-foreground">Winch does not check which tools Codex runs without asking.</p>
      )}
    </PanelFrame>
  )
}
