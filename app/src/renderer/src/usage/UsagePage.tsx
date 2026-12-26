import { useEffect, useMemo, useState } from 'react'
import { Coins, MessagesSquare, Search } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { Progress } from '@/components/ui/progress'
import { Segmented } from '@/components/ui/segmented'
import type { RegistryAgent, TokensProgress, UsageRow } from '@shared/wire'
import { shortPath } from '../equipment/item-rows'
import { MetricTabs, type Metric } from '../equipment/MetricTabs'
import { NoMatch, Note } from '../equipment/page-parts'
import { UsageChart } from './UsageChart'
import { UsageList, type Group } from './UsageList'
import { amount, dayName, matching, money, nameOf, type Measure } from './usage-rows'
import { useUsage, type TokenScan } from './use-usage'

type Period = '7' | '30' | '90'
const PERIODS = (['7', '30', '90'] as const).map((value) => ({ value, label: `${value} days` }))
const GROUPS: { value: Group; label: string; noun: string }[] = [
  { value: 'projects', label: 'Projects', noun: 'project' },
  { value: 'models', label: 'Models', noun: 'model' },
  { value: 'days', label: 'Days', noun: 'day' },
]

// The Usage page (US1): what the agents used in the last days and what it would cost at API rates, from the token history
// the core keeps (docs/internals/tokens.md).
export function UsagePage({ scan, registry, off, now, home }: { scan: TokenScan; registry: RegistryAgent[]; off: RegistryAgent[]; now: Date; home: string | null }) {
  const [period, setPeriod] = useState<Period>('30')
  const [measure, setMeasure] = useState<Measure>('cost')
  const [group, setGroup] = useState<Group>('projects')
  const [text, setText] = useState('')
  const usage = useUsage(Number(period), now.toDateString(), scan.done, off.map((a) => a.id).join(' '))
  const { result } = usage

  // The app scans after its log scan; when that one failed, the page asks for itself.
  const idle = scan.done === 0 && !scan.scanning && scan.error === null
  const { run } = scan
  useEffect(() => {
    if (idle) void run()
  }, [idle, run])

  const agents = registry.filter((a) => a.supports.logs)
  const write = useMemo(
    () => (row: UsageRow) => {
      if (group === 'days') return { name: dayName(row.key) }
      if (group === 'models') return { name: row.key, about: row.usd === null ? 'No known price' : undefined }
      return { name: nameOf(row), about: row.path ? shortPath(row.path, home) : row.name === null ? 'Its log names no folder' : 'Folder not known' }
    },
    [group, home],
  )
  const all = result ? (group === 'days' ? result.days.filter((d) => d.tokens > 0).reverse() : result[group]) : []
  const shown = matching(all, text, (row) => Object.values(write(row)).join(' '))
  const { noun, label } = GROUPS.find((g) => g.value === group)!

  const tryAgain = async () => {
    await scan.run()
    usage.reload()
  }
  const error = usage.error ?? scan.error
  if (!result || result.scannedAt === null) {
    return (
      <Frame>
        {error ? <Note title="Usage could not be read" text={error} action={{ label: 'Try Again', run: () => void tryAgain() }} /> : <Reading progress={scan.progress} />}
      </Frame>
    )
  }

  const { total, unpricedModels: unpriced } = result
  const metrics: Metric[] = [
    { key: 'cost', label: 'Estimated cost', value: total.usd, text: total.tokens === 0 ? '$0' : money(total.usd), hint: unpriced.length > 0 ? `${unpriced.length} ${unpriced.length === 1 ? 'model has' : 'models have'} no price` : undefined },
    { key: 'tokens', icon: <Coins className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />, label: 'Tokens', value: total.tokens, text: amount(total.tokens) },
    { key: 'sessions', icon: <MessagesSquare className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />, label: 'Sessions', value: total.sessions, text: total.sessions.toLocaleString('en') },
  ]
  const notes = [
    result.since !== null && result.since > result.from && `The history begins on ${dayName(result.since)}. The agents delete their old logs, so earlier use is not known.`,
    unpriced.length > 0 && `No price is known for ${unpriced.join(', ')}, so the cost leaves out ${amount(total.unpricedTokens)} tokens.`,
    ...result.problems,
    scan.unreadable > 0 && `${scan.unreadable} session ${scan.unreadable === 1 ? 'log' : 'logs'} could not be read, so new use in ${scan.unreadable === 1 ? 'it' : 'them'} is missing.${off.length > 0 ? ' That can be a log of an agent that is turned off.' : ''}`,
    result.datedByStart > 0 && `${result.datedByStart} ${result.datedByStart === 1 ? 'log that was' : 'logs that were'} moved to the Trash before Winch kept this history ${result.datedByStart === 1 ? 'is' : 'are'} counted on the day ${result.datedByStart === 1 ? 'it' : 'they'} began.`,
    result.undatedTokens > 0 && `${amount(result.undatedTokens)} tokens are left out, because their records name no time.`,
  ].filter((n) => n !== false)

  const about = notes.length > 0 && (
    <ul aria-label="About these figures" className="flex flex-col gap-1 px-3 text-xs text-muted-foreground">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  )

  // Nothing is known of any day, so there is no figure to show, not even a zero.
  if (result.since === null) {
    return (
      <Frame>
        {error ? (
          <Note title="Usage could not be read" text={error} action={{ label: 'Try Again', run: () => void tryAgain() }} />
        ) : (
          <Note title="No usage yet" text={notes.length > 0 ? 'Winch has no use it can show yet.' : 'Winch found no session logs with token counts. Use an agent, and its cost and tokens appear here.'} />
        )}
        {about}
      </Frame>
    )
  }

  return (
    <Frame>
      <div className="flex flex-col gap-5">
        <div className="flex items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-xl font-medium">Usage</h1>
            <p className="text-muted-foreground">
              {dayName(result.from)} to {dayName(result.to)}, from session logs · cost is an estimate at API rates
            </p>
          </div>
          <Segmented label="Period" className="w-60 shrink-0" options={PERIODS} value={period} onChange={setPeriod} />
        </div>
        {error && (
          <div className="flex items-center gap-3">
            <p className="text-destructive-text">These figures may be out of date. {error}</p>
            <Button variant="outline" onClick={() => void tryAgain()}>
              Try Again
            </Button>
          </div>
        )}
        <div className="overflow-hidden rounded-xl border bg-card [&_[aria-label=Summary]]:rounded-none [&_[aria-label=Summary]]:border-0 [&_[aria-label=Summary]]:border-b">
          <MetricTabs metrics={metrics} selected={measure} onSelect={(key) => setMeasure(key as Measure)} />
          <UsageChart days={result.days} since={result.since} measure={measure} label={metrics.find((m) => m.key === measure)!.label} agents={agents} />
        </div>
        <div className="flex items-center gap-2">
          <InputGroup size="lg" className="w-auto min-w-0 flex-1">
            <InputGroupAddon>
              <Search strokeWidth={1.75} />
            </InputGroupAddon>
            <InputGroupInput aria-label={`Filter ${label.toLowerCase()}`} placeholder={`Filter ${label.toLowerCase()}`} value={text} onChange={(e) => setText(e.target.value)} />
          </InputGroup>
          <Segmented
            label="Group by"
            className="w-60 shrink-0"
            options={GROUPS}
            value={group}
            onChange={(next) => {
              setGroup(next)
              setText('')
            }}
          />
        </div>
        {all.length === 0 ? (
          <p className="px-3 text-muted-foreground">Nothing used in these days.</p>
        ) : shown.length === 0 ? (
          <NoMatch noun={noun} onClear={() => setText('')} />
        ) : (
          <UsageList group={group} rows={shown} agents={agents} now={now} write={write} />
        )}
        {about}
      </div>
    </Frame>
  )
}

// The first read takes every log there is, so it says how far it is.
function Reading({ progress }: { progress: TokensProgress | null }) {
  return (
    <div className="flex max-w-100 flex-col gap-4">
      <Note title="Reading the session logs…" text="The first time takes longest. After that, only logs that changed are read." />
      {progress && progress.total > 0 && (
        <Progress value={progress.done} max={progress.total} aria-label="Logs read" getAriaValueText={() => logsRead(progress)}>
          <span className="text-xs text-muted-foreground tabular-nums">{logsRead(progress)}</span>
        </Progress>
      )}
    </div>
  )
}

const logsRead = ({ done, total }: TokensProgress) => `${done.toLocaleString('en')} of ${total.toLocaleString('en')} logs`

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader page="usage" />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
        <div className="mx-auto w-full max-w-260">{children}</div>
      </div>
    </>
  )
}
