import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, FileX, Trash2, TriangleAlert } from 'lucide-react'
import { cn } from 'cn'
import { AgentCell, COLUMN, LastUsedCell, ReadOnlyLock, ROW, ROW_ACTIONS, RowAction, Short } from '../equipment/cells'
import { readOnlyText } from '../equipment/PanelFrame'
import { SourceIcon } from '../equipment/SourceIcon'
import { canRemoveHook, CONFIG_READ_ONLY, countedCell, eventText, hookSource, lastRun, weekErrors, type HookRow, type HookSlot } from './hook-rows'

export const errorText = (n: number) => `${n} ${n === 1 ? 'error' : 'errors'}`

// Where a hook comes from; nothing for one in an agent's own global file, as for a skill.
function originText(row: HookRow): string | null {
  if (row.readOnly === 'plugin') return `${row.owner} plugin`
  if (row.readOnly === 'config') return row.file.split('/').at(-1)!
  return row.project ? `${row.project.split('/').at(-1)} · ${row.file.split('/').at(-1)}` : null
}

// One column more than Skills has, so they widen later: beside the open panel the names keep their room.
const AGENT = 'w-16 shrink-0 @[880px]/list:w-36'
const PROBLEMS = 'w-16 shrink-0 @[880px]/list:w-24'
const ACTIONS = 'hidden w-14 shrink-0 @[880px]/list:flex'

function ProblemsCell({ row }: { row: HookRow }) {
  const errors = weekErrors(row)
  const gone = row.missingScripts.length > 0
  return (
    <span className={cn(PROBLEMS, 'flex flex-wrap items-center gap-x-3')}>
      {errors > 0 && <Short icon={<TriangleAlert className="text-warn" />} hint={`${errorText(errors)} in 7 days`}>{String(errors)}</Short>}
      {gone && <Short icon={<FileX className="text-warn" />} hint={row.missingScripts.length === 1 ? 'Its script is missing' : 'Its scripts are missing'}>Gone</Short>}
      {errors === 0 && !gone && (countedCell(row) ? <Short hint="No errors in 7 days" muted>0</Short> : <Short hint="Errors are unmeasurable" muted>n/a</Short>)}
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
  const agents = rows[0]?.slots.map((slot) => slot.agent) ?? []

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
        {agents.map((a) => (
          <span key={a.id} className={cn(AGENT, 'truncate')}>
            <span className="@[880px]/list:hidden">{a.name.split(' ')[0]}</span>
            <span className="hidden @[880px]/list:inline">{a.name} runs</span>
          </span>
        ))}
        <span className={PROBLEMS}>Problems</span>
        <span className={COLUMN.used}>Last run</span>
        <span className={ACTIONS} />
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label="Hooks"
        tabIndex={0}
        aria-activedescendant={`row-${cursor}`}
        className="group/listbox flex flex-col gap-4 rounded-xl pt-3 outline-none"
        onKeyDown={onKeyDown}
      >
        {[...Map.groupBy(rows, (r) => r.event)].map(([event, own]) => (
          <div key={event} role="group" aria-labelledby={`event-${event}`}>
            <div id={`event-${event}`} className="flex items-baseline gap-2 px-3 pb-1">
              <span className="font-medium">{event}</span>
              <span className="truncate text-xs text-muted-foreground">{eventText(event)}</span>
            </div>
            {own.map((row) => {
              const i = rows.indexOf(row)
              const from = originText(row)
              const command = short(row.command)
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
                      <span className="truncate font-mono text-xs" title={row.name}>{row.name}</span>
                      {row.matcher && (
                        <span className="flex h-5 max-w-1/2 shrink-0 items-center rounded-sm border border-input px-1.5 font-mono text-2xs text-muted-foreground" title={`Matcher: ${row.matcher}`}>
                          <span className="truncate">{row.matcher}</span>
                        </span>
                      )}
                      {row.readOnly && <ReadOnlyLock hint={row.readOnly === 'config' ? CONFIG_READ_ONLY : readOnlyText(row.readOnly, '')} />}
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                      {from && <SourceIcon source={hookSource(row)} className="size-3" />}
                      <span className="truncate">{[from, command !== row.name && command].filter(Boolean).join(' · ') || 'Global'}</span>
                    </span>
                  </span>
                  {row.slots.map((slot) => (
                    <AgentCell key={slot.agent.id} slot={slot} column={AGENT} count={slot.cell.state === 'counted' ? slot.cell.runs : null} item={row.name} busy={busy} onToggle={(s) => onToggle(row, s)} />
                  ))}
                  <ProblemsCell row={row} />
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
