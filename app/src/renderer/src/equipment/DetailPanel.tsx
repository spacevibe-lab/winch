import { useEffect, useRef } from 'react'
import { Copy, X } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { AgentToggle } from './AgentTile'
import { holds, type ItemRow, type Slot } from './item-rows'

function Folder({ path }: { path: string }) {
  return <span className="font-mono text-xs">{path}</span>
}

function SlotLine({ slot, item, copyFrom, max, busy, short, onToggle }: {
  slot: Slot
  item: string
  copyFrom: string | null
  max: number
  busy: boolean
  short: (p: string) => string
  onToggle: (slot: Slot) => void
}) {
  const { agent, cell } = slot
  return (
    <li className={cn('flex min-h-13 items-center gap-3 border-b py-2 last:border-b-0', slot.copyDrops && 'items-start')} data-agent={agent.id}>
      {/* A missing agent's line has its own Copy button, so the logo is not a second stop for the Tab key. */}
      <AgentToggle slot={slot} item={item} busy={busy} tabbable={!slot.copyTo} onToggle={onToggle} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{agent.name}</span>
        <span className="text-xs break-words text-muted-foreground">
          {slot.state === 'via' && 'Reads '}
          {slot.folders.map((path) => <span key={path} className="block"><Folder path={short(path)} /></span>)}
          {slot.state === 'missing' && (slot.copyTo ? (
              <>Missing · a copy{copyFrom && <> of <Folder path={short(copyFrom)} /></>} goes to <Folder path={short(slot.copyTo)} /></>
            ) : slot.copyBlocked ? `Missing · ${slot.copyBlocked}` : 'Missing')}
          {slot.copyDrops && <span className="mt-0.5 block">Keeps the name, description and instructions. Other fields, such as {slot.copyDrops}, are dropped.</span>}
          {slot.state === 'unknown' && 'Not known: some of its files could not be read'}
          {slot.state === 'notRead' && 'Winch does not read its project folders'}
        </span>
      </span>
      {slot.copyTo && (
        <Button variant="outline" className="self-center" disabled={busy} onClick={() => onToggle(slot)} aria-label={`Copy to ${agent.name}`}>
          <Copy strokeWidth={1.75} />
          Copy
        </Button>
      )}
      {holds(slot) && cell.state === 'counted' && (
        <span className="flex items-center gap-2">
          <span className="h-1 w-14 overflow-hidden rounded-full bg-meter-track" aria-hidden>
            <span className="block h-full rounded-full bg-meter" style={{ width: `${max ? (cell.sessions / max) * 100 : 0}%` }} />
          </span>
          <span className="min-w-6 text-right tabular-nums">{cell.sessions}</span>
        </span>
      )}
      {holds(slot) && cell.state === 'unmeasurable' && <span className="text-xs text-muted-foreground">Unmeasurable</span>}
      {holds(slot) && cell.state === 'scanning' && <span className="text-xs text-muted-foreground">Scanning…</span>}
    </li>
  )
}

// The selected row's panel: docked on the right of a wide page, laid over the list on a narrow one.
export function DetailPanel({ row, removeBlocked, noun, since, busy, short, onClose, onToggle, onRemove }: {
  row: ItemRow
  removeBlocked: string | null // why Remove is not offered; null when it is
  noun: string
  since: string | null
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onToggle: (slot: Slot) => void
  onRemove: () => void
}) {
  const max = Math.max(0, ...row.slots.map((s) => (s.cell.state === 'counted' ? s.cell.sessions : 0)))
  const panel = useRef<HTMLElement>(null)
  // A write disables or removes the button that had the focus; keep the focus in the panel so Escape still closes it.
  useEffect(() => {
    if (!busy && document.activeElement === document.body) panel.current?.focus({ preventScroll: true })
  }, [busy])
  // A toast that closes takes the focus with it, to the page itself; Escape has to work from there too.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && document.activeElement === document.body && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const origin = row.readOnly === 'plugin' ? `From the ${row.owner} plugin` : row.project ? `Project ${noun} · ${short(row.project)}` : `Global ${noun}`
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={row.name}
      className="absolute inset-y-0 right-0 z-30 flex w-full max-w-90 flex-col border-l bg-background outline-none @[920px]:static @[920px]:z-auto @[920px]:w-90 @[920px]:shrink-0"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b pr-3 pl-5">
        <h2 className="truncate font-medium">{row.name}</h2>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X strokeWidth={1.75} />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5">
        <div className="flex flex-col gap-1">
          <p className="break-words">{row.description || 'No description'}</p>
          <p className="text-xs break-words text-muted-foreground">{origin}</p>
        </div>
        <section className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
            <h3 className="text-2xs font-medium">Agents</h3>
            {since && <span className="text-xs">Sessions since {since}</span>}
          </div>
          <ul className="flex flex-col">
            {row.slots.map((slot) => (
              <SlotLine key={slot.agent.id} slot={slot} item={row.name} copyFrom={row.copyFrom} max={max} busy={busy} short={short} onToggle={onToggle} />
            ))}
          </ul>
        </section>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3">
        <span className="text-xs text-muted-foreground">
          {!removeBlocked
            ? 'You can undo this.'
            : row.readOnly === 'project'
              ? 'Read-only: it belongs to a project.'
              : row.readOnly === 'plugin'
                ? 'Read-only: it belongs to a plugin.'
                : `Cannot be removed: ${removeBlocked}`}
        </span>
        {!removeBlocked && (
          <Button variant="outline" disabled={busy} onClick={onRemove}>
            Remove…
          </Button>
        )}
      </div>
    </aside>
  )
}
