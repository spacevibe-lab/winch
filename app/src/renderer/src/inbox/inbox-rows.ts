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
export interface Finding {
  id: string // what Keep stores; the core never reads it
  stamp: { at: number; within: number } | null // seconds: see `keptAs`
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

const WAIT_WITHIN = 60 // the core reports how long ago the log was written, so the moment moves a little with each read
const RESET_WITHIN = 10 * 60
// Smaller than this, old logs and caches are not worth a decision.
export const STORAGE_FROM = 100_000_000

const baseName = (path: string) => path.split('/').at(-1) ?? path
const some = (names: string[]) => (names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '))
const things = (n: number, noun: string) => `${n} ${n === 1 ? noun : `${noun}s`}`

function hookFindings(rows: HookRow[]): Finding[] {
  const base = (row: HookRow) => {
    const source = hookSource(row)
    return {
      stamp: null,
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
  const missing = rows.filter((r) => r.missingScripts.length > 0).map((row): Finding => {
    const one = row.missingScripts.length === 1
    return {
      ...base(row),
      id: `hook-script:${hash(row.key)}`,
      why: `Called ${eventText(row.event) || `on ${row.event}`}, but its ${one ? 'script is' : 'scripts are'} missing`,
      state: { icon: 'missing', text: 'Missing', hint: one ? 'Its script is missing' : 'Its scripts are missing', tone: 'warn' },
      hook: row,
    }
  })
  const failing = rows.filter((r) => r.missingScripts.length === 0 && weekErrors(r) > 0).sort((a, b) => weekErrors(b) - weekErrors(a)).map((row): Finding => ({
    ...base(row),
    id: `hook-errors:${hash(row.key)}`,
    why: 'Errors in the last 7 days',
    state: { icon: 'errors', text: `${weekErrors(row)} / ${weekRuns(row)}`, hint: `${things(weekErrors(row), 'error')} in ${things(weekRuns(row), 'run')}, last 7 days`, tone: 'warn' },
    hook: null,
  }))
  return [...missing, ...failing]
}

const ruleFinding = (row: RuleRow): Finding => ({
  id: `rule:${hash(row.key)}`,
  stamp: null,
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
  // The names are part of the id: a kept finding comes back when another item joins it.
  const idOf = (what: string, own: ItemRow[]) => `${what}:${hash(own.map((r) => r.key).sort().join('\n'))}`
  const base = { stamp: null, kind, mono: false, tag: null, where: { source: 'global' as const, text: 'Global' }, hook: null }
  const missing = countFilters(rows, now).agents.filter((c) => c.copyable > 0).map(({ agent }): Finding => {
    const own = rows.filter((r) => !r.readOnly && r.slots.some((s) => s.agent.id === agent.id && s.state === 'missing'))
    return {
      ...base,
      id: idOf(`missing:${kind}:${agent.id}`, own),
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
      id: idOf(`never:${kind}`, never),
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
  return {
    id: `wait:${hash(`${row.session.cli}:${row.session.id}`)}`,
    stamp: since === null ? null : { at: Math.round(since / 1000), within: WAIT_WITHIN },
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
        stamp: { at: w.resetsAt, within: RESET_WITHIN },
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
      id: `storage:${Math.floor(Math.log2(bytes / STORAGE_FROM))}`, // comes back each time the size has doubled
      stamp: null,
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

export const storedId = (f: Finding) => (f.stamp ? `${f.id}@${f.stamp.at}` : f.id)

// The id a finding is kept under, or null. A wait or a limit window is kept once: the next one has another moment, and the
// moment of the same one can move a little between two reads.
export function keptAs(f: Finding, kept: string[]): string | null {
  const { id, stamp } = f
  if (!stamp) return kept.includes(id) ? id : null
  return kept.find((k) => k.startsWith(`${id}@`) && Math.abs(Number(k.slice(id.length + 1)) - stamp.at) <= stamp.within) ?? null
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
