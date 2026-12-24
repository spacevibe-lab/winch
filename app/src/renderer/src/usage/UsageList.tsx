import { ArrowDown, Clock, Coins } from 'lucide-react'
import { cn } from 'cn'
import type { RegistryAgent, UsageRow } from '@shared/wire'
import { Short } from '../equipment/cells'
import { AgentFrame } from '../limits/LimitList'
import { age, amount, costHint, money } from './usage-rows'

export type Group = 'projects' | 'models' | 'days'

const COST = 'w-16 shrink-0 @[760px]/list:w-24'
const AGENT = 'w-22 shrink-0 @[760px]/list:w-32'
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
        {agents.map((a) => <span key={a.id} role="columnheader" className={cn(AGENT, 'truncate')}>{a.name}</span>)}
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
              {agents.map((a) => {
                const part = row.clis.find((c) => c.cli === a.id)
                return (
                  <span key={a.id} role="cell" className={cn(AGENT, 'flex items-center gap-2')}>
                    {part && (
                      <>
                        <AgentFrame id={a.id} name={a.name} />
                        <Short hint={costHint(part)} muted={part.usd === null}>{money(part.usd)}</Short>
                      </>
                    )}
                  </span>
                )
              })}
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
