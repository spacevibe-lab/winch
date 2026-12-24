import { useEffect, useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupInput } from '@/components/ui/input-group'
import { Segmented } from '@/components/ui/segmented'
import type { RuleCheck, Verdict } from '@shared/wire'
import { UNDO_MS } from '../loadout'
import { STATE_LABEL, VERDICTS, type RuleFile, type RuleRow } from './rule-rows'

export function RemoveRuleDialog({ row, busy, short, onClose, onRemove }: {
  row: RuleRow
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onRemove: () => void
}) {
  const after = row.masked ? 'After that, Winch cannot bring it back, because it does not keep the hidden value.' : 'After that, you can write it again with Add Rule.'
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader className="min-w-0">
          <AlertDialogTitle className="max-w-full truncate" title={row.rule}>Remove this rule?</AlertDialogTitle>
          <AlertDialogDescription>
            Claude Code will no longer find it in this file. Other files stay as they are. You can undo this for {UNDO_MS / 1000} seconds. {after}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {/* The light frame the Hooks dialogs have: what is in it goes. */}
        <div className="flex min-w-0 flex-col gap-2 text-xs text-muted-foreground">
          <span id="rules-to-remove">Rules to remove (1)</span>
          <div className="scroll-fade-b max-h-[40vh] overflow-y-auto" role="group" aria-labelledby="rules-to-remove">
            <div className="flex flex-col gap-0.5 rounded-lg border px-3 py-2 wrap-anywhere">
              <span className="font-mono whitespace-pre-wrap text-foreground">{row.rule}</span>
              <span>{[STATE_LABEL[row.verdict], ...row.covers].join(' · ')}</span>
            </div>
          </div>
          <span className="wrap-anywhere">
            From <span className="font-mono">{short(row.file.path)}</span>
          </span>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel size="lg">Cancel</AlertDialogCancel>
          <AlertDialogAction size="lg" disabled={busy} onClick={onRemove}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const EXAMPLES = ['Bash(npm run test:*)', 'Read(./.env)', 'WebFetch(domain:github.com)']

export function AddRuleDialog({ files, first, busy, short, onClose, onAdd }: {
  files: RuleFile[] // the ones a rule can go into
  first: string // the file chosen at the start
  busy: boolean
  short: (path: string) => string
  onClose: () => void
  onAdd: (file: RuleFile, verdict: Verdict, rule: string) => void
}) {
  const [key, setKey] = useState(first)
  const [verdict, setVerdict] = useState<Verdict>('ask')
  const [rule, setRule] = useState('')
  const [check, setCheck] = useState<{ of: string; result: RuleCheck } | null>(null)
  const id = useId()
  const file = files.find((f) => f.key === key) ?? files[0]
  const text = rule.trim()

  useEffect(() => {
    if (!text) return
    let current = true
    window.winch.call<RuleCheck>('rules.check', { rule: text }).then(
      (result) => current && setCheck({ of: text, result }),
      () => current && setCheck({ of: text, result: { valid: true, message: null, wide: false } }), // the write checks again
    )
    return () => {
      current = false
    }
  }, [text])

  const checked = text && check?.of === text ? check.result : null
  const twin = file?.rows.find((r) => r.rule === text)
  const problem = checked?.message ?? (twin && `This file already has that rule under ${STATE_LABEL[twin.verdict]}.`)
  const ready = !!file && !!checked?.valid && !twin
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent
        render={
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (ready && !busy) onAdd(file, verdict, text)
            }}
          />
        }
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Add a rule</AlertDialogTitle>
          <AlertDialogDescription>Claude Code reads it from the file you choose. You can undo this.</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={id} className="text-xs text-muted-foreground">Rule</label>
            <InputGroup>
              <InputGroupInput
                id={id}
                className="font-mono text-xs"
                autoFocus
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                placeholder="Tool or Tool(pattern)"
                value={rule}
                aria-invalid={!!problem || undefined}
                aria-describedby={`${id}-hint`}
                onChange={(e) => setRule(e.target.value)}
              />
            </InputGroup>
            <p id={`${id}-hint`} className="min-h-4 text-xs text-muted-foreground" role="status">
              {problem ? (
                <span className="text-destructive-text">{problem}</span>
              ) : checked?.wide ? (
                verdict === 'allow' ? <span className="text-warn-text">Whole tool, no prompt.</span> : 'Covers the whole tool.'
              ) : null}
            </p>
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Examples">
              <span className="text-xs text-muted-foreground">Examples</span>
              {EXAMPLES.map((example) => (
                <Button key={example} type="button" variant="outline" size="xs" className="font-mono font-normal text-muted-foreground" onClick={() => setRule(example)}>
                  {example}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">Verdict</span>
            <Segmented label="Verdict" options={VERDICTS} value={verdict} onChange={setVerdict} />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">File</span>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button type="button" variant="outline" size="lg" className="w-full min-w-0 justify-start" aria-label={`File: ${file?.name}`}>
                    <span className="shrink-0">{file?.name}</span>
                    <span className="min-w-0 truncate font-mono text-xs font-normal text-muted-foreground">{file && short(file.shownPath)}</span>
                    <ChevronDown className="ml-auto size-3" strokeWidth={1.75} />
                  </Button>
                }
              />
              <DropdownMenuContent>
                {files.map((f) => (
                  <DropdownMenuItem key={f.key} title={short(f.path)} onClick={() => setKey(f.key)}>
                    <span className="truncate">{f.name}</span>
                    <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{f.exists ? f.rows.length : 'new file'}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel size="lg" type="button">Cancel</AlertDialogCancel>
          <AlertDialogAction size="lg" type="submit" disabled={busy || !ready}>
            Add Rule
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
