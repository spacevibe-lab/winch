import { useMemo, type ReactNode } from 'react'
import { Bot, MessagesSquare, Webhook, Zap } from 'lucide-react'
import { cn } from 'cn'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentLogo } from '../activity/SessionList'
import { compact, GROUP_TITLE, ROW } from '../equipment/cells'
import { shortPath } from '../equipment/item-rows'
import { Note, Notices, problemsOf } from '../equipment/page-parts'
import type { Loadout } from '../loadout'
import { agentRows, LATER, type AgentRow, type Figure, type FigureKey } from './agent-rows'

const GRID = 'grid grid-cols-[minmax(0,1fr)_repeat(4,72px)] gap-2 @[760px]/list:grid-cols-[minmax(0,1fr)_repeat(4,96px)]'
const FIGURES: { key: FigureKey; label: string; one: string; many: string; icon: typeof Zap }[] = [
  { key: 'skills', label: 'Skills', one: 'skill', many: 'skills', icon: Zap },
  { key: 'subagents', label: 'Subagents', one: 'subagent', many: 'subagents', icon: Bot },
  { key: 'hooks', label: 'Hooks', one: 'hook', many: 'hooks', icon: Webhook },
  { key: 'activity', label: 'Sessions', one: 'session in its logs', many: 'sessions in its logs', icon: MessagesSquare },
]

// A figure opens the page of what it counts. That page lists every agent's, and Activity only the open sessions.
function FigureCell({ agent, figure, spec, onOpen }: { agent: string; figure: Figure; spec: (typeof FIGURES)[number]; onOpen: () => void }) {
  const { value, partial, why } = figure
  const hint = value === null ? (why ?? 'Not known') : `${value.toLocaleString('en-US')} ${value === 1 ? spec.one : spec.many}${partial ? ', and some files could not be read' : ''}`
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" className={cn('-ml-2.5 w-fit tabular-nums', value ? 'text-foreground' : 'text-muted-foreground')} aria-label={`${agent}: ${hint}`} onClick={onOpen} />}
      >
        <spec.icon className="size-3.5 text-muted-foreground" strokeWidth={1.75} />
        {value === null ? '?' : `${compact.format(value)}${partial ? '+' : ''}`}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title}>
      <div className="flex items-baseline gap-2 px-3 pt-5 pb-2">
        <h2 className={GROUP_TITLE}>{title}</h2>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </div>
  )
}

// The Agents page (LB7) as far as the core goes: the agents Winch reads, and the ones it is built for next. Pinning,
// switching an agent off and finding the others on this Mac are not drawn until the core can do them (EP-R1).
export function AgentsPage({ loadout, home, onOpen }: { loadout: Loadout; home: string | null; onOpen: (page: FigureKey) => void }) {
  const { rows, registry, usage, scanning } = loadout
  const list = useMemo(() => (rows ? agentRows(rows, registry, usage, scanning) : []), [rows, registry, usage, scanning])
  const here = list.filter((r) => r.onMac)
  const absent = list.filter((r) => !r.onMac)

  const row = (r: AgentRow) => (
    <div key={r.agent.id} className={cn(ROW, GRID, 'hover:bg-transparent')}>
      <span className="flex min-w-0 items-center gap-3">
        <AgentLogo id={r.agent.id} name={r.agent.name} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">{r.agent.name}</span>
          {r.path && (
            <span className="truncate font-mono text-2xs text-muted-foreground" title={r.path}>
              {shortPath(r.path, home)}
            </span>
          )}
        </span>
      </span>
      {r.onMac && FIGURES.map((spec) => <FigureCell key={spec.key} agent={r.agent.name} figure={r.figures[spec.key]} spec={spec} onOpen={() => onOpen(spec.key)} />)}
    </div>
  )

  return (
    <>
      <PageHeader page="agents" />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
        <div className="mx-auto flex w-full max-w-260 flex-col gap-5">
          {!rows ? (
            loadout.loadError ? <Note title="Agents could not be read" text={loadout.loadError} action={{ label: 'Try Again', run: () => void loadout.reload() }} /> : <Note title="Reading agents…" />
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <h1 className="text-xl font-medium">Agents</h1>
                <p className="text-muted-foreground">
                  Winch reads {here.length} {here.length === 1 ? 'agent' : 'agents'} on this Mac
                </p>
              </div>
              <Notices loadout={loadout} problems={problemsOf(loadout)} home={home} />
              <div className="@container/list">
                <div className={cn(GRID, 'border-b px-3 pb-2 text-xs text-muted-foreground')}>
                  <span>Agent</span>
                  {FIGURES.map((f) => (
                    <span key={f.key}>{f.label}</span>
                  ))}
                </div>
                {here.length > 0 && <Group title="On this Mac">{here.map(row)}</Group>}
                {absent.length > 0 && <Group title="Not on this Mac">{absent.map(row)}</Group>}
                <Group title="Not read yet" note="Winch does not look for these">
                  <ul className="flex flex-wrap gap-x-6 gap-y-3 px-3 pt-2 text-muted-foreground">
                    {LATER.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                </Group>
              </div>
            </>
          )}
        </div>
      </div>
    </>
  )
}
