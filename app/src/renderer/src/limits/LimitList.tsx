import { Clock, TriangleAlert } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { GROUP_TITLE, Short } from '../equipment/cells'
import { ago, resetsIn, shareHint, shareText, type AgentLimits, type WindowRow } from './limit-rows'

const NAME = 'w-24 shrink-0 @[760px]/list:w-44'
const LEFT = 'w-16 shrink-0'
const RESET = 'w-20 shrink-0 @[760px]/list:w-24'
const TONE = { warn: 'text-warn', bad: 'text-destructive' }

export function AgentFrame({ id, name }: { id: string; name: string }) {
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-tile">
      <AgentMark id={id} name={name} />
    </span>
  )
}

// The share left as a neutral bar (D43), and a tick at the share of the time left: a bar that ends before its tick is used
// faster than time passes.
function Meter({ window: w, stale }: { window: WindowRow; stale: boolean }) {
  const hint = shareHint(w)
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="flex h-10 min-w-0 flex-1 items-center" />}>
        <span role="meter" aria-label={`${w.name}, ${w.scope}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={w.left ?? undefined} aria-valuetext={hint} className="relative block h-1.5 w-full rounded-full bg-meter-track">
          {w.left !== null && w.left > 0 && <span className={cn('absolute inset-y-0 left-0 rounded-full bg-meter', stale && 'opacity-50')} style={{ width: `${w.left}%` }} />}
          {w.timeLeft !== null && !stale && <span data-slot="time-left" className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-background" style={{ left: `${w.timeLeft}%` }} />}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

export function LimitList({ agents, now }: { agents: AgentLimits[]; now: number }) {
  const when = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="@container/list tabular-nums">
      <div className="flex h-9 items-center gap-6 border-b px-3 text-xs text-muted-foreground">
        <span className={NAME}>Window</span>
        <span className="flex-1">Left</span>
        <span className={LEFT} />
        <span className={RESET}>Resets in</span>
      </div>
      <div className="flex flex-col gap-4 pt-3">
        {agents.map((a) => (
          <section key={a.id} aria-label={a.name}>
            <div className="flex items-center gap-2 px-3 pb-1">
              <AgentFrame id={a.id} name={a.name} />
              <h2 className={GROUP_TITLE}>{a.name}</h2>
              {a.plan && <span className="text-xs text-muted-foreground">{a.plan}</span>}
              {a.readAt !== null && (
                <span className="text-xs">
                  <Short
                    muted
                    icon={<Clock className={cn(a.stale && 'text-warn')} />}
                    hint={`Recorded by the agent ${ago(a.readAt, now)}${a.stale ? ', too old to judge' : ''}${a.stale && a.id === 'claude' ? '. Open /usage in Claude Code to record a new reading' : ''}`}
                  >
                    {`Read ${ago(a.readAt, now)}`}
                  </Short>
                </span>
              )}
            </div>
            {a.note && <p className="px-3 py-2 text-muted-foreground">{a.note}</p>}
            <ul>
              {a.windows.map((w) => (
                <li key={w.key} data-window={w.key} className="flex h-14 items-center gap-6 rounded-xl px-3 transition-colors duration-75 hover:bg-card">
                  <span className={cn(NAME, 'flex flex-col gap-0.5')}>
                    <span className="truncate">{w.name}</span>
                    <span className="truncate text-xs text-muted-foreground" title={w.scope}>{w.scope}</span>
                  </span>
                  <Meter window={w} stale={a.stale} />
                  <span className={LEFT}>
                    <Short icon={w.tone && <TriangleAlert className={TONE[w.tone]} />} hint={shareHint(w)} muted={w.left === null}>{shareText(w)}</Short>
                  </span>
                  <span className={RESET}>
                    <Short icon={<Clock />} hint={`${w.left === null ? 'Was reset' : 'Resets'} ${when.format(w.resetsAt * 1000)}`} muted={w.left === null}>{resetsIn(w, now)}</Short>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}
