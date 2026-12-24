import type { ReactNode } from 'react'
import { FileText, HardDrive, Lock } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { LogAge } from '@shared/wire'
import { AgentLogo } from '../activity/SessionList'
import { GROUP_TITLE, ROW, Short } from '../equipment/cells'
import { shortPath } from '../equipment/item-rows'
import { AGES, allOf, byteText, canPickLogs, fileText, tickAge, type CacheRow, type LogRow, type Picks } from './storage-rows'

const GRID = 'grid grid-cols-[minmax(0,1fr)_88px_88px_88px] gap-4 @[760px]/list:grid-cols-[minmax(0,1fr)_112px_112px_112px]'

function Head({ titles }: { titles: string[] }) {
  return (
    <div className={cn(GRID, 'border-b px-3 pb-2 text-xs text-muted-foreground')}>
      {titles.map((title, i) => (
        <span key={title || i} className={cn(i === 0 && 'truncate')}>
          {title}
        </span>
      ))}
    </div>
  )
}

// The tick, or the lock that stands in its place and says why, then the agent and what the row is.
function Lead({ label, ticked, lock, disabled, cli, agent, title, children, onTick }: {
  label: string
  ticked: boolean
  lock: string | null
  disabled: boolean
  cli: string
  agent: string
  title: string
  children: ReactNode
  onTick: () => void
}) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      {lock ? (
        <Tooltip>
          <TooltipTrigger render={<span className="shrink-0" />}>
            <Lock className="size-4 text-muted-foreground" strokeWidth={1.75} role="img" aria-label={`Locked: ${lock}`} />
          </TooltipTrigger>
          <TooltipContent>{lock}</TooltipContent>
        </Tooltip>
      ) : (
        <span className="flex shrink-0" onClick={(e) => e.stopPropagation()}>
          <Checkbox aria-label={label} checked={ticked} disabled={disabled} onCheckedChange={onTick} />
        </span>
      )}
      <AgentLogo id={cli} name={agent} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{children}</span>
      </span>
    </span>
  )
}

const rowClass = (ticked: boolean, live: boolean) => cn(ROW, GRID, ticked && 'bg-card', !live && 'hover:bg-transparent')

const mono = (path: string) => (
  <span className="font-mono text-2xs" title={path}>
    {path}
  </span>
)

export function LogList({ rows, picks, agentName, home, busy, onPick }: {
  rows: LogRow[]
  picks: Picks
  agentName: (id: string) => string
  home: string | null
  busy: boolean
  onPick: (cli: string, age: LogAge | null) => void
}) {
  return (
    <section className="@container/list" aria-label="Session logs">
      <Head titles={['Session logs older than', ...AGES.map((age) => `${age} days`)]} />
      <div className="pt-2">
        {rows.map((row) => {
          const agent = agentName(row.cli)
          const picked = picks.logs[row.cli]
          const can = canPickLogs(row) && !busy
          const tick = () => onPick(row.cli, picked ? null : tickAge(row))
          const size = row.sizes[picked] ?? allOf(row)
          const what = row.state === 'unreadable' ? 'This folder could not be read' : (row.lock?.message ?? (size ? fileText(size.files) : 'No logs older than 30 days'))
          return (
            <div key={row.cli} className={rowClass(!!picked, can)} onClick={() => can && tick()}>
              <Lead label={`Session logs of ${agent}`} ticked={!!picked} lock={row.lock?.message ?? null} disabled={!can} cli={row.cli} agent={agent} title={agent} onTick={tick}>
                {row.path && !row.lock && <>{mono(shortPath(row.path, home))} · </>}
                <span title={row.lock?.message}>{what}</span>
              </Lead>
              {AGES.map((age) => {
                const { bytes } = row.sizes[age] ?? {}
                if (row.state === 'unreadable') return <span key={age} className="text-muted-foreground" title="Not known">?</span>
                if (bytes === undefined) {
                  return (
                    <span key={age} className="text-muted-foreground">
                      <span aria-hidden>–</span>
                      <span className="sr-only">None older than {age} days</span>
                    </span>
                  )
                }
                if (row.lock) return <span key={age} className="text-muted-foreground tabular-nums">{byteText(bytes)}</span>
                const on = picked === age
                return (
                  <button
                    key={age}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${agent} logs older than ${age} days, ${byteText(bytes)}`}
                    disabled={!can}
                    className={cn(
                      '-ml-2.5 flex h-8 w-fit items-center gap-2 rounded-lg px-2.5 whitespace-nowrap tabular-nums transition-colors duration-75 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                      on ? 'bg-tile text-foreground ring-1 ring-tile-line ring-inset' : 'text-muted-foreground enabled:hover:bg-raised enabled:hover:text-foreground',
                    )}
                    onClick={(e) => {
                      e.stopPropagation()
                      onPick(row.cli, on ? null : age)
                    }}
                  >
                    <span className={cn('grid size-3 shrink-0 place-items-center rounded-full border', on ? 'border-primary bg-primary' : 'border-muted-foreground')} aria-hidden>
                      {on && <span className="size-1 rounded-full bg-primary-foreground" />}
                    </span>
                    {byteText(bytes)}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </section>
  )
}

export function CacheList({ rows, picks, agentName, home, busy, onPick, onOpenActivity }: {
  rows: CacheRow[]
  picks: Picks
  agentName: (id: string) => string
  home: string | null
  busy: boolean
  onPick: (id: string) => void
  onOpenActivity: () => void
}) {
  // A process check that failed says nothing about use, so those rows never stand under In use.
  const unknown = rows.filter((r) => r.lock?.reason === 'processUnknown')
  const used = rows.filter((r) => r.lock && r.lock.reason !== 'processUnknown')
  const groups = [
    { key: 'free', label: 'Can be moved', rows: rows.filter((r) => !r.lock) },
    { key: 'used', label: 'In use', rows: used },
    { key: 'unknown', label: 'Not known', rows: unknown },
  ].filter((g) => g.rows.length > 0)
  return (
    <section className="@container/list" aria-label="Caches">
      <Head titles={['Caches', '', 'Files', 'Size']} />
      {groups.map((group) => (
        <div key={group.key} role="group" aria-label={group.label}>
          <div className="flex items-end justify-between gap-4 px-3 pt-5 pb-2">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className={GROUP_TITLE}>{group.label}</h2>
              {[...new Set(group.rows.flatMap((r) => r.lock?.message ?? []))].map((reason) => <p key={reason} className="text-xs text-muted-foreground">{reason}</p>)}
            </div>
            {group.key === 'used' && used.some((r) => r.lock!.sessions.length > 0) && (
              <Button variant="outline" onClick={onOpenActivity}>
                Show Sessions
              </Button>
            )}
          </div>
          {group.rows.map((row) => {
            const agent = agentName(row.cli)
            const ticked = picks.caches.includes(row.id)
            const can = !row.lock && !busy
            return (
              <div key={row.id} className={rowClass(ticked, can)} onClick={() => can && onPick(row.id)}>
                <Lead label={`${row.name} of ${agent}`} ticked={ticked} lock={row.lock?.message ?? null} disabled={!can} cli={row.cli} agent={agent} title={row.name} onTick={() => onPick(row.id)}>
                  {mono(shortPath(row.path, home))}
                </Lead>
                <span />
                <Short icon={<FileText />} hint={fileText(row.files)} muted={!!row.lock}>{row.files.toLocaleString('en-US')}</Short>
                <Short icon={<HardDrive />} hint={`${byteText(row.bytes)} on disk`} muted={!!row.lock}>{byteText(row.bytes)}</Short>
              </div>
            )
          })}
        </div>
      ))}
    </section>
  )
}
