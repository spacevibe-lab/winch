import { useEffect, useRef, type KeyboardEvent } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { Button } from '@/components/ui/button'
import { COLUMN, ROW } from '../equipment/ItemList'
import { rulesText, STATE_LABEL, WHOLE_TOOL, type RuleFile, type RuleRow } from './rule-rows'

export function RuleList({ sections, selectedRow, selectedFile, busy, short, onSelectRow, onSelectFile, onAsk, onEnterPanel }: {
  sections: { file: RuleFile; rows: RuleRow[] }[]
  selectedRow: string | null
  selectedFile: string | null
  busy: boolean
  short: (path: string) => string
  onSelectRow: (row: RuleRow | null) => void
  onSelectFile: (file: RuleFile) => void
  onAsk: (row: RuleRow) => void
  onEnterPanel: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const rows = sections.flatMap((s) => s.rows)
  const indexOf = new Map(rows.map((row, i) => [row.key, i]))

  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"], [data-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [selectedRow, selectedFile])

  // Each file's rules are a listbox of their own; the arrow keys walk on into the next file.
  const onKeyDown = (own: RuleRow[]) => (e: KeyboardEvent) => {
    if (e.key === 'Escape') return onSelectRow(null)
    const at = own.findIndex((r) => r.key === selectedRow)
    const i = indexOf.get(own[Math.max(at, 0)].key)!
    const to = { ArrowDown: at < 0 ? i : i + 1, ArrowUp: at < 0 ? i : i - 1, Enter: i, ' ': i, Home: 0, End: rows.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    // Enter on the open rule goes on into its panel: with many files that is far away by Tab.
    if (at >= 0 && (e.key === 'Enter' || e.key === ' ')) return onEnterPanel()
    const row = rows[Math.min(Math.max(to, 0), rows.length - 1)]
    onSelectRow(row)
    if (!own.includes(row)) box.current?.querySelector<HTMLElement>(`[role="listbox"][data-file="${CSS.escape(row.file.key)}"]`)?.focus()
  }

  return (
    <div ref={box} className="overflow-hidden rounded-xl border bg-card">
      <div className="flex h-9 items-center gap-3 border-b pr-3 pl-4 text-xs text-muted-foreground">
        <span className="flex min-w-0 flex-1 items-center gap-2 text-foreground [&_svg]:size-3">
          <AgentMark id="claude" name="Claude Code" />
          Claude Code rules, by file
        </span>
        <span>Verdict</span>
        <span className={COLUMN.end} />
      </div>
      {sections.map(({ file, rows: own }, s) => (
        <section key={file.key} aria-label={file.name} className="group/file border-b last:border-b-0">
          <div
            data-current={file.key === selectedFile}
            className={cn(
              'relative flex h-9 items-center gap-2 bg-accent/50 pr-3 pl-4 data-[current=true]:bg-raised data-[current=true]:before:absolute data-[current=true]:before:inset-y-1.5 data-[current=true]:before:left-0 data-[current=true]:before:w-0.5 data-[current=true]:before:rounded-full data-[current=true]:before:bg-primary',
              own.length > 0 && 'border-b',
            )}
          >
            <h2 className="max-w-3/5 shrink-0 truncate font-medium" title={file.name}>{file.name}</h2>
            <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" title={short(file.path)}>{short(file.shownPath)}</span>
            <span className="ml-auto flex shrink-0 items-center gap-2 pl-2 text-xs text-muted-foreground">
              {file.known ? (
                <>
                  <span className="tabular-nums" title={rulesText(file.rows.length)}>{own.length < file.rows.length ? `${own.length} of ${file.rows.length}` : own.length}</span>
                  <Button variant="ghost" size="xs" className="px-1.5 font-normal aria-expanded:bg-transparent aria-expanded:text-muted-foreground" aria-label={`Capabilities of ${file.name}`} aria-expanded={file.key === selectedFile} onClick={() => onSelectFile(file)}>
                    Capabilities
                    <ChevronRight strokeWidth={1.75} />
                  </Button>
                </>
              ) : (
                <span>Rules not known</span>
              )}
            </span>
          </div>
          {own.length > 0 && (
            <div
              role="listbox"
              aria-label={`Rules in ${file.name}`}
              data-file={file.key}
              tabIndex={0}
              aria-activedescendant={`rule-${indexOf.get((own.find((r) => r.key === selectedRow) ?? own[0]).key)}`}
              className={cn('group/listbox flex flex-col outline-none', s === sections.length - 1 && 'rounded-b-xl')}
              onKeyDown={onKeyDown(own)}
            >
              {own.map((row, i) => {
                const cursor = row.key === selectedRow || (i === 0 && !own.some((r) => r.key === selectedRow))
                return (
                  <div
                    key={row.key}
                    id={`rule-${indexOf.get(row.key)}`}
                    role="option"
                    aria-selected={row.key === selectedRow}
                    data-rule={row.rule}
                    className={cn(ROW, 'group/rule last:border-b-0', cursor && 'group-focus-visible/listbox:ring-2 group-focus-visible/listbox:ring-ring group-focus-visible/listbox:ring-inset')}
                    // Opening the panel can move the list, so the second click of a double click may land on another row.
                    onClick={(e) => e.detail < 2 && onSelectRow(row)}
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-mono text-xs" title={row.rule}>{row.rule}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {row.covers[0]}
                        {row.open && <> · <span className="text-warn-text">{WHOLE_TOOL}</span></>}
                      </span>
                    </span>
                    {row.verdict === 'allow' && (
                      // The panel offers the same change to the keyboard.
                      <Button
                        variant="outline"
                        tabIndex={-1}
                        className="hidden group-hover/rule:inline-flex"
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (e.detail < 2) onAsk(row)
                        }}
                      >
                        Change to Ask
                      </Button>
                    )}
                    <span className="shrink-0 text-muted-foreground">{STATE_LABEL[row.verdict]}</span>
                    <ChevronRight className={cn(COLUMN.end, 'text-muted-foreground/70')} strokeWidth={1.75} aria-hidden />
                  </div>
                )
              })}
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
