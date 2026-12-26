import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, ClipboardCheck, EyeOff, FileX, Power, Trash2, TriangleAlert } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { AgentCell, COLUMN, compact, GROUP_TITLE, LastUsedCell, LITERAL, ReadOnlyLock, ROW, ROW_ACTIONS, RowAction, Short } from '../equipment/cells'
import { holds } from '../equipment/item-rows'
import { readOnlyText } from '../equipment/PanelFrame'
import { SourceIcon } from '../equipment/SourceIcon'
import { canRemoveHook, CONFIG_READ_ONLY, countedCell, eventText, hookSource, lastRun, offSlots, oneLine, weekErrors, weekRuns, whyOff, type HookRow, type HookSlot } from './hook-rows'

export const errorText = (n: number) => `${n} ${n === 1 ? 'error' : 'errors'}`

// Only the first agent, Claude Code, logs its runs, so the others stand after its figure as a logo alone, and only where
// that logo says or does something: an agent that has the hook, may have it, or can be given it.
const shownSlots = (row: HookRow) => row.slots.filter((s, i) => i === 0 || holds(s) || s.state === 'unknown' || s.copyTo)

// Where a hook comes from; nothing for one in an agent's own global file, as for a skill.
function originText(row: HookRow): string | null {
  if (row.readOnly === 'plugin') return `${row.owner} plugin`
  if (row.readOnly === 'config') return row.file.split('/').at(-1)!
  return row.project ? `${row.project.split('/').at(-1)} · ${row.file.split('/').at(-1)}` : null
}

// The columns widen late: beside the open panel the names keep their room.
const RUNS = 'w-28 shrink-0 @[880px]/list:w-40'
const PROBLEMS = 'w-20 shrink-0 @[880px]/list:w-32'
const ACTIONS = 'hidden w-14 shrink-0 @[880px]/list:flex'

export const HIDES = {
  code: 'Winch masked something that may run together with a password',
  chars: 'It holds characters that do not show, written here as their codes',
}

function ProblemsCell({ row, short }: { row: HookRow; short: (text: string) => string }) {
  const errors = weekErrors(row)
  const scanning = row.slots.some((s) => holds(s) && s.cell.state === 'scanning')
  const gone = row.missingScripts.length > 0
  const off = offSlots(row)
  const waiting = off.length > 0 && off.every((s) => s.look === 'waiting')
  // Where another agent still runs the hook, the word needs the logo of the one it is about.
  const partly = row.slots.some((s) => holds(s) && !s.off)
  const offIcon = partly ? off.map((s) => <AgentMark key={s.agent.id} id={s.agent.id} name={s.agent.name} />) : waiting ? <ClipboardCheck className="text-warn" /> : <Power className="text-warn" />
  return (
    <span className={cn(PROBLEMS, 'flex flex-wrap items-center gap-x-3')}>
      {errors > 0 && <Short icon={<TriangleAlert className="text-warn" />} hint={`${errorText(errors)} in ${weekRuns(row)} runs, last 7 days`}>{`${compact.format(errors)} / ${compact.format(weekRuns(row))}`}</Short>}
      {gone && <Short icon={<FileX className="text-warn" />} hint={row.missingScripts.length === 1 ? 'Its script is missing' : 'Its scripts are missing'}>Missing</Short>}
      {row.hides.length > 0 && <Short icon={<EyeOff className="text-warn" />} hint={row.hides.map((h) => HIDES[h]).join('. ')}>Hidden</Short>}
      {off.length > 0 && <Short icon={offIcon} hint={off.map((s) => whyOff(s.agent.name, s.off!, short)).join('. ')}>{waiting ? 'Review' : 'Off'}</Short>}
      {errors === 0 && !gone && off.length === 0 && row.hides.length === 0 && (scanning ? <Short hint="Scanning the session logs" muted>…</Short> : countedCell(row) ? <Short hint="No errors in 7 days" muted>0</Short> : <Short hint="Errors are unmeasurable" muted>n/a</Short>)}
    </span>
  )
}

export function HookList({ rows, selected, now, busy, short, onSelect, onToggle, onRemove }: {
  rows: HookRow[] // in event order
  selected: string | null
  now: Date
  busy: boolean
  short: (text: string) => string
  onSelect: (key: string | null) => void
  onToggle: (row: HookRow, slot: HookSlot) => void
  onRemove: (row: HookRow) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const at = rows.findIndex((r) => r.key === selected)
  // Where the keyboard is: the selected row, else the one selected last, else the first.
  const [lastSelected, setLastSelected] = useState(selected)
  const cursor = at >= 0 ? at : Math.max(rows.findIndex((r) => r.key === lastSelected), 0)

  useEffect(() => {
    if (selected) setLastSelected(selected)
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowDown: Math.min(cursor + 1, rows.length - 1), ArrowUp: Math.max(cursor - 1, 0), Enter: cursor, ' ': cursor, Home: 0, End: rows.length - 1 }[e.key]
    if (e.key === 'Escape') onSelect(null)
    if (to === undefined) return
    e.preventDefault()
    onSelect(rows[to].key)
  }

  return (
    <div className="@container/list">
      <div className="flex h-9 items-center gap-4 border-b px-3 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">Hook</span>
        <span className={RUNS}>Runs</span>
        <span className={PROBLEMS}>
          Problems<span className="hidden @[880px]/list:inline">, 7 days</span>
        </span>
        <span className={COLUMN.used}>Last run</span>
        <span className={ACTIONS} />
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label="Hooks"
        tabIndex={0}
        aria-activedescendant={`row-${cursor}`}
        className="group/listbox flex flex-col gap-6 rounded-xl pt-4 outline-none"
        onKeyDown={onKeyDown}
      >
        {[...Map.groupBy(rows, (r) => r.event)].map(([event, own]) => (
          <div key={event} role="group" aria-labelledby={`event-${event}`}>
            <div id={`event-${event}`} className="flex items-baseline gap-2 px-3 pb-1.5">
              <span className={GROUP_TITLE}>{event}</span>
              <span className="text-muted-foreground tabular-nums">{own.length}</span>
              <span className="truncate text-xs text-muted-foreground">{eventText(event)}</span>
            </div>
            {own.map((row) => {
              const i = rows.indexOf(row)
              const from = originText(row)
              const command = short(oneLine(row.command))
              return (
                <div
                  key={row.key}
                  id={`row-${i}`}
                  role="option"
                  aria-selected={i === at}
                  data-name={row.name}
                  className={cn(ROW, i === cursor && 'group-focus-visible/listbox:ring-2 group-focus-visible/listbox:ring-ring')}
                  // Opening the panel can move the list, so the second click of a double click may land on another row.
                  onClick={(e) => e.detail < 2 && onSelect(row.key)}
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                      <span className={cn(LITERAL, 'truncate font-mono text-xs')} title={row.name}>{row.name}</span>
                      {row.matcher && (
                        <span className={cn('flex h-5 items-center rounded-sm border border-input px-1.5 font-mono text-2xs text-muted-foreground', row.matcher.length > 6 ? 'min-w-12 shrink-[20]' : 'shrink-0')} title={`Matcher: ${row.matcher}`}>
                          <span className={cn(LITERAL, 'truncate')}>{row.matcher}</span>
                        </span>
                      )}
                      {row.readOnly && <ReadOnlyLock hint={row.readOnly === 'config' ? CONFIG_READ_ONLY : readOnlyText(row.readOnly, '')} />}
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      {from && <SourceIcon source={hookSource(row)} className="size-3" />}
                      <span className={cn(LITERAL, 'truncate')} title={command}>{[from, command !== row.name && command].filter(Boolean).join(' · ') || 'Global'}</span>
                    </span>
                  </span>
                  <span className={cn(RUNS, 'flex items-center gap-2')}>
                    {shownSlots(row).map((slot, i) => (
                      <AgentCell key={slot.agent.id} slot={slot} stateText={slot.look && (slot.look === 'off' ? 'Turned off' : 'Waiting for your review')} column={i === 0 ? 'w-18 shrink-0' : 'shrink-0'} bare={i > 0} count={slot.cell.state === 'counted' ? slot.cell.runs : null} item={row.name} busy={busy} onToggle={(s) => onToggle(row, s)} />
                    ))}
                  </span>
                  <ProblemsCell row={row} short={short} />
                  <LastUsedCell used={lastRun(row, now)} verb="ran" now={now} />
                  <span className={cn(ACTIONS, ROW_ACTIONS)}>
                    {canRemoveHook(row) && <RowAction label={`Remove ${row.name}…`} hint="Remove…" icon={<Trash2 />} busy={busy} onClick={() => onRemove(row)} />}
                    <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden />
                  </span>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
