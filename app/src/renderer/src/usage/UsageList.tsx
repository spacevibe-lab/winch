import { ArrowDown, Clock, Coins } from 'lucide-react'
import { cn } from 'cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { RegistryAgent, UsageRow } from '@shared/wire'
import { Short } from '../equipment/cells'
import { AgentFrame } from '../limits/LimitList'
import { age, amount, byCost, costHint, money } from './usage-rows'

export type Group = 'projects' | 'models' | 'days'

const COST = 'w-16 shrink-0 @[760px]/list:w-24'
const AGENTS = 'w-48 shrink-0 @[760px]/list:w-72'
const TOKENS = 'w-18 shrink-0 @[760px]/list:w-24'
const LAST = 'w-14 shrink-0 @[760px]/list:w-20'
const HEAD: Record<Group, string> = { projects: 'Project', models: 'Model', days: 'Day' }
const when = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// What was used by project, model or day, the most expensive first and the days newest first. A table to a screen reader:
// it holds every figure of the chart.
export function UsageList({ group, rows, agents, now, write }: { group: Group; rows: UsageRow[]; agents: RegistryAgent[]; now: Date; write: (row: UsageRow) => { name: string; about?: string } }) {
  const byDay = group === 'days'
  const sorted = <ArrowDown className="size-3" strokeWidth={1.75} aria-hidden />
  const head = 'flex items-center gap-1 whitespace-nowrap'
  return (
    <div className="@container/list tabular-nums" role="table" aria-label={`Usage by ${HEAD[group].toLowerCase()}`}>
      <div role="row" className="flex h-9 items-center gap-3 border-b px-3 text-xs text-muted-foreground @[760px]/list:gap-4">
        <span role="columnheader" aria-sort={byDay ? 'descending' : undefined} className={cn(head, 'min-w-0 flex-1', byDay && 'text-foreground')}>{HEAD[group]}{byDay && sorted}</span>
        <span role="columnheader" aria-sort={byDay ? undefined : 'descending'} className={cn(head, COST, !byDay && 'text-foreground')}>Est. cost{!byDay && sorted}</span>
        <span role="columnheader" className={AGENTS}>Agents</span>
        <span role="columnheader" className={TOKENS}>Tokens</span>
        {!byDay && <span role="columnheader" className={cn(LAST, 'whitespace-nowrap')}>Last used</span>}
      </div>
      <div role="rowgroup" className="pt-2">
        {rows.map((row) => {
          const { name, about } = write(row)
          return (
            <div key={row.key} role="row" data-usage={row.key} className="flex h-14 items-center gap-3 rounded-xl px-3 transition-colors duration-75 hover:bg-card @[760px]/list:gap-4">
              <span role="cell" className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate" title={name}>{name}</span>
                {about && <span className="truncate text-xs text-muted-foreground" title={about}>{about}</span>}
              </span>
              <span role="cell" className={cn(COST, 'font-medium')}>
                <Short hint={costHint(row)} muted={row.usd === null}>{money(row.usd)}</Short>
              </span>
              <span role="cell" className={cn(AGENTS, 'flex items-center gap-2')}>
                <AgentCosts parts={byCost(row.clis)} agents={agents} />
              </span>
              <span role="cell" className={TOKENS}>
                <Short icon={<Coins />} hint={`${row.tokens.toLocaleString('en')} tokens, ${row.sessions} ${row.sessions === 1 ? 'session' : 'sessions'}`}>{amount(row.tokens)}</Short>
              </span>
              {!byDay && (
                <span role="cell" className={LAST}>
                  {row.lastAt !== null && <Short icon={<Clock />} hint={`Last used ${when.format(row.lastAt)}`}>{age(row.lastAt, now.getTime())}</Short>}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// The agents that cost the most, each its logo with its cost right beside it, and "+N" for the others: three in a wide
// list and two in a narrow one, so the column keeps its width however many agents there are.
function AgentCosts({ parts, agents }: { parts: UsageRow['clis']; agents: RegistryAgent[] }) {
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? id
  return (
    <>
      {parts.slice(0, 3).map((p, i) => (
        <span key={p.cli} data-agent={p.cli} className={cn('min-w-19 @[760px]/list:min-w-20', i === 2 && 'hidden @[760px]/list:block')}>
          <Short hint={`${nameOf(p.cli)}: ${costHint(p)}`} muted={p.usd === null} icon={<AgentFrame id={p.cli} name={nameOf(p.cli)} />}>{money(p.usd)}</Short>
        </span>
      ))}
      <Others parts={parts.slice(2)} nameOf={nameOf} className="@[760px]/list:hidden" />
      <Others parts={parts.slice(3)} nameOf={nameOf} className="hidden @[760px]/list:block" />
    </>
  )
}

function Others({ parts, nameOf, className }: { parts: UsageRow['clis']; nameOf: (id: string) => string; className: string }) {
  if (parts.length === 0) return null
  const unpriced = parts.reduce((sum, p) => sum + p.unpricedTokens, 0)
  return (
    <Tooltip>
      <TooltipTrigger render={<span className={cn('text-muted-foreground', className)} />}>
        <span aria-hidden>+{parts.length}</span>
        <span className="sr-only">{parts.map((p) => `${nameOf(p.cli)}: ${costHint(p)}`).join('. ')}</span>
      </TooltipTrigger>
      <TooltipContent className="px-3 py-2">
        <span className="flex w-36 flex-col gap-1 font-normal tabular-nums">
          {parts.map((p) => (
            <span key={p.cli} className="flex justify-between gap-3">
              <span>{nameOf(p.cli)}</span>
              <span>{money(p.usd)}</span>
            </span>
          ))}
          {unpriced > 0 && (
            <span className="flex justify-between gap-3">
              <span>No price</span>
              <span>{amount(unpriced)} tokens</span>
            </span>
          )}
        </span>
      </TooltipContent>
    </Tooltip>
  )
}
