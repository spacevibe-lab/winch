import { useEffect, useRef, useState } from 'react'
import { Activity, HardDrive, Scale, Zap } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { MetricTabs, type Metric } from '../equipment/MetricTabs'
import { Note, Notices, sentence } from '../equipment/page-parts'
import { RemoveDeadDialog, RemoveHookDialog } from '../hooks/HookDialogs'
import { hookNames, idsOf, removableDead, type HookRow } from '../hooks/hook-rows'
import type { Loadout } from '../loadout'
import { countJobs, JOBS, jobHint, keptAs, saidName, storedId, type Finding, type Job, type Target } from './inbox-rows'
import { InboxList } from './InboxList'
import type { Inbox } from './use-inbox'

const list = new Intl.ListFormat('en', { type: 'conjunction' })
const JOB_ICON = { control: Scale, balance: Zap, watch: Activity, clean: HardDrive }

function readText(readAt: number | null, now: Date): string {
  const minutes = readAt === null ? 0 : Math.floor((now.getTime() - readAt) / 60_000)
  return minutes < 1 ? 'read just now' : `read ${minutes} min ago`
}

// The Inbox (LB7): what the other pages know that needs a decision. A row opens the page it comes from; Keep takes it off
// the list, and Remove is offered for a hook whose script is missing.
export function InboxPage({ inbox, loadout, now, home, onOpen }: { inbox: Inbox; loadout: Loadout; now: Date; home: string | null; onOpen: (target: Target) => void }) {
  const [view, setView] = useState<'open' | 'kept'>('open')
  const [job, setJob] = useState<Job | 'all'>('all')
  const [removing, setRemoving] = useState<string | null>(null) // the finding the dialog was opened for
  const content = useRef<HTMLDivElement>(null)

  const { unknown, reading } = inbox
  const all = view === 'open' ? inbox.open : inbox.kept
  const count = countJobs(all)
  // A figure whose last row has gone shows everything again.
  const picked = job !== 'all' && count[job] > 0 ? job : 'all'
  const rows = picked === 'all' ? all : all.filter((f) => f.job === picked)
  const anyUnknown = JOBS.some(({ key }) => unknown[key])

  const short = (text: string) => (home ? text.replaceAll(`${home}/`, '~/') : text)
  const asked = all.flatMap((f) => [f, ...(f.members ?? [])]).find((f) => f.id === removing)
  const going = asked?.hook ?? null
  const goingAll = asked?.members ? removableDead(asked.members.map((m) => m.hook!)) : []
  const asking = going !== null || goingAll.length > 0
  // The hook can leave the list under an open dialog; the dialog must not come back later.
  useEffect(() => {
    if (removing && !asking) setRemoving(null)
  }, [removing, asking])

  // A write turns off the button that had the focus, and its row leaves: the focus goes on to the row that takes its place.
  const place = useRef<{ at: number; left: string | undefined } | null>(null)
  useEffect(() => {
    if (inbox.busy || place.current === null) return
    const { at, left } = place.current
    const buttons = [...(content.current?.querySelectorAll<HTMLElement>('[data-open]') ?? [])]
    const next = buttons.find((b) => left !== undefined && b.closest<HTMLElement>('[data-finding]')?.dataset.finding === left) ?? buttons[Math.min(at, buttons.length - 1)]
    if (document.activeElement === document.body) next?.focus()
    place.current = null
  }, [inbox.busy])
  const hold = () => {
    const row = document.activeElement?.closest('[data-finding]')
    const own = row?.querySelector('[data-open]')
    // With one of its two hooks gone, an opened script is the plain row of the other, which can stand elsewhere.
    const hooks = [...(row?.parentElement?.closest('[data-finding]')?.querySelectorAll<HTMLElement>('[data-finding]') ?? [])]
    const left = hooks.length === 2 ? hooks.find((h) => h !== row)?.dataset.finding : undefined
    const at = own ? [...(content.current?.querySelectorAll('[data-open]') ?? [])].indexOf(own) : -1
    place.current = at < 0 ? null : { at, left }
  }

  const keep = async (f: Finding) => {
    const ids = keptAs(f, inbox.keptIds)
    hold()
    if (ids.length === 0) return void (await loadout.write('findings.keep', { id: storedId(f) }, saidName(f)))
    for (const id of ids) if (!(await loadout.write('findings.unkeep', { id }, saidName(f)))) return
  }
  const remove = (hook: NonNullable<Finding['hook']>, agents: string[]) => {
    setRemoving(null)
    void loadout.write('loadout.removeMany', { ids: idsOf(hook, agents) }, hookNames([hook]))
  }
  const removeAll = (hooks: HookRow[], name: string) => {
    setRemoving(null)
    // `dead`: the core refuses when a script is back since the list was read.
    void loadout.write('loadout.removeMany', { ids: hooks.flatMap((r) => idsOf(r, r.members.map((m) => m.cli))), dead: true }, hooks.length === 1 ? name : `${name}, ${hooks.length} hooks`)
  }

  // A 0 is said only where everything behind it was read; of what was kept, where the Keep list was.
  const figure = (n: number, partly: boolean) => (n === 0 && (view === 'open' ? partly : !inbox.canKeep) ? null : n)
  const metrics: Metric[] = [
    { key: 'all', label: 'All', value: figure(all.length, anyUnknown) },
    ...JOBS.map(({ key, title }) => {
      const Icon = JOB_ICON[key]
      return { key, label: title, value: figure(count[key], unknown[key]), hint: jobHint(all, key), icon: <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden /> }
    }),
  ]
  const nothing =
    view === 'kept' && !inbox.canKeep ? 'What you kept is not known.'
    : view === 'kept' && inbox.keptIds.length > 0 ? (reading.length > 0 || anyUnknown ? 'Nothing you kept was found so far.' : 'Nothing you kept is on the list now.')
    : view === 'kept' ? 'Nothing is kept. Keep takes a finding off the open list without changing anything else.'
    : reading.length > 0 ? 'Nothing found so far.'
    : anyUnknown ? 'Nothing found in what Winch could read.'
    : 'Nothing needs you.'

  return (
    <>
      <PageHeader page="inbox" />
      <div ref={content} className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-8">
        <div className="mx-auto flex w-full max-w-260 flex-col gap-5">
          {!loadout.rows ? (
            loadout.loadError ? <Note title="Inbox could not be read" text={loadout.loadError} action={{ label: 'Try Again', run: () => void loadout.reload() }} /> : <Note title="Reading your agents…" />
          ) : (
            <>
              <div className="flex items-start justify-between gap-6">
                <div className="flex flex-col gap-1">
                  <h1 className="text-xl font-medium">Inbox</h1>
                  <p className="text-muted-foreground tabular-nums">{reading.length > 0 ? `Still reading ${list.format(reading)}…` : `From your agents' files and logs · ${readText(inbox.readAt, now)}`}</p>
                </div>
                <Segmented
                  label="Show"
                  className="w-44 shrink-0 tabular-nums"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: 'open', label: 'Open' },
                    { value: 'kept', label: inbox.kept.length > 0 ? `Kept ${inbox.kept.length}` : 'Kept' },
                  ]}
                />
              </div>
              <Notices loadout={loadout} problems={inbox.problems} home={home} />
              {inbox.errors.length > 0 && (
                <div className="flex items-center gap-3">
                  <div className="flex flex-col gap-1 text-destructive-text">
                    {inbox.errors.map((text) => (
                      <p key={text}>{sentence(text, home)}</p>
                    ))}
                  </div>
                  <Button variant="outline" onClick={inbox.reload}>
                    Try Again
                  </Button>
                </div>
              )}
              <MetricTabs metrics={metrics} selected={picked} onSelect={(key) => setJob(key as Job | 'all')} />
              {rows.length > 0 ? (
                <InboxList
                  key={view} // an opened row closes with its list
                  findings={rows}
                  kept={view === 'kept'}
                  agentName={(id) => loadout.registry.find((a) => a.id === id)?.name ?? id}
                  busy={inbox.busy}
                  canKeep={inbox.canKeep}
                  short={short}
                  onOpen={(f) => onOpen(f.target)}
                  onKeep={(f) => void keep(f)}
                  onRemove={(f) => {
                    hold()
                    setRemoving(f.id)
                  }}
                />
              ) : (
                <p className="text-muted-foreground">{nothing}</p>
              )}
            </>
          )}
        </div>
      </div>
      {going && <RemoveHookDialog row={going} asked={[]} busy={inbox.busy} short={short} onClose={() => setRemoving(null)} onRemove={(ids) => remove(going, ids)} />}
      {goingAll.length > 0 && <RemoveDeadDialog rows={goingAll} left={asked!.members!.length - goingAll.length} busy={inbox.busy} short={short} onClose={() => setRemoving(null)} onRemove={() => removeAll(goingAll, asked!.name)} />}
    </>
  )
}
