import type { ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import type { HookDay } from '@shared/wire'
import { AgentToggle } from '../equipment/AgentTile'
import { LITERAL } from '../equipment/cells'
import { holds } from '../equipment/item-rows'
import { PanelFrame, readOnlyText } from '../equipment/PanelFrame'
import { errorText } from './HookList'
import { countedCell, isNew, matchesTools, CONFIG_READ_ONLY, weekBars, whyOff, type HookRow, type HookSlot } from './hook-rows'

const runText = (n: number) => `${n} ${n === 1 ? 'run' : 'runs'}`

// A command or matcher that wraps between its words, or after a "|" or "/"; a flag's own dashes are no place to break,
// and only a word longer than a line breaks inside.
function Words({ text }: { text: string }) {
  return text.split(/(\s+)|(?<=[|/])/).map((part, i) => part && (/^\s/.test(part) ? part : <span key={i} className={cn(LITERAL, 'inline-block max-w-full')}>{part}</span>))
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-2xs font-medium text-muted-foreground">{label}</dt>
      {children}
    </div>
  )
}

function Week({ days, errors }: { days: HookDay[]; errors: number }) {
  const runs = days.reduce((sum, d) => sum + d.runs, 0)
  const dayTitle = (d: HookDay) => `${runText(d.runs)}${d.errors > 0 ? `, ${errorText(d.errors)}` : ''}`
  const bars = weekBars(days)
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
        <h3 className="text-2xs font-medium">Last 7 days</h3>
        <span className="text-xs tabular-nums">
          {runText(runs)}
          {errors > 0 && <> · <span className="text-warn-text">{errorText(errors)}</span></>}
        </span>
      </div>
      <div className="flex items-end gap-1.5" role="img" aria-label={`Runs per day: ${bars.map((d) => `${d.label} ${dayTitle(d)}`).join('; ')}`}>
        {bars.map((d) => (
          <span key={d.day} className="flex flex-1 flex-col items-center gap-1" title={`${d.label}: ${dayTitle(d)}`}>
            <span className="flex h-14 w-full flex-col justify-end">
              {d.runs === 0 && <span className="h-px w-full bg-border" />}
              {d.errorPx > 0 && <span className={cn('w-full rounded-t-xs bg-warn', d.okPx === 0 && 'rounded-b-xs')} style={{ height: d.errorPx }} />}
              {d.okPx > 0 && <span className={cn('w-full rounded-b-xs bg-meter/60', d.errorPx === 0 && 'rounded-t-xs')} style={{ height: d.okPx }} />}
            </span>
            <span className="text-2xs font-medium text-muted-foreground">{d.label}</span>
          </span>
        ))}
      </div>
    </section>
  )
}

function SlotLine({ slot, item, busy, short, onToggle }: { slot: HookSlot; item: string; busy: boolean; short: (p: string) => string; onToggle: (slot: HookSlot) => void }) {
  const { agent, cell } = slot
  const path = (p: string) => <span className="font-mono">{short(p)}</span>
  return (
    <li className="flex min-h-13 items-start gap-3 border-b py-2.5 last:border-b-0" data-agent={agent.id}>
      {/* A missing agent's line has its own Add button, so the logo is not a second stop for the Tab key. */}
      <span className="mt-0.5 flex">
        <AgentToggle slot={slot} item={item} busy={busy} tabbable={!slot.copyTo} onToggle={onToggle} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium">{agent.name}</span>
        <span className="text-xs break-words text-muted-foreground">
          {slot.file && path(slot.file)}
          {slot.off && <span className="block text-warn-text">{whyOff(agent.name, slot.off, short)}</span>}
          {slot.removable && slot.keeps && <span className="block">Also in config.toml, which Winch does not change</span>}
          {slot.copies > 1 && <span className="block">Written {slot.copies} times in this file</span>}
          {slot.state === 'missing' && (slot.copyTo ? <>Missing · goes into {path(slot.copyTo)}</> : slot.toggle.does === 'none' && agent.id !== 'claude' ? `Missing · Winch does not add hooks to ${agent.name}` : 'Missing')}
          {slot.copyTo && <span className="mt-0.5 block">Keeps the matcher, command and timeout. Other fields{slot.copyDrops && `, such as ${slot.copyDrops},`} are dropped.</span>}
          {slot.state === 'unknown' && 'Not known: some of its hook files could not be read'}
          {slot.state === 'notRead' && slot.title && slot.title[0].toUpperCase() + slot.title.slice(1)}
        </span>
      </span>
      {slot.copyTo && (
        <Button variant="outline" className="self-center" disabled={busy} onClick={() => onToggle(slot)} aria-label={`Add to ${agent.name}`}>
          <Plus strokeWidth={1.75} />
          Add
        </Button>
      )}
      {holds(slot) && (
        <span className="shrink-0 self-center">
          {cell.state === 'counted' && (isNew(cell) ? <span className="text-xs text-muted-foreground" title={cell.note}>Added recently</span> : <span className="tabular-nums">{cell.runs}</span>)}
          {cell.state === 'unmeasurable' && <span className="text-xs text-muted-foreground" title={cell.reason}>Unmeasurable</span>}
          {cell.state === 'scanning' && <span className="text-xs text-muted-foreground">Scanning…</span>}
        </span>
      )}
    </li>
  )
}

export function HookPanel({ row, since, busy, short, onClose, onToggle, onRemove }: {
  row: HookRow
  since: string | null
  busy: boolean
  short: (text: string) => string
  onClose: () => void
  onToggle: (slot: HookSlot) => void
  onRemove: () => void
}) {
  const counted = countedCell(row)
  return (
    <PanelFrame name={row.name} mono busy={busy} removeBlocked={row.readOnly === 'config' ? `${CONFIG_READ_ONLY}.` : row.readOnly && readOnlyText(row.readOnly, '')} onRemove={onRemove} onClose={onClose}>
      <dl className="flex flex-col gap-3">
        <Field label="Event">
          <dd className="break-words">
            <span className="font-mono text-xs">{row.event}</span>
            {row.matcher && (
              <>
                {' '}
                <span className="text-muted-foreground">{matchesTools(row.event) ? 'for tools' : 'for'}</span> <span className="font-mono text-xs wrap-anywhere"><Words text={row.matcher} /></span>
              </>
            )}
          </dd>
        </Field>
        <Field label="Command">
          <dd className="font-mono text-xs wrap-anywhere whitespace-pre-wrap"><Words text={short(row.command)} /></dd>
          {row.hides.includes('code') && <dd className="text-xs text-warn-text">Winch masked something that may run together with a password, where ⟨…⟩ stands. Read the whole command in {short(row.file)}.</dd>}
          {row.hides.includes('chars') && <dd className="text-xs text-warn-text">It holds characters that do not show or that move the others. They are written as their codes, such as ⟨U+202E⟩.</dd>}
        </Field>
        {row.missingScripts.length > 0 && (
          <Field label="Script missing">
            {row.missingScripts.map((path) => (
              <dd key={path} className="font-mono text-xs wrap-anywhere text-warn-text">{short(path)}</dd>
            ))}
          </Field>
        )}
      </dl>
      {counted && isNew(counted) && (
        <section className="flex flex-col gap-0.5">
          <h3 className="text-2xs font-medium text-muted-foreground">Last 7 days</h3>
          <p>Added recently, no runs in the logs.</p>
        </section>
      )}
      {counted && !isNew(counted) && <Week days={counted.last7Days} errors={counted.errorsLast7Days} />}
      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
          <h3 className="text-2xs font-medium">Agents</h3>
          {counted && !isNew(counted) && since && <span className="text-xs">Runs since {since}</span>}
        </div>
        <ul className="flex flex-col">
          {row.slots.map((slot) => (
            <SlotLine key={slot.agent.id} slot={slot} item={row.name} busy={busy} short={short} onToggle={onToggle} />
          ))}
        </ul>
        {row.countShared && (
          <p className="text-xs text-muted-foreground">These runs include another hook with the same event and command. The logs do not tell them apart.</p>
        )}
      </section>
    </PanelFrame>
  )
}
