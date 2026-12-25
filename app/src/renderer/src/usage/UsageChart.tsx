import { cn } from 'cn'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { RegistryAgent, UsageRow } from '@shared/wire'
import { amount, dayName, labelled, ticks, tickText, valueOf, valueText, type Measure } from './usage-rows'

const HEIGHT = 200

// One bar a day in the neutral grey of the meters (D43). Its figures by agent are in the hint, and the Days list has every
// one of them as text, so the drawing itself is hidden from a screen reader.
export function UsageChart({ days, since, measure, label, agents }: { days: UsageRow[]; since: string | null; measure: Measure; label: string; agents: RegistryAgent[] }) {
  const scale = ticks(Math.max(...days.map((d) => valueOf(d, measure))), measure)
  const share = (value: number) => (value / scale[0]) * 100
  const unpriced = (d: UsageRow) => measure === 'cost' && d.usd === null && d.tokens > 0
  const empty = days.every((d) => d.tokens === 0)
  return (
    <div role="img" aria-label={`${label} by day. The Days list has the figures.`} className="flex gap-3 px-4 pt-6 pb-3 text-xs text-muted-foreground tabular-nums">
      <div className="relative w-10 text-right" style={{ height: HEIGHT }} aria-hidden>
        {!empty && scale.map((v) => (
          <span key={v} className="absolute right-0 -translate-y-1/2" style={{ top: `${100 - share(v)}%` }}>{tickText(v, scale[2], measure)}</span>
        ))}
      </div>
      <div className="min-w-0 flex-1" aria-hidden>
        <div className="relative flex" style={{ height: HEIGHT }}>
          {scale.map((v) => <span key={v} className="absolute inset-x-0 h-px bg-border" style={{ top: `${100 - share(v)}%` }} />)}
          {empty && <span className="absolute inset-0 grid place-items-center">Nothing used in these days</span>}
          {!empty && days.map((d) => (
            <Tooltip key={d.key} disableHoverablePopup>
              <TooltipTrigger render={<span data-day={d.key} className="group/day relative flex h-full flex-1 items-end justify-center" />}>
                {/* A dashed stub is a day that was used at no known price: it is neither $0 nor a height. */}
                <span
                  className={cn(
                    'w-3/5 max-w-6 rounded-t-sm',
                    unpriced(d) ? 'h-2 border border-b-0 border-dashed border-muted-foreground group-hover/day:border-foreground' : 'bg-meter opacity-60 group-hover/day:bg-foreground group-hover/day:opacity-100',
                  )}
                  style={unpriced(d) ? undefined : { height: `${share(valueOf(d, measure))}%`, minHeight: valueOf(d, measure) > 0 ? 2 : 0 }}
                />
              </TooltipTrigger>
              {/* Just over the bar, not over the whole column. */}
              <TooltipContent className="px-3 py-2" sideOffset={8 - HEIGHT * (1 - share(valueOf(d, measure)) / 100)}>
                <span className="flex w-36 flex-col gap-1 font-normal tabular-nums">
                  <Line name={dayName(d.key)} value={since !== null && d.key < since ? 'Not known' : valueText(d, measure)} strong />
                  {agents.map((a) => {
                    const part = d.clis.find((c) => c.cli === a.id)
                    return part && <Line key={a.id} name={a.name} value={valueText(part, measure)} />
                  })}
                  {measure === 'cost' && d.unpricedTokens > 0 && <Line name="No price" value={`${amount(d.unpricedTokens)} tokens`} />}
                </span>
              </TooltipContent>
            </Tooltip>
          ))}
        </div>
        <div className="mt-2 flex">
          {days.map((d, i) => (
            <span key={d.key} className="relative h-4 flex-1">
              {labelled(i, days.length) && <span className={cn('absolute whitespace-nowrap', days.length > 7 && i === days.length - 1 ? '-right-2' : 'left-1/2 -translate-x-1/2')}>{dayName(d.key)}</span>}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function Line({ name, value, strong = false }: { name: string; value: string; strong?: boolean }) {
  return (
    <span className={cn('flex justify-between gap-3', strong && 'font-medium')}>
      <span>{name}</span>
      <span>{value}</span>
    </span>
  )
}
