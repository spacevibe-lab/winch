// What the Inbox lists (LB7, RD26): what the other pages know that needs a decision, by job. Pure, so the unit tests need no
// window. Every count is made by the page's own functions, so the Inbox and the page a finding opens agree;
// only what a plugin or a project owns is left out here, where there is nothing to decide about it (RD26).
import type { CleanScan, InventoryItem, LoadoutRows, RegistryAgent } from '@shared/wire'
import { shortSpan, type SessionRow } from '../activity/activity-rows'
import { buildItemRows, countFilters, holds, lastUsed, type Filter, type ItemRow, type Source } from '../equipment/item-rows'
import { buildHookRows, eventText, hookSource, weekErrors, weekRuns, type HookRow } from '../hooks/hook-rows'
import { ALL_MODELS, resetsIn, shareText, type AgentLimits } from '../limits/limit-rows'
import type { RuleFile, RuleRow, Selection } from '../rules/rule-rows'
import { byteText, cacheRows, countStorage, logRows } from '../storage/storage-rows'

export type Job = 'control' | 'balance' | 'watch' | 'clean'
export const JOBS: { key: Job; title: string }[] = [
  { key: 'control', title: 'Control' },
  { key: 'balance', title: 'Balance' },
  { key: 'watch', title: 'Watch' },
  { key: 'clean', title: 'Clean up' },
]

// The page a finding opens, and what is picked there.
export type Target =
  | { page: 'hooks' | 'activity'; selected: string }
  | { page: 'rules'; selected: Selection }
  | { page: 'skills' | 'subagents'; filter: Filter }
  | { page: 'limits'; filter: string }
  | { page: 'storage' }

export type FindingKind = 'hook' | 'rule' | 'skill' | 'agent' | 'session' | 'limit' | 'storage'
// What Keep stores is `as`, then `@` and `mark` where the finding can become another one; the core never reads it.
export interface KeepId {
  as: string
  mark: string | null
  covers: (kept: string) => boolean // whether a mark kept earlier is still for this finding
}
export interface Finding {
  id: string // of the row
  keep: KeepId
  job: Job
  kind: FindingKind
  name: string
  mono: boolean
  tag: string | null
  why: string
  agents: { id: string; missing: boolean }[]
  state: { icon: 'missing' | 'errors' | 'open' | 'count' | 'waiting' | 'limit' | 'never' | 'size'; text: string; hint: string; tone: 'warn' | 'bad' | null }
  where: { source: Source; text: string } | null
  target: Target
  hook: HookRow | null // set where Remove is offered
  script?: KeepId // of a hook with a missing script: the script, which can be kept for every hook that calls it
  members?: Finding[] // the hooks of a row that stands for one missing script
}

// An id must not hold a command or a path: it is stored, and the core takes at most 1024 bytes (cyrb53, public domain).
export function hash(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

const plain = (id: string): KeepId => ({ as: id, mark: null, covers: () => true })
// A moment in seconds. The same one can move a little between two reads.
const moment = (as: string, at: number, within: number): KeepId => ({ as, mark: String(Math.round(at)), covers: (kept) => Math.abs(Number(kept) - at) <= within })
const WAIT_WITHIN = 10 // the core reports how long ago the log was written, and the answer takes a while to arrive
const RESET_WITHIN = 10 * 60

// A list of names: a few characters for each, so that it stays kept while it only gets shorter. Too long for the core's 1024
// bytes, it is one hash and any change ends it.
const PART = 4
const MOST_PARTS = 200
// `own` is the part of the list one finding stands for, where several findings share the list.
function names(as: string, keys: string[], own = keys): KeepId {
  if (keys.length > MOST_PARTS) {
    const whole = `all:${hash([...keys].sort().join('\n'))}`
    return { as, mark: whole, covers: (kept) => kept === whole }
  }
  const part = (key: string) => hash(key).slice(-PART).padStart(PART, '0')
  return { as, mark: keys.map(part).sort().join(''), covers: (kept) => {
    const had = new Set(kept.match(/.{4}/g))
    return !kept.startsWith('all:') && own.every((key) => had.has(part(key)))
  } }
}
// Smaller than this, old logs and caches are not worth a decision.
export const STORAGE_FROM = 100_000_000

const baseName = (path: string) => path.split('/').at(-1) ?? path
const some = (names: string[]) => (names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '))
const things = (n: number, noun: string) => `${n} ${n === 1 ? noun : `${noun}s`}`

function hookFindings(rows: HookRow[]): Finding[] {
  const base = (row: HookRow) => {
    const source = hookSource(row)
    return {
      job: 'control' as const,
      kind: 'hook' as const,
      name: row.name,
      mono: true,
      tag: row.matcher,
      agents: row.slots.filter(holds).map((s) => ({ id: s.agent.id, missing: false })),
      where: { source, text: source === 'plugin' ? row.owner : row.project ? baseName(row.project) : 'Global' },
      target: { page: 'hooks' as const, selected: row.key },
    }
  }
  const dead = rows.filter((r) => r.missingScripts.length > 0)
  // By file name, not by path: a project copied to many folders has the script once in each.
  const scriptOf = (row: HookRow) => JSON.stringify([...new Set(row.missingScripts.map(baseName))].sort())
  const pathsOf = new Map([...Map.groupBy(dead, scriptOf)].map(([script, own]) => [script, [...new Set(own.flatMap((r) => r.missingScripts))]]))
  const missing = dead.map((row): Finding => {
    const one = row.missingScripts.length === 1
    const script = scriptOf(row)
    const holders = row.slots.filter(holds)
    const idle = holders.length > 0 && holders.every((s) => s.off)
    return {
      ...base(row),
      id: `hook-script:${hash(row.key)}`,
      keep: plain(`hook-script:${hash(row.key)}`),
      why: idle ? `Does not run now, and its ${one ? 'script is' : 'scripts are'} missing` : `Called ${eventText(row.event) || `on ${row.event}`}, but its ${one ? 'script is' : 'scripts are'} missing`,
      state: { icon: 'missing', text: 'Missing', hint: one ? 'Its script is missing' : 'Its scripts are missing', tone: 'warn' },
      hook: row,
      script: names(`hook-files:${hash(script)}`, pathsOf.get(script)!, row.missingScripts),
    }
  })
  const failing = rows.filter((r) => r.missingScripts.length === 0 && weekErrors(r) > 0).sort((a, b) => weekErrors(b) - weekErrors(a)).map((row): Finding => ({
    ...base(row),
    id: `hook-errors:${hash(row.key)}`,
    keep: plain(`hook-errors:${hash(row.key)}`),
    why: 'Errors in the last 7 days',
    state: { icon: 'errors', text: `${weekErrors(row)} / ${weekRuns(row)}`, hint: `${things(weekErrors(row), 'error')} in ${things(weekRuns(row), 'run')}, last 7 days`, tone: 'warn' },
    hook: null,
  }))
  return [...missing, ...failing]
}

const ruleFinding = (row: RuleRow): Finding => ({
  id: `rule:${hash(row.key)}`,
  keep: plain(`rule:${hash(row.key)}`),
  job: 'control',
  kind: 'rule',
  name: row.rule,
  mono: true,
  tag: null,
  why: 'Allows the whole tool, with no prompt',
  agents: [{ id: 'claude', missing: false }],
  state: { icon: 'open', text: 'Allow', hint: 'Allow, whole tool, no prompt', tone: 'warn' },
  where: { source: row.file.scope === 'global' ? 'global' : 'project', text: row.file.name },
  target: { page: 'rules', selected: { file: row.file.key, rule: row.rule, verdict: row.verdict } },
  hook: null,
})

function itemFindings(rows: ItemRow[], kind: InventoryItem['kind'], now: Date): Finding[] {
  const [page, noun, many] = kind === 'skill' ? (['skills', 'skill', 'Skills'] as const) : (['subagents', 'subagent', 'Subagents'] as const)
  const idOf = (id: string, own: ItemRow[]) => ({ id, keep: names(id, own.map((r) => r.key)) })
  const base = { kind, mono: false, tag: null, where: { source: 'global' as const, text: 'Global' }, hook: null }
  const missing = countFilters(rows, now).agents.filter((c) => c.copyable > 0).map(({ agent }): Finding => {
    const own = rows.filter((r) => !r.readOnly && r.slots.some((s) => s.agent.id === agent.id && s.state === 'missing'))
    return {
      ...base,
      ...idOf(`missing:${kind}:${agent.id}`, own),
      job: 'balance',
      name: `${many} missing in ${agent.name}`,
      why: some(own.map((r) => r.name)),
      agents: [{ id: agent.id, missing: true }],
      state: { icon: 'count', text: String(own.length), hint: `${things(own.length, noun)} missing in ${agent.name}`, tone: null },
      target: { page, filter: { kind: 'missingIn', agent: agent.id } },
    }
  })
  const never = rows.filter((r) => !r.readOnly && lastUsed(r, now).state === 'neverRan')
  if (never.length === 0) return missing
  const holders = new Set(never.flatMap((r) => r.slots.filter((s) => holds(s) && s.cell.state === 'counted').map((s) => s.agent.id)))
  return [
    ...missing,
    {
      ...base,
      ...idOf(`never:${kind}`, never),
      job: 'clean',
      name: `${many} that never ran`,
      why: some(never.map((r) => r.name)),
      agents: [...holders].map((id) => ({ id, missing: false })),
      state: { icon: 'never', text: String(never.length), hint: `${things(never.length, noun)} never ran`, tone: 'warn' },
      target: { page, filter: { kind: 'neverRan' } },
    },
  ]
}

const sessionFinding = (row: SessionRow, readAt: number, now: Date): Finding => {
  const wrote = row.session.lastWriteAgoMs
  const since = wrote === null ? null : readAt - wrote
  const waited = since === null ? null : shortSpan(Math.max(0, now.getTime() - since))
  const id = `wait:${hash(row.key)}` // the row's own key: one session can be open in two processes
  return {
    id,
    keep: since === null ? plain(id) : moment(id, since / 1000, WAIT_WITHIN),
    job: 'watch',
    kind: 'session',
    name: row.title,
    mono: false,
    tag: null,
    why: 'Waits for you in the terminal',
    agents: [{ id: row.session.cli, missing: false }],
    state: { icon: 'waiting', text: waited ?? 'Waiting', hint: waited ? `Waiting for you for ${waited}` : 'Waiting for you', tone: 'warn' },
    where: row.session.project ? { source: 'project', text: baseName(row.session.project) } : null,
    target: { page: 'activity', selected: row.key },
    hook: null,
  }
}

// A window that is used up faster than time passes, or nearly used up: the ones Limits marks (RD30).
const limitFindings = (agents: AgentLimits[], now: Date): Finding[] =>
  agents.flatMap((agent) =>
    agent.windows.filter((w) => w.tone !== null).map((w): Finding => {
      const left = w.over ? 'Over the limit' : `${w.left}% left`
      return {
        id: `limit:${w.key}`,
        // Not the row's key: that holds its place in the list, which moves when another window ends.
        keep: moment(`limit:${agent.id}:${w.name}:${w.scope}`, w.resetsAt, RESET_WITHIN),
        job: 'watch',
        kind: 'limit',
        name: `${w.name} limit${w.scope === ALL_MODELS ? '' : `, ${w.scope}`}`,
        mono: false,
        tag: null,
        why: `${left}, resets in ${resetsIn({ ...w, counting: false }, now.getTime() / 1000)}`,
        agents: [{ id: agent.id, missing: false }],
        state: { icon: 'limit', text: shareText(w), hint: w.behind ? `${left}, used up faster than time passes` : left, tone: w.tone },
        where: null,
        target: { page: 'limits', filter: agent.id },
        hook: null,
      }
    }),
  )

function storageFinding(scan: CleanScan, roots: Record<string, string>): Finding[] {
  const logs = logRows(scan, roots)
  const caches = cacheRows(scan)
  const { bytes } = countStorage(logs, caches).all
  if (bytes < STORAGE_FROM) return []
  const agents = scan.clis.map((c) => c.cli).filter((cli) => countStorage(logs.filter((r) => r.cli === cli), caches.filter((r) => r.cli === cli)).all.bytes > 0)
  return [
    {
      id: 'storage',
      keep: { as: 'storage', mark: String(bytes), covers: (kept) => bytes < 2 * Number(kept) },
      job: 'clean',
      kind: 'storage',
      name: 'Old logs and caches',
      mono: false,
      tag: null,
      why: 'Session logs older than 30 days, and caches',
      agents: agents.map((id) => ({ id, missing: false })),
      state: { icon: 'size', text: byteText(bytes), hint: `${byteText(bytes)} can be moved to the Trash`, tone: null },
      where: null,
      target: { page: 'storage' },
      hook: null,
    },
  ]
}

export interface InboxInput {
  rows: LoadoutRows | null
  registry: RegistryAgent[]
  scanFailed: boolean
  files: RuleFile[]
  limits: AgentLimits[]
  sessions: SessionRow[]
  sessionsAt: number // when `sessions` was read, in ms
  scan: CleanScan | null
}

// In the order of the page: by job, and in a job what is broken first.
export function buildFindings({ rows, registry, scanFailed, files, limits, sessions, sessionsAt, scan }: InboxInput, now: Date): Finding[] {
  const items = rows ? (['skill', 'agent'] as const).flatMap((kind) => itemFindings(buildItemRows(rows, registry, kind, scanFailed), kind, now)) : []
  const all = [
    ...(rows ? hookFindings(buildHookRows(rows, registry, scanFailed)) : []),
    ...files.flatMap((f) => f.rows).filter((r) => r.open).map(ruleFinding),
    ...items,
    ...sessions.filter((s) => s.state === 'waiting').map((s) => sessionFinding(s, sessionsAt, now)),
    ...limitFindings(limits, now),
    ...(rows && scan ? storageFinding(scan, rows.roots) : []),
  ]
  return JOBS.flatMap(({ key }) => all.filter((f) => f.job === key))
}

// One row for the hooks that call a missing script of the same name, where the first of them stood. Made after Keep has
// split the findings, so that a hook kept alone leaves the row and its number.
export function groupHooks(findings: Finding[], shares: (f: Finding) => boolean = () => true): Finding[] {
  const byScript = Map.groupBy(findings.filter((f) => f.script && shares(f)), (f) => f.script!.as)
  return findings.flatMap((f) => {
    const own = (f.script && shares(f) && byScript.get(f.script.as)) || []
    if (own.length < 2) return [f]
    return own[0] === f ? [scriptRow(own)] : []
  })
}

function scriptRow(own: Finding[]): Finding {
  const [first] = own
  const files = new Set(own.flatMap((f) => f.hook!.missingScripts.filter((path) => baseName(path) === first.name))).size
  return {
    ...first,
    id: first.script!.as,
    keep: first.script!,
    tag: null,
    why: files > 1 ? `Called by ${own.length} hooks, but its ${files} files are missing` : `Called by ${own.length} hooks, but it is missing`,
    agents: [...new Map(own.flatMap((f) => f.agents).map((a) => [a.id, a])).values()],
    state: { icon: 'missing', text: String(own.length), hint: `${own.length} hooks call a missing script`, tone: 'warn' },
    where: placesText(own),
    hook: null,
    script: undefined,
    // Under the script's name a hook is told apart by when it runs and by its command.
    members: own.map((f) => ({ ...f, name: f.hook!.event, why: f.hook!.command })),
  }
}

function placesText(own: Finding[]): Finding['where'] {
  const places = [...new Map(own.map((f) => [JSON.stringify([f.where!.source, f.hook!.project ?? f.where!.text]), f.where!])).values()]
  if (places.length === 1) return places[0]
  const [{ source }] = places
  const same = source !== 'global' && places.every((p) => p.source === source)
  return { source, text: things(places.length, same ? source : 'place') }
}

// What a write says it was about: a hook under its script is named by its event there.
export const saidName = (f: Finding) => (f.script && f.hook ? f.hook.name : f.name)

export const storedId = ({ keep }: Finding) => (keep.mark === null ? keep.as : `${keep.as}@${keep.mark}`)

// The ids a finding is kept under: more than one when it was kept again after it had grown.
export function keptAs({ keep, script, members }: Finding, kept: string[]): string[] {
  // A row is kept by its script alone: a hook that was also kept by itself stays kept, as before the row was.
  if (members) return [...new Set(members.flatMap((m) => (m.script ? marksOf(m.script, kept) : [])))]
  return [...marksOf(keep, kept), ...(script ? marksOf(script, kept) : [])]
}
// Kept together with every hook that calls its script. In Kept only these share a row, so that the row comes back in one step.
export const keptByScript = ({ script }: Finding, kept: string[]) => script !== undefined && marksOf(script, kept).length > 0

function marksOf(keep: KeepId, kept: string[]): string[] {
  if (keep.mark === null) return kept.filter((k) => k === keep.as)
  return kept.filter((k) => k.startsWith(`${keep.as}@`) && keep.covers(k.slice(keep.as.length + 1)))
}

export const countJobs = (findings: Finding[]): Record<Job, number> =>
  Object.fromEntries(JOBS.map(({ key }) => [key, findings.filter((f) => f.job === key).length])) as Record<Job, number>

// The few words beside the figure of a job, or undefined.
export function jobHint(findings: Finding[], job: Job): string | undefined {
  const own = findings.filter((f) => f.job === job)
  const of = (icon: Finding['state']['icon']) => own.filter((f) => f.state.icon === icon)
  if (job === 'control') return of('missing').length > 0 ? `${things(of('missing').length, 'script')} missing` : undefined
  if (job === 'balance') return own.length > 0 ? `${own.reduce((sum, f) => sum + Number(f.state.text), 0)} missing` : undefined
  if (job === 'watch') return of('waiting').length > 0 ? `${of('waiting').length} waiting` : undefined
  return of('size')[0]?.state.text
}
