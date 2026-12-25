import { useEffect, useRef, type KeyboardEvent } from 'react'
import { ChevronRight, MessageCircleQuestionMark, Trash2 } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { ACTIONS, GROUP_TITLE, ROW, ROW_ACTIONS, RowAction, Short } from '../equipment/cells'
import { SourceIcon } from '../equipment/SourceIcon'
import { STATE_LABEL, WHOLE_TOOL, type RuleFile, type RuleRow } from './rule-rows'
import { VerdictTile } from './VerdictIcon'

const VERDICT = 'w-20 shrink-0'
// What the rule is about; the panel says it where the list has no room.
const COVERS = 'hidden w-44 shrink-0 truncate text-xs text-muted-foreground @[620px]/list:block'

export function RuleList({ sections, selectedRow, selectedFile, busy, short, onSelectRow, onSelectFile, onAsk, onRemove, onEnterPanel }: {
  sections: { file: RuleFile; rows: RuleRow[] }[]
  selectedRow: string | null
  selectedFile: string | null
  busy: boolean
  short: (path: string) => string
  onSelectRow: (row: RuleRow | null) => void
  onSelectFile: (file: RuleFile) => void
  onAsk: (row: RuleRow) => void
  onRemove: (row: RuleRow) => void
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
    <div ref={box} className="@container/list">
      {rows.length > 0 && (
        <div className="flex h-9 items-center gap-4 border-b px-3 text-xs text-muted-foreground">
          <span className={VERDICT}>Verdict</span>
          <span className="min-w-0 flex-1">Rule</span>
          <span className={COVERS}>Covers</span>
          <span className={cn(ACTIONS, 'w-22')} />
        </div>
      )}
      <div className="flex flex-col gap-6 pt-4">
        {sections.map(({ file, rows: own }) => (
          <section key={file.key} aria-label={file.name}>
            <div data-current={file.key === selectedFile} className="flex h-9 items-center gap-2 rounded-xl px-3 ring-inset data-[current=true]:bg-card data-[current=true]:ring-1 data-[current=true]:ring-tile-line">
              <SourceIcon source={file.scope === 'global' ? 'global' : 'project'} className="size-3.5 text-muted-foreground" />
              <h2 className={cn(GROUP_TITLE, 'max-w-3/5 shrink-0 truncate')} title={file.name}>{file.name}</h2>
              {file.known && <span className="shrink-0 text-muted-foreground tabular-nums">{own.length}</span>}
              <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" title={short(file.path)}>{short(file.shownPath)}</span>
              <span className="ml-auto flex shrink-0 items-center pl-2 text-xs text-muted-foreground">
                {file.known ? (
                  <Button variant="ghost" size="xs" className="-mr-1.5 px-1.5 font-normal aria-expanded:bg-transparent aria-expanded:text-muted-foreground" aria-label={`Capabilities of ${file.name}`} aria-expanded={file.key === selectedFile} onClick={() => onSelectFile(file)}>
                    Capabilities
                    <ChevronRight strokeWidth={1.75} />
                  </Button>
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
                className="group/listbox flex flex-col outline-none"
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
                      className={cn(ROW, 'h-10', cursor && 'group-focus-visible/listbox:ring-2 group-focus-visible/listbox:ring-ring')}
                      // Opening the panel can move the list, so the second click of a double click may land on another row.
                      onClick={(e) => e.detail < 2 && onSelectRow(row)}
                    >
                      <span className={VERDICT}>
                        {row.open ? (
                          <Short icon={<VerdictTile verdict="open" />} hint={`${STATE_LABEL[row.verdict]}, ${WHOLE_TOOL}`}>{STATE_LABEL[row.verdict]}</Short>
                        ) : (
                          <span className={cn('flex items-center gap-1.5', row.verdict === 'allow' && 'text-muted-foreground')}>
                            <VerdictTile verdict={row.verdict} />
                            {STATE_LABEL[row.verdict]}
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate font-mono text-xs" title={row.rule}>{row.rule}</span>
                      <span className={COVERS} title={row.covers.join(' · ')}>
                        {row.covers[0]}
                        {row.covers.length > 1 && ` +${row.covers.length - 1}`}
                      </span>
                      <span className={cn(ACTIONS, 'w-22', ROW_ACTIONS)}>
                        {row.verdict === 'allow' && <RowAction label="Change to Ask" hint="Change to Ask" icon={<MessageCircleQuestionMark />} busy={busy} onClick={() => onAsk(row)} />}
                        <RowAction label={`Remove ${row.rule}…`} hint="Remove…" icon={<Trash2 />} busy={busy} onClick={() => onRemove(row)} />
                        <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden />
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  )
}
