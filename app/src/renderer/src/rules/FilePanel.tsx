import { useEffect, useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import type { CoreFailure } from '@shared/methods'
import type { CapabilityCell, CapabilityPreview, Verdict, VerdictRule } from '@shared/wire'
import { PanelFrame } from '../equipment/PanelFrame'
import { ONE_FILE } from './RulePanel'
import { changesNothing, nextVerdict, rulesText, STATE_LABEL, VERDICTS, WHOLE_TOOL, type RuleFile } from './rule-rows'

const isOpenCell = (cell: CapabilityCell) => cell.state === 'allow' && cell.rules.some((r) => r.wide && r.verdict === 'allow')

function RuleNames({ rules }: { rules: VerdictRule[] }) {
  if (rules.length === 0) return <>nothing</>
  return rules.map((r, i) => (
    <span key={`${r.verdict} ${r.rule}`}>
      {i > 0 && ', '}
      {(i === 0 || rules[i - 1].verdict !== r.verdict) && `${r.verdict} `}
      <span className="font-mono text-foreground">{r.rule}</span>
    </span>
  ))
}

type Forecast = { of: string; preview: CapabilityPreview } | { of: string; error: string }

function CellEditor({ file, cell, busy, onSet }: { file: RuleFile; cell: CapabilityCell; busy: boolean; onSet: (to: Verdict) => void }) {
  const [verdict, setVerdict] = useState<Verdict>(() => nextVerdict(cell.state))
  const [forecast, setForecast] = useState<Forecast | null>(null)
  // Asked again for each verdict and after each read of the file; an answer for an earlier question is not shown.
  useEffect(() => {
    let current = true
    const show = (next: Forecast) => current && setForecast(next)
    window.winch.call<CapabilityPreview>('rules.preview', { scope: file.scope, dir: file.dir, capability: cell.capability, verdict }).then(
      (preview) => show({ of: verdict, preview }),
      (failure: Partial<CoreFailure>) => show({ of: verdict, error: failure.message ?? 'Winch could not reach its core.' }),
    )
    return () => {
      current = false
    }
  }, [file, cell.capability, verdict])

  const preview = forecast?.of === verdict && 'preview' in forecast ? forecast.preview : null
  const same = preview !== null && changesNothing(preview)
  const opens = preview?.resulting === 'allow' && preview.writes.some((w) => !w.rule.includes('('))
  return (
    <div className="mt-2 flex flex-col gap-2.5 rounded-lg border border-input bg-card p-3" role="group" aria-label={`Set ${cell.label}`}>
      <Segmented label={`Verdict for ${cell.label}`} options={VERDICTS} value={verdict} disabled={busy} onChange={setVerdict} />
      <dl className="flex min-h-13 flex-col gap-1 text-xs text-muted-foreground *:wrap-anywhere [&_dd]:inline [&_dt]:inline">
        {forecast && 'error' in forecast && forecast.of === verdict && <div className="text-destructive-text">{forecast.error}</div>}
        {preview && (
          <>
            <div><dt>Replaces </dt><dd><RuleNames rules={preview.replaces} /></dd></div>
            <div><dt>Writes </dt><dd><RuleNames rules={preview.writes} /></dd></div>
            <div>
              <dt>Result </dt>
              <dd className="text-foreground">{STATE_LABEL[preview.resulting]}</dd>
              {opens && <dd className="text-warn-text"> · {WHOLE_TOOL}</dd>}
              {preview.resulting !== verdict && <dd> · a rule that stays here decides</dd>}
            </div>
            {preview.alsoChanges.length > 0 && (
              <div>
                <dt>Also changes </dt>
                <dd>{preview.alsoChanges.map((c) => `${c.label} from ${STATE_LABEL[c.from]} to ${STATE_LABEL[c.to]}`).join(', ')}</dd>
              </div>
            )}
          </>
        )}
      </dl>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">{same ? 'The file already holds that.' : 'You can undo this.'}</span>
        <Button variant="outline" disabled={busy || !preview || same} onClick={() => onSet(verdict)}>
          Set to {STATE_LABEL[verdict]}
        </Button>
      </div>
    </div>
  )
}

function Cell({ file, cell, open, busy, onOpen, onSet }: {
  file: RuleFile
  cell: CapabilityCell
  open: boolean
  busy: boolean
  onOpen: (open: boolean) => void
  onSet: (to: Verdict) => Promise<boolean>
}) {
  const id = useId()
  if (cell.state === 'mixed')
    return (
      <li className="flex items-start justify-between gap-3 border-b py-2.5 last:border-b-0">
        <span className="flex flex-col">
          <span className="font-medium">{cell.label}</span>
          <span className="text-xs text-muted-foreground">Has rules for specific paths or commands here; edit the individual rules</span>
        </span>
        <span className="text-muted-foreground">Mixed</span>
      </li>
    )
  return (
    <li
      className="border-b py-2 last:border-b-0"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return
        e.stopPropagation() // the first Escape closes the choice, the next one the panel
        onOpen(false)
        document.getElementById(id)?.focus()
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium">{cell.label}</span>
        <Button
          id={id}
          variant="ghost"
          className={cn('gap-1 rounded-md pr-1.5 pl-2 font-normal aria-expanded:bg-muted', isOpenCell(cell) && 'text-foreground')}
          aria-expanded={open}
          aria-label={`${cell.label}: ${STATE_LABEL[cell.state]}${isOpenCell(cell) ? `, ${WHOLE_TOOL}` : ''}. Set for this file`}
          onClick={() => onOpen(!open)}
        >
          <span>
            {STATE_LABEL[cell.state]}
            {isOpenCell(cell) && <span className="text-warn-text"> · {WHOLE_TOOL}</span>}
          </span>
          <ChevronDown className="size-3" strokeWidth={1.75} />
        </Button>
      </div>
      {open && <CellEditor file={file} cell={cell} busy={busy} onSet={(to) => void onSet(to).then((done) => done && onOpen(false))} />}
    </li>
  )
}

// What one file permits (the core's capability grid), and the one write that sets a whole capability.
export function FilePanel({ file, busy, short, onClose, onSet }: {
  file: RuleFile
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onSet: (cell: CapabilityCell, to: Verdict) => Promise<boolean>
}) {
  const [open, setOpen] = useState<string | null>(null)
  return (
    <PanelFrame name={file.name} busy={busy} onClose={onClose}>
      <p className="font-mono text-xs wrap-anywhere text-muted-foreground">{short(file.path)}</p>
      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
          <h3 className="text-2xs font-medium">Capabilities</h3>
          <span className="text-xs tabular-nums">{rulesText(file.rows.length)}</span>
        </div>
        <ul className="flex flex-col">
          {file.grid.map((cell) => (
            <Cell key={cell.capability} file={file} cell={cell} open={open === cell.capability} busy={busy} onOpen={(on) => setOpen(on ? cell.capability : null)} onSet={(to) => onSet(cell, to)} />
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Setting a capability replaces only the rules that cover all of it; path and command rules stay.</p>
      </section>
      <p className="text-xs text-muted-foreground">{ONE_FILE}</p>
    </PanelFrame>
  )
}
