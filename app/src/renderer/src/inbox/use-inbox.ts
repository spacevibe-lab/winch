// What the Inbox is made of, read for the whole window because the sidebar shows its number: every settings file, the usage
// limits, the open sessions, the Keep list and, only while the page is open, the size of old logs and caches.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { ActivityReport, CleanScan, LimitsEntry, LimitsResult, RulesSnapshot } from '@shared/wire'
import { missingSessions, sessionRows } from '../activity/activity-rows'
import { coreText } from '../core-text'
import { problemsOf } from '../equipment/page-parts'
import type { Loadout } from '../loadout'
import { activityWithout, idsOf, limitsWithout, storageWithout } from '../switched-off'
import { buildLimits } from '../limits/limit-rows'
import { buildFiles } from '../rules/rule-rows'
import { useRules } from '../rules/use-rules'
import { buildFindings, groupHooks, keptAs, keptByScript, type Finding, type Job } from './inbox-rows'

const EVERY_MS = 60_000
const SCAN_OLD_MS = 5 * 60_000

interface Source<T> {
  data: T | null
  at: number // when it was asked for: a slow answer must not move the moment a wait began
  error: string | null
}
const NO_FILES: RulesSnapshot[] = []
const NOTHING = { data: null, at: 0, error: null }

export interface Inbox {
  open: Finding[]
  kept: Finding[]
  keptIds: string[]
  canKeep: boolean
  busy: boolean // a write runs, or its result is not on the page yet
  readAt: number | null
  reading: string[] // what has not been read yet
  errors: string[] // what could not be read, a sentence each
  problems: string[] // the files the core could not use
  unknown: Record<Job, boolean> // there can be findings Winch does not know of
  reload(): void
}

function useSource<T>(read: () => Promise<T>): [Source<T>, () => Promise<void>, () => void] {
  const [source, setSource] = useState<Source<T>>(NOTHING)
  const latest = useRef(0)
  const ask = useRef(read)
  const run = useCallback(async () => {
    const turn = ++latest.current
    const at = Date.now()
    try {
      const data = await ask.current()
      if (turn === latest.current) setSource({ data, at, error: null })
    } catch (failure) {
      const error = coreText((failure as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.')
      if (turn === latest.current) setSource((s) => ({ ...s, error }))
    }
  }, [])
  // An answer still on its way is for the state before, so it is dropped too.
  const forget = useCallback(() => {
    latest.current++
    setSource(NOTHING)
  }, [])
  return [source, run, forget]
}

export function useInbox(loadout: Loadout, active: boolean, now: Date): Inbox {
  const { rows, registry, off, busy, scanning, scanError, loadError, moves } = loadout
  const readRules = useRules(loadout)
  const [kept, readKept] = useSource(async () => (await window.winch.call<{ kept: string[] }>('findings.kept')).kept)
  const [allLimits, readLimits] = useSource<LimitsEntry[]>(async () => (await window.winch.call<LimitsResult>('limits.read')).limits)
  const [allActivity, readActivity] = useSource(() => window.winch.call<ActivityReport>('activity.read'))
  const [allStorage, readStorage, forgetStorage] = useSource(() => window.winch.call<CleanScan>('clean.scan'))
  const [behind, setBehind] = useState(false)
  const scannedAt = useRef(0)

  // `rows` is new after every read of the equipment: when the window gets the focus, and after each write and Undo.
  useEffect(() => {
    if (busy) return setBehind(true)
    let current = true
    void Promise.all([readKept(), readLimits(), readActivity()]).then(() => current && setBehind(false))
    return () => void (current = false)
  }, [rows, busy, readKept, readLimits, readActivity])

  // The scan walks every log, so it is asked for only with the page open, and again when the last one is old.
  const scanStorage = useCallback(() => {
    if (Date.now() - scannedAt.current < SCAN_OLD_MS) return
    scannedAt.current = Date.now()
    void readStorage()
  }, [readStorage])
  useEffect(() => {
    if (moves === 0) return
    scannedAt.current = 0
    forgetStorage()
  }, [moves, forgetStorage])
  // `rows` again: the window came back. Never on the timer below (clean.md).
  useEffect(() => {
    if (active && !busy) scanStorage()
  }, [active, busy, rows, scanStorage])

  const wasActive = useRef(active)

  useEffect(() => {
    if (!active) return void (wasActive.current = false)
    const read = () => void Promise.all([readLimits(), readActivity()])
    if (!wasActive.current) read()
    wasActive.current = true
    const timer = setInterval(read, EVERY_MS)
    return () => clearInterval(timer)
  }, [active, readLimits, readActivity])

  const roots = rows?.roots
  const claude = roots?.claude
  const limits = useMemo(() => ({ ...allLimits, data: allLimits.data && limitsWithout(allLimits.data, idsOf(off)) }), [allLimits, off])
  const activity = useMemo(() => ({ ...allActivity, data: allActivity.data && activityWithout(allActivity.data, idsOf(off)) }), [allActivity, off])
  const storage = useMemo(() => ({ ...allStorage, data: allStorage.data && storageWithout(allStorage.data, idsOf(off), roots ?? {}) }), [allStorage, off, roots])
  // The files with rules are Claude Code's.
  const claudeOff = off.some((a) => a.id === 'claude')
  const rules = claudeOff ? { ...readRules, snapshots: NO_FILES, error: null } : readRules
  const files = useMemo(() => (claude && rules.snapshots?.length ? buildFiles(rules.snapshots, `${claude}/settings.json`) : []), [claude, rules.snapshots])
  const scanFailed = scanError !== null && !scanning
  const findings = useMemo(
    () =>
      buildFindings(
        {
          rows,
          registry,
          scanFailed,
          files,
          limits: buildLimits(limits.data ?? [], registry, now.getTime() / 1000),
          sessions: activity.data ? sessionRows(activity.data) : [],
          sessionsAt: activity.at,
          scan: storage.data,
        },
        now,
      ),
    [rows, registry, scanFailed, files, limits.data, activity, storage.data, now],
  )

  const keptIds = kept.data ?? []
  const isKept = (f: Finding) => keptAs(f, keptIds).length > 0
  const logs = !scanFailed && (scanning || rows?.usage === 'scanning')
  const waits = (source: { error: string | null; data: unknown }) => source.data === null && source.error === null
  const reading = [
    logs && 'session logs',
    !rules.snapshots && !rules.error && 'rules',
    waits(limits) && 'limits',
    waits(activity) && 'open sessions',
    waits(storage) && 'old logs and caches',
  ].filter((what) => what !== false)
  const errors = [
    rules.error && `Rules could not be read. ${rules.error}`,
    limits.error && `Limits could not be read. ${limits.error}`,
    activity.error && `Open sessions could not be read. ${activity.error}`,
    storage.error && `Old logs and caches could not be measured. ${storage.error}`,
    kept.error && `What you kept could not be read${kept.data ? ' again, so this list can be out of date' : ', so every finding shows as open'}. ${kept.error}`,
  ].filter((text): text is string => Boolean(text))
  const unseen = activity.data && missingSessions(activity.data)
  const problems = [...new Set([...problemsOf(loadout), ...files.flatMap((f) => f.problems), ...(unseen ? [unseen] : []), ...(storage.data?.problems ?? [])])]
  const unread = (kind: 'skill' | 'agent' | 'hook') => Object.values(rows?.unreadable ?? {}).some((kinds) => kinds.includes(kind))
  const noLogs = logs || scanFailed || (loadout.usage?.unreadable ?? []).length > 0
  const items = loadError !== null || unread('skill') || unread('agent')
  // Claude Code at a permission prompt looks like a long tool run, so a session the core cannot place may be waiting.
  // A Codex process with no thread yet, whose id is then its pid, is not.
  const maybeWaits = activity.data?.sessions.some((s) => s.state === 'unmeasurable' && !(s.reasonCode === 'codex-no-rollout' && s.id.startsWith('pid:')))
  const lockUnknown = storage.data?.clis.some(({ locks }) => [locks.logs, locks.caches].some((lock) => lock?.reason === 'processUnknown'))

  return {
    open: groupHooks(findings.filter((f) => !isKept(f))),
    kept: groupHooks(findings.filter(isKept), (f) => keptByScript(f, keptIds)),
    keptIds,
    canKeep: kept.data !== null && kept.error === null,
    busy: busy || behind || rules.busy,
    readAt: activity.at || null,
    reading,
    errors,
    problems,
    unknown: {
      control: noLogs || loadError !== null || rules.error !== null || !rules.snapshots || files.some((f) => !f.known) || unread('hook'),
      balance: !rows || items,
      watch: !limits.data || limits.error !== null || limits.data.some((l) => l.state === 'unreadable') || !activity.data || activity.error !== null || Boolean(unseen) || Boolean(maybeWaits),
      clean: noLogs || items || !storage.data || storage.error !== null || (storage.data.problems ?? []).length > 0 || (storage.data.interrupted ?? []).length > 0 || Boolean(lockUnknown),
    },
    reload: () => {
      void loadout.reload()
      if (!busy) void rules.reload() // else it reads when the write ends
      void readKept()
      void readLimits()
      void readActivity()
      scannedAt.current = 0
      if (!busy) scanStorage() // else when the write ends
    },
  }
}
