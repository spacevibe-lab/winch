import { Plus } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { AgentToggle } from './AgentTile'
import { PanelFrame, readOnlyText } from './PanelFrame'
import { holds, lastUsed, type ItemRow, type Slot } from './item-rows'

function Folder({ path }: { path: string }) {
  // It breaks after a slash first.
  return <span className="font-mono text-xs">{path.split(/(?<=\/)/).map((part, i) => <span key={i} className="inline-block max-w-full">{part}</span>)}</span>
}

function SlotLine({ slot, item, copyFrom, max, compares, busy, short, onToggle }: {
  slot: Slot
  item: string
  copyFrom: string | null
  max: number
  compares: boolean // more than one agent has a figure, so a bar says something
  busy: boolean
  short: (p: string) => string
  onToggle: (slot: Slot) => void
}) {
  const { agent, cell } = slot
  return (
    <li className={cn('flex min-h-13 items-center gap-3 border-b py-2 last:border-b-0', slot.copyDrops && 'items-start')} data-agent={agent.id}>
      {/* A missing agent's line has its own Add button, so the logo is not a second stop for the Tab key. */}
      <AgentToggle slot={slot} item={item} busy={busy} tabbable={!slot.copyTo} onToggle={onToggle} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{agent.name}</span>
        <span className="text-xs break-words text-muted-foreground">
          {slot.state === 'via' && 'Reads '}
          {slot.folders.map((path) => <span key={path} className="block"><Folder path={short(path)} /></span>)}
          {slot.state === 'missing' && (slot.copyTo ? (
              <>Missing · {copyFrom ? <>the one in <Folder path={short(copyFrom)} /> goes into</> : 'goes into'} <Folder path={short(slot.copyTo)} /></>
            ) : slot.copyBlocked ? `Missing · ${slot.copyBlocked}` : 'Missing')}
          {slot.copyDrops && <span className="mt-0.5 block">Keeps the name, description and instructions. Other fields, such as {slot.copyDrops}, are dropped.</span>}
          {slot.state === 'unknown' && 'Not known: some of its files could not be read'}
          {slot.state === 'notRead' && 'Winch does not read its project folders'}
        </span>
      </span>
      {slot.copyTo && (
        <Button variant="outline" className="self-center" disabled={busy} onClick={() => onToggle(slot)} aria-label={`Add to ${agent.name}`}>
          <Plus strokeWidth={1.75} />
          Add
        </Button>
      )}
      {holds(slot) && cell.state === 'counted' && (
        <span className="flex items-center gap-2">
          {compares && (
            <span className="h-1 w-14 overflow-hidden rounded-full bg-meter-track" aria-hidden>
              <span className="block h-full rounded-full bg-meter" style={{ width: `${max ? (cell.sessions / max) * 100 : 0}%` }} />
            </span>
          )}
          <span className="min-w-6 text-right tabular-nums">{cell.sessions}</span>
        </span>
      )}
      {holds(slot) && cell.state === 'unmeasurable' && <span className="text-xs text-muted-foreground">Unmeasurable</span>}
      {holds(slot) && cell.state === 'scanning' && <span className="text-xs text-muted-foreground">Scanning…</span>}
    </li>
  )
}

export function DetailPanel({ row, removeBlocked, noun, since, now, busy, short, onClose, onToggle, onRemove }: {
  row: ItemRow
  removeBlocked: string | null // why Remove is not offered; null when it is
  noun: string
  since: string | null
  now: Date
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onToggle: (slot: Slot) => void
  onRemove: () => void
}) {
  const figures = row.slots.flatMap((s) => (holds(s) && s.cell.state === 'counted' ? [s.cell.sessions] : []))
  const used = lastUsed(row, now)
  const origin = row.readOnly === 'plugin' ? `From the ${row.owner} plugin` : row.project ? `Project ${noun} · ${short(row.project)}` : `Global ${noun}`
  return (
    <PanelFrame
      name={row.name}
      busy={busy}
      removeBlocked={removeBlocked && readOnlyText(row.readOnly, removeBlocked)}
      onRemove={onRemove}
      onClose={onClose}
    >
      <div className="flex flex-col gap-1">
        <p className="break-words text-muted-foreground">{row.description || 'No description'}</p>
        <p className="text-xs break-words text-muted-foreground">{origin}{used.day ? ` · Last used ${used.label.toLowerCase()}` : used.state === 'neverRan' || used.state === 'addedRecently' ? ` · ${used.label}` : ''}</p>
      </div>
      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
          <h3 className="text-2xs font-medium">Agents</h3>
          {since && <span className="text-xs">Sessions since {since}</span>}
        </div>
        <ul className="flex flex-col">
          {row.slots.map((slot) => (
            <SlotLine key={slot.agent.id} slot={slot} item={row.name} copyFrom={row.copyFrom} max={Math.max(0, ...figures)} compares={figures.length > 1} busy={busy} short={short} onToggle={onToggle} />
          ))}
        </ul>
      </section>
    </PanelFrame>
  )
}
