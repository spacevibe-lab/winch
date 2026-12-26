import { useEffect, useMemo, useState } from 'react'
import { Archive, Lock, MessagesSquare, RefreshCw, Trash2, Undo2 } from 'lucide-react'
import { cn } from 'cn'
import type { CleanMoveResult, CleanPutBackResult } from '@shared/wire'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { MetricTabs, type Metric } from '../equipment/MetricTabs'
import { Note, Problems, sentence } from '../equipment/page-parts'
import { shortPath } from '../equipment/item-rows'
import type { Loadout } from '../loadout'
import { idsOf, storageWithout } from '../switched-off'
import { CacheList, LogList } from './StorageLists'
import {
  allOf,
  byteText,
  cacheRows,
  countStorage,
  fileText,
  filterStorage,
  logRows,
  moveParams,
  NO_PICKS,
  pickAge,
  pickCache,
  pickedSize,
  progressText,
  putBackText,
  stayedText,
  validPicks,
  withoutPicks,
  type Picks,
  type StorageFilter,
} from './storage-rows'
import { useStorage } from './use-storage'

const NO_ROOTS: Record<string, string> = {}
const icon = (Icon: typeof Lock) => <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />

// The Storage page (LB7): the old session logs and the caches the agents leave behind, and one move to the Trash with
// Undo. What may be moved, and what is locked, is the core's answer; nothing is ticked until the person ticks it (RD41).
export function StoragePage({ loadout, home, onOpenActivity }: { loadout: Loadout; home: string | null; onOpenActivity: () => void }) {
  const { scan: whole, scanning, error, progress, rescan, clearProgress } = useStorage(loadout.busy)
  const [filter, setFilter] = useState<StorageFilter>('all')
  const [tried, setTried] = useState<string[]>([]) // the interrupted folders a put-back has answered for
  const [picked, setPicked] = useState<Picks>(NO_PICKS)

  const roots = loadout.rows?.roots ?? NO_ROOTS
  const scan = useMemo(() => whole && storageWithout(whole, idsOf(loadout.off), roots), [whole, loadout.off, roots])
  const logs = useMemo(() => (scan ? logRows(scan, roots) : []), [scan, roots])
  const caches = useMemo(() => (scan ? cacheRows(scan) : []), [scan])
  const count = countStorage(logs, caches)
  const shown = filterStorage(logs, caches, filter)
  // Only a tick that shows can move something: one the filter hides waits until its row is back.
  const picks = validPicks(picked, shown.logs, shown.caches)
  const size = pickedSize(picks, logs, caches)
  // Until a new scan answers, the sizes on the page can be those from before a move or an Undo.
  const busy = loadout.busy || scanning
  // What a scan locked or emptied loses its tick for good, so it never comes back ticked by itself.
  useEffect(() => {
    if (scan) setPicked((p) => validPicks(p, logs, caches))
  }, [scan, logs, caches])
  const agentName = (id: string) => loadout.registry.find((a) => a.id === id)?.name ?? id

  const move = async () => {
    const moved = await loadout.write('clean.move', moveParams(picks), undefined, (answer) => {
      const result = answer as CleanMoveResult
      const partial = stayedText(result, picks, logs, caches, agentName)
      return { about: byteText(result.moved.bytes), partial: partial && sentence(partial, home) }
    })
    clearProgress()
    if (moved) setPicked((p) => withoutPicks(p, picks))
  }

  // Files a dead core left on their way to the Trash are in no figure here, so a move waits until the person has tried to
  // put them back. One that cannot go back must not hold up the others.
  const interrupted = scan?.interrupted ?? []
  const putBack = async () => {
    if (await loadout.write('clean.putBack', {}, undefined, (answer) => putBackText(answer as CleanPutBackResult))) setTried(interrupted.map((i) => i.path))
  }

  const rowsIn = (key: StorageFilter) => {
    const { logs: l, caches: c } = filterStorage(logs, caches, key)
    return l.length + c.length
  }
  const metric = (key: StorageFilter, label: string, hint?: string, mark?: Metric['icon']): Metric => ({
    key,
    label,
    icon: mark,
    hint,
    value: rowsIn(key), // a cache of empty folders holds no file and can still be moved
    text: byteText(count[key].bytes),
  })
  const filesHint = (n: number) => (n > 0 ? fileText(n) : undefined)
  const unread = interrupted.length > 0 || logs.some((r) => r.state === 'unreadable') || (scan?.problems ?? []).length > 0
  const metrics = [
    metric('all', 'Can be moved', unread ? 'not all is counted' : undefined),
    metric('logs', 'Session logs', filesHint(count.logs.files), icon(MessagesSquare)),
    metric('caches', 'Caches', filesHint(count.caches.files), icon(Archive)),
    metric('used', 'In use', count.sessions > 0 ? `${count.sessions} open ${count.sessions === 1 ? 'session' : 'sessions'}` : undefined, icon(Lock)),
  ]
  const nothing = caches.length === 0 && logs.every((r) => r.state === 'measured' && allOf(r) === null)
  const anyPicked = Object.keys(picks.logs).length + picks.caches.length > 0

  return (
    <>
      <PageHeader page="storage" />
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
        <div className="mx-auto flex w-full max-w-260 flex-col gap-5">
          {!scan ? (
            error ? <Note title="Storage could not be measured" text={error} action={{ label: 'Try Again', run: () => void rescan() }} /> : <Note title="Measuring logs and caches…" />
          ) : (
            <>
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <h1 className="text-xl font-medium">Storage</h1>
                  <p className="text-muted-foreground">Moves to the macOS Trash, with Undo · usage counts stay</p>
                </div>
                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                  <Button size="lg" variant="ghost" disabled={busy} onClick={() => void rescan()}>
                    <RefreshCw className={cn(scanning && 'animate-spin motion-reduce:animate-none')} strokeWidth={1.75} />
                    {scanning ? 'Scanning…' : 'Scan Again'}
                  </Button>
                  {!nothing && (
                    <Button size="lg" disabled={!anyPicked || busy || interrupted.some((i) => !tried.includes(i.path))} onClick={(e) => e.detail < 2 && void move()}>
                      <Trash2 strokeWidth={1.75} />
                      {loadout.busy ? (progress ? progressText(progress) : 'Working…') : anyPicked ? `Move ${byteText(size.bytes)} to Trash` : 'Move to Trash'}
                    </Button>
                  )}
                </div>
              </div>
              {error && <p className="text-destructive-text">These sizes may be out of date. {error}</p>}
              {interrupted.length > 0 && (
                <section className="flex items-center justify-between gap-4 rounded-xl border bg-card px-4 py-3" aria-label="Interrupted move">
                  <div className="flex min-w-0 flex-col gap-1">
                    <h2 className="font-medium">A move was cut short</h2>
                    {interrupted.map(({ path, files }) => (
                      <p key={path} className="text-xs break-words text-muted-foreground">
                        {fileText(files)} {files === 1 ? 'is' : 'are'} held in <span className="font-mono text-2xs">{shortPath(path, home)}</span>
                      </p>
                    ))}
                    <p className="text-xs text-muted-foreground">Put everything back before the next move. None of it is counted below.</p>
                  </div>
                  <Button variant="outline" className="shrink-0" disabled={busy} onClick={(e) => e.detail < 2 && void putBack()}>
                    <Undo2 strokeWidth={1.75} />
                    Put Files Back
                  </Button>
                </section>
              )}
              <Problems problems={scan.problems ?? []} home={home} />
              {nothing ? (
                <p className="text-muted-foreground">{unread ? 'Winch found nothing it can move.' : 'Nothing to move. Session logs older than 30 days and caches show here.'}</p>
              ) : (
                <>
                  <MetricTabs metrics={metrics} selected={filter} onSelect={(key) => setFilter(key as StorageFilter)} />
                  {shown.logs.length > 0 && (
                    <LogList rows={shown.logs} picks={picks} agentName={agentName} home={home} busy={busy} onPick={(cli, age) => setPicked((p) => pickAge(p, cli, age))} />
                  )}
                  {shown.caches.length > 0 && (
                    <CacheList rows={shown.caches} picks={picks} agentName={agentName} home={home} busy={busy} onPick={(id) => setPicked((p) => pickCache(p, id))} onOpenActivity={onOpenActivity} />
                  )}
                  {shown.logs.length + shown.caches.length === 0 && <p className="text-muted-foreground">Nothing is left in this group.</p>}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </>
  )
}
