import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Plus, Search } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import type { CoreMethod } from '@shared/methods'
import type { Verdict } from '@shared/wire'
import { shortPath } from '../equipment/item-rows'
import { NoMatch, Note, Notices } from '../equipment/page-parts'
import type { Loadout } from '../loadout'
import { CodexCard } from './CodexCard'
import { FilePanel } from './FilePanel'
import { AddRuleDialog, RemoveRuleDialog } from './RuleDialogs'
import { RuleList } from './RuleList'
import { RulePanel } from './RulePanel'
import { buildFiles, countRules, filterFiles, findRow, headline, shownFiles, type RuleFile, type RuleFilter, type RuleRow, type Selection } from './rule-rows'
import { useRules } from './use-rules'

// The Rules page (RL1): what each settings file of Claude Code allows, asks for and denies, and Codex's settings beside it.
export function RulesPage({ loadout, home }: { loadout: Loadout; home: string | null }) {
  const rules = useRules(loadout)
  const [filter, setFilter] = useState<RuleFilter>({ kind: 'all' })
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Selection | null>(null)
  const [removing, setRemoving] = useState(false)
  const [adding, setAdding] = useState(false)

  const dialog = useRef(0) // one number for each time Add Rule opens or closes
  const content = useRef<HTMLDivElement>(null)
  const showAdd = (open: boolean) => {
    dialog.current++
    setAdding(open)
  }

  const roots = loadout.rows?.roots
  const claude = roots?.claude ?? `${home ?? '~'}/.claude`
  const files = useMemo(() => buildFiles(rules.snapshots ?? [], `${claude}/settings.json`), [rules.snapshots, claude])
  const counts = useMemo(() => countRules(files), [files])
  const sections = useMemo(() => filterFiles(files, filter, query), [files, filter, query])
  const short = (path: string) => shortPath(path, home)
  const shortText = (text: string) => (home ? text.replaceAll(`${home}/`, '~/') : text)

  // A panel shows only what is in the list, so a filter that hides the row closes it.
  const found = selected?.rule != null ? findRow(files, selected) : null
  const row = sections.some((s) => s.rows.some((r) => r.key === found?.key)) ? found : null
  const file = selected && selected.rule === null ? (sections.find((s) => s.file.key === selected.file && s.file.known)?.file ?? null) : null
  useEffect(() => {
    if (removing && !row) setRemoving(false)
  }, [removing, row])

  // Closing the panel gives the focus back to the list it was opened from.
  const close = () => {
    const from = selected?.file
    const inPanel = document.activeElement?.closest('aside')
    setSelected(null)
    if (inPanel && from) content.current?.querySelector<HTMLElement>(`[role="listbox"][data-file="${CSS.escape(from)}"]`)?.focus({ preventScroll: true })
  }

  const write = (method: CoreMethod, target: RuleFile, params: Record<string, unknown>) => 
    // The core's sentence names the project's folder only; where two share that name, the toast shows the path too.
    loadout.write(method, { scope: target.scope, dir: target.dir, ...params }, target.name.includes('/') ? short(target.path) : undefined)
  const change = (r: RuleRow, to: Verdict) => {
    // The selection follows the rule to its new verdict, also when the filter then hides it.
    void write('rules.changeVerdict', r.file, { rule: r.rule, from: r.verdict, to }).then((done) => {
      if (done) setSelected((s) => (s?.file === r.file.key && s.rule === r.rule && s.verdict === r.verdict ? { ...s, verdict: to } : s))
    })
  }
  const remove = (r: RuleRow) => {
    setRemoving(false)
    // Else the panel would stay open on the same text under another verdict.
    void write('rules.remove', r.file, { verdict: r.verdict, rule: r.rule }).then((done) => {
      if (done) setSelected((s) => (s?.file === r.file.key && s.rule === r.rule && s.verdict === r.verdict ? null : s))
    })
  }
  const add = (target: RuleFile, verdict: Verdict, rule: string) => {
    const mine = dialog.current
    void write('rules.add', target, { verdict, rule }).then((done) => {
      // A refusal is in the toast, and what was typed stays. A dialog closed meanwhile has nothing left to follow.
      if (!done || dialog.current !== mine) return
      showAdd(false)
      setFilter({ kind: 'all' })
      setQuery('')
      setSelected({ file: target.key, rule, verdict })
    })
  }

  const chip = (kind: Exclude<RuleFilter['kind'], 'file'>) => ({ pressed: filter.kind === kind, onClick: () => setFilter({ kind }) })
  const countChip = (kind: 'open' | Verdict) => {
    const hidden = counts.unknown && counts[kind] === 0
    return { ...chip(kind), count: hidden ? '?' : counts[kind], title: hidden ? 'Not known: some settings files could not be read' : undefined }
  }
  const inMenu = shownFiles(files)
  const picked = filter.kind === 'file' ? inMenu.find((f) => f.key === filter.key) : undefined
  const problems = [...new Set(files.flatMap((f) => f.problems))]
  const codex = rules.snapshots?.[0]?.codex
  // A rule cannot go into a file Winch could not read: the core would refuse it.
  const targets = files.filter((f) => f.known)

  return (
    <>
      <PageHeader page="rules">
        <InputGroup className="max-w-50 min-w-24">
          <InputGroupAddon>
            <Search strokeWidth={1.75} />
          </InputGroupAddon>
          <InputGroupInput aria-label="Filter rules" placeholder="Filter rules" value={query} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>
        <Button variant="outline" disabled={targets.length === 0} onClick={() => showAdd(true)}>
          <Plus className="size-3.5" strokeWidth={1.75} />
          Add Rule
        </Button>
      </PageHeader>
      <div ref={content} className="@container relative flex min-h-0 flex-1">
        <div className="min-w-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
          {!rules.snapshots ? (
            rules.error ? (
              <Note title="Rules could not be read" text={rules.error} action={{ label: 'Try Again', run: () => void rules.reload() }} />
            ) : (
              <Note title="Reading rules…" />
            )
          ) : (
            <div className="flex flex-col gap-5">
              {counts.all === 0 ? (
                <Note
                  title={counts.unknown ? 'No rules found' : 'No rules yet'}
                  text="A rule makes Claude Code allow, ask about or deny something, such as a command, a folder or a website. Write one with Add Rule, or set a file's Capabilities in the list. Winch looked in the global settings file and in each project's shared and local one."
                />
              ) : (
                <div className="flex flex-col gap-1 tabular-nums">
                  <h1 className="text-xl font-medium">{headline(counts)}</h1>
                  <p className="text-muted-foreground">
                    Claude Code permission rules in {counts.files} {counts.files === 1 ? 'file' : 'files · each file is read on its own, never merged'}
                  </p>
                </div>
              )}
              <Notices loadout={{ ...loadout, loadError: rules.error ?? loadout.loadError, scanError: null, reload: async () => void (await Promise.all([loadout.reload(), rules.reload()])) }} problems={problems} home={home} />
              {problems.length > 0 && <p className="-mt-3 text-xs text-muted-foreground">Winch changes nothing in {problems.length === 1 ? 'that file' : 'those files'}. Fix {problems.length === 1 ? 'it' : 'them'} and come back to this window: Winch reads the files again.</p>}
              {counts.all > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
                  <Chip {...chip('all')}>All</Chip>
                  <Chip {...countChip('open')} dot>Whole tool, no prompt</Chip>
                  <Chip {...countChip('allow')}>Allow</Chip>
                  <Chip {...countChip('ask')}>Ask</Chip>
                  <Chip {...countChip('deny')}>Deny</Chip>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Chip pressed={filter.kind === 'file'}>
                          <span className="max-w-50 truncate">{picked?.name ?? 'File'}</span>
                          <ChevronDown strokeWidth={1.75} />
                        </Chip>
                      }
                    />
                    <DropdownMenuContent className="w-auto max-w-80 min-w-44">
                      {inMenu.map((f) => (
                        <DropdownMenuItem key={f.key} title={short(f.path)} onClick={() => setFilter({ kind: 'file', key: f.key })}>
                          <span className="truncate">{f.name}</span>
                          <span className="ml-auto pl-4 text-muted-foreground tabular-nums">{f.known ? f.rows.length : '?'}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
              {sections.length > 0 ? (
                <RuleList
                  sections={sections}
                  selectedRow={row?.key ?? null}
                  selectedFile={file?.key ?? null}
                  busy={rules.busy}
                  short={short}
                  onSelectRow={(r) => setSelected(r && { file: r.file.key, rule: r.rule, verdict: r.verdict })}
                  onSelectFile={(f) => setSelected((s) => (s?.file === f.key && s.rule === null ? null : { file: f.key, rule: null }))}
                  onAsk={(r) => change(r, 'ask')}
                  onEnterPanel={() => content.current?.querySelector<HTMLElement>('aside [aria-pressed="true"]')?.focus()}
                />
              ) : (
                <NoMatch
                  noun="rule"
                  onClear={() => {
                    setFilter({ kind: 'all' })
                    setQuery('')
                  }}
                />
              )}
              {codex && <CodexCard codex={codex} path={`${roots?.codex ?? `${home ?? '~'}/.codex`}/config.toml`} short={shortText} />}
            </div>
          )}
        </div>
        {(row || file) && <div className="absolute inset-0 z-20 bg-scrim @[920px]:hidden" aria-hidden onClick={(e) => e.detail < 2 && setSelected(null)} />}
        {row && <RulePanel row={row} busy={rules.busy} short={short} onClose={close} onVerdict={(to) => change(row, to)} onRemove={() => setRemoving(true)} />}
        {file && <FilePanel key={file.key} file={file} busy={rules.busy} short={short} onClose={close} onSet={(cell, verdict) => write('rules.setCapability', file, { capability: cell.capability, verdict })} />}
        {row && removing && <RemoveRuleDialog row={row} busy={rules.busy} short={short} onClose={() => setRemoving(false)} onRemove={() => remove(row)} />}
        {adding && <AddRuleDialog files={targets} first={file?.key ?? row?.file.key ?? 'global:'} busy={rules.busy} short={short} onClose={() => showAdd(false)} onAdd={add} />}
      </div>
    </>
  )
}
