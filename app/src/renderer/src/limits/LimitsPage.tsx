import { useEffect, useMemo, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { AgentMark } from '@/components/agent-mark'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { MetricTabs, type Metric } from '../equipment/MetricTabs'
import { Note } from '../equipment/page-parts'
import type { RegistryAgent } from '@shared/wire'
import { idsOf } from '../switched-off'
import { LimitList } from './LimitList'
import { NextResets } from './NextResets'
import { ALL_MODELS, buildLimits, needsSeconds, shareText, tightest } from './limit-rows'
import { useLimits } from './use-limits'

const names = new Intl.ListFormat('en', { type: 'conjunction' })
const seconds = () => Date.now() / 1000

// The Limits page (LM1): the share left of every usage window, how it compares with the time left, and what is reset when.
export function LimitsPage({ start = 'all', off }: { start?: string; off: RegistryAgent[] }) {
  const limits = useLimits(idsOf(off).join(' '))
  const [now, setNow] = useState(seconds)
  const [filter, setFilter] = useState(start)
  const agents = useMemo(() => buildLimits(limits.entries ?? [], limits.registry, now), [limits.entries, limits.registry, now])

  // Only a running countdown needs every second.
  const ticking = needsSeconds(agents, now)
  useEffect(() => setNow(seconds()), [limits.entries])
  useEffect(() => {
    const timer = setInterval(() => setNow(seconds()), ticking ? 1000 : 15_000)
    return () => clearInterval(timer)
  }, [ticking])

  const windows = agents.flatMap((a) => a.windows)
  const judged = agents.some((a) => !a.stale && a.windows.some((w) => w.timeLeft !== null))
  const metrics: Metric[] = [
    { key: 'all', label: 'All windows', value: windows.length, hint: `${agents.length} ${agents.length === 1 ? 'agent' : 'agents'}` },
    ...agents.map((a) => {
      const least = tightest(a)
      const which = least && `${least.name.toLowerCase()}${least.scope === ALL_MODELS ? '' : ` ${least.scope}`}`
      return {
        key: a.id,
        icon: <AgentMark id={a.id} name={a.name} />,
        label: a.name,
        value: a.windows.length || null, // rows with nothing known left are still listed by a click
        text: least ? shareText(least) : a.windows.length > 0 ? '?' : undefined,
        hint: least ? `${least.over ? 'the limit' : 'left'}, ${which}` : a.windows.length > 0 ? 'reset since the last reading' : undefined,
      }
    }),
    {
      key: 'behind',
      label: 'Faster than time',
      short: 'Fast',
      value: judged ? windows.filter((w) => w.behind).length : null,
      icon: <TriangleAlert className="size-3.5 shrink-0 text-warn" strokeWidth={1.75} aria-hidden />,
    },
  ]
  // A filter whose agent left, or whose last window is no longer fast, shows everything again.
  const picked = metrics.find((m) => m.key === filter && m.value)?.key ?? 'all'
  const shown =
    picked === 'all' ? agents
    : picked === 'behind' ? agents.map((a) => ({ ...a, windows: a.windows.filter((w) => w.behind) })).filter((a) => a.windows.length > 0)
    : agents.filter((a) => a.id === picked)

  return (
    <>
      <PageHeader page="limits" />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
        <div className="mx-auto w-full max-w-260">
          {!limits.entries ? (
            limits.error ? (
              <Note title="Limits could not be read" text={limits.error} action={{ label: 'Try Again', run: () => void limits.reload() }} />
            ) : (
              <Note title="Reading limits…" />
            )
          ) : agents.length === 0 ? (
            <Note title="No limits yet" text={`Winch shows how much of each usage window is left for ${names.format(limits.registry.map((a) => a.name))}. It found ${limits.registry.length === 1 ? 'it not' : 'neither'} on this Mac.`} />
          ) : (
            <div className="flex flex-col gap-5">
              <div className="flex flex-col gap-1">
                <h1 className="text-xl font-medium">Limits</h1>
                <p className="text-muted-foreground">Share left of each usage window, from the agents’ own files</p>
              </div>
              {limits.error && (
                <div className="flex items-center gap-3">
                  <p className="text-destructive-text">These figures may be out of date. {limits.error}</p>
                  <Button variant="outline" onClick={() => void limits.reload()}>
                    Try Again
                  </Button>
                </div>
              )}
              <MetricTabs metrics={metrics} selected={picked} onSelect={setFilter} />
              <LimitList agents={shown} now={now} />
              <NextResets agents={shown} now={now} />
            </div>
          )}
        </div>
      </div>
    </>
  )
}
