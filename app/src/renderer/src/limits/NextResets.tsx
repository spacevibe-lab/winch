import { cn } from 'cn'
import { GROUP_TITLE } from '../equipment/cells'
import { AgentFrame } from './LimitList'
import { midnights, nextResets, type AgentLimits } from './limit-rows'

const LINE = 28 // px between two lines of dots of one agent
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' })

// The next seven days, one lane per agent, so that it holds as the agents grow.
export function NextResets({ agents, now }: { agents: AgentLimits[]; now: number }) {
  const lanes = agents.map((a) => ({ ...a, resets: nextResets(a, now) })).filter((a) => a.resets.length > 0)
  if (lanes.length === 0) return null
  const days = midnights(now)
  return (
    <section aria-labelledby="next-resets" className="flex flex-col gap-2 tabular-nums">
      <h2 id="next-resets" className={cn(GROUP_TITLE, 'px-3')}>Next resets</h2>
      <div className="@container/resets rounded-xl border bg-card px-4 py-3">
        <div className="relative">
          <div className="absolute inset-y-0 right-0 left-10" aria-hidden>
            {days[0].from > 4 && <span className={cn('absolute text-xs text-muted-foreground', days[0].from <= 7 && 'hidden @[900px]/resets:inline')}>Today</span>}
            {days.map(({ at, from }) => (
              <span key={at} className="absolute inset-y-0 border-l pl-1.5 text-xs text-muted-foreground" style={{ left: `${from}%` }}>
                {from < 95 && weekday.format(at * 1000)}
              </span>
            ))}
          </div>
          <ul className="relative pt-6">
            {lanes.map((a) => (
              <li key={a.id} aria-label={a.name} className="flex items-center gap-4 py-2">
                <AgentFrame id={a.id} name={a.name} />
                <ul className="relative flex-1" style={{ height: LINE * (1 + Math.max(...a.resets.map((r) => r.level))) }}>
                  {[...new Set(a.resets.map((r) => r.level))].map((level) => (
                    <li key={level} aria-hidden className="absolute inset-x-0 h-px bg-border" style={{ top: (level + 0.5) * LINE }} />
                  ))}
                  {a.resets.map((r) => (
                    <li
                      key={r.key}
                      className={cn('absolute flex items-center gap-1.5 bg-card text-xs whitespace-nowrap', r.flip ? '-translate-x-full flex-row-reverse pl-1.5' : 'pr-1.5')}
                      style={{ left: `${r.from}%`, top: r.level * LINE, height: LINE }}
                    >
                      <span className="size-2 rounded-full bg-meter" aria-hidden />
                      <span>
                        <span className="sr-only">{weekday.format(r.at * 1000)} </span>
                        {clock.format(r.at * 1000)} <span className="text-muted-foreground">{r.names}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
