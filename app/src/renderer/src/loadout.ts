// The renderer's one copy of what the agents are equipped with: `loadout.rows` plus the log scan it needs. Every
// equipment page reads it, and every write goes through `write`, which offers Undo and reads the rows again.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { CoreFailure, CoreMethod } from '@shared/methods'
import type { FoundAgent, JournalEntryRef, LoadoutRows, Registry, RegistryAgent, UsageResult } from '@shared/wire'
import { coreText } from './core-text'
import { idsOf, rowsWithout, usageWithout, type Rows } from './switched-off'

const RESCAN_AFTER_MS = 5 * 60_000
export const UNDO_MS = 10_000
// For the dialogs that ask before a removal: the toast offers Undo first, then Changes on Settings, as long as the journal
// keeps the entry (200 changes or 30 days).
export const UNDO_TEXT = `You can undo this for ${UNDO_MS / 1000} seconds, and in Settings for up to 30 days`
const SCAN_RUNNING = 409

export interface LoadoutState {
  // `registry`, `rows` and `usage` are without the agents that are turned off, so no page but Agents has to ask.
  registry: RegistryAgent[]
  off: RegistryAgent[]
  offProblem: string | null
  found: FoundAgent[]
  foundProblems: string[]
  rows: Rows | null
  usage: UsageResult | null
  scannedAt: number | null
  scanning: boolean
  loadError: string | null
  scanError: string | null
  moves: number // goes up when logs and caches may have moved to the Trash or back
}

type ReadResult = (result: unknown) => { about?: string; partial?: string | null; done?: string }

export interface Loadout extends LoadoutState {
  busy: boolean // a write or an Undo is running
  reload(): Promise<void>
  rescan(): Promise<void>
  // `about` names what is written, for the toast, where the core's sentence does not.
  // `read` says from the core's answer what the toast adds: `about`, and `partial` when only a part was written. `done` is
  // the whole toast of a write the journal does not hold, so it has no Undo.
  write(method: CoreMethod, params: Record<string, unknown>, about?: string, read?: ReadResult): Promise<boolean>
  undo(entry: JournalEntryRef): Promise<void>
}

const EMPTY: LoadoutState = { registry: [], off: [], offProblem: null, found: [], foundProblems: [], rows: null, usage: null, scannedAt: null, scanning: false, loadError: null, scanError: null, moves: 0 }
const messageOf = (error: unknown) => coreText((error as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.')

// The core runs one scan at a time and may still hold one a closed or reloaded window asked for: wait for it.
async function scanLogs(): Promise<UsageResult> {
  for (;;) {
    try {
      return await window.winch.call<UsageResult>('usage.scan')
    } catch (error) {
      if ((error as Partial<CoreFailure>)?.status !== SCAN_RUNNING) throw error
      await new Promise((done) => setTimeout(done, 1000))
    }
  }
}

// A core that dies after an Undo and before its answer leaves only the journal to tell that it happened.
async function isUndone(id: string): Promise<boolean> {
  try {
    const { entries } = await window.winch.call<{ entries: JournalEntryRef[] }>('journal.history')
    return entries.some((e) => e.id === id && e.undone)
  } catch {
    return false
  }
}

export function useLoadout(): Loadout {
  const [state, setState] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const last = useRef<Promise<unknown>>(Promise.resolve())
  const undone = useRef(new Set<string>())
  const offers = useRef(new Map<string, string | number>()) // the Undo toast of each entry
  const scan = useRef<Promise<void> | null>(null)
  const scannedAt = useRef(0)
  const latestRead = useRef(0)
  const moved = useCallback(() => setState((s) => ({ ...s, moves: s.moves + 1 })), [])
  const patch = useCallback((next: Partial<LoadoutState>) => setState((s) => ({ ...s, ...next })), [])

  const read = useCallback(async () => {
    const turn = ++latestRead.current
    try {
      const [{ clis, found, foundProblems, off: ids, offProblem = null }, rows] = await Promise.all([
        window.winch.call<Registry>('clis.registry'),
        window.winch.call<LoadoutRows>('loadout.rows'),
      ])
      // An older answer that arrives late must not replace a newer one.
      if (turn === latestRead.current) {
        const off = clis.filter((a) => ids.includes(a.id))
        patch({ registry: clis.filter((a) => !ids.includes(a.id)), off, offProblem, found, foundProblems, rows: rowsWithout(rows, off), loadError: null })
      }
      return rows
    } catch (error) {
      if (turn === latestRead.current) patch({ loadError: messageOf(error) })
      return null
    }
  }, [patch])

  const rescan = useCallback((): Promise<void> => {
    scan.current ??= (async () => {
      patch({ scanning: true, scanError: null })
      try {
        const usage = await scanLogs()
        const rows = await read()
        // A core that restarted after the scan has forgotten it; say so instead of showing "Scanning…" for good.
        if (rows?.usage === 'scanning') throw { message: 'The logs have to be scanned again.' }
        scannedAt.current = Date.now()
        patch({ usage, scannedAt: scannedAt.current })
      } catch (error) {
        patch({ scanError: messageOf(error) })
      } finally {
        scan.current = null
        patch({ scanning: false })
      }
    })()
    return scan.current
  }, [patch, read])

  // Rows first, so the list shows while the logs are read. A restarted core has no usage and needs a new scan; the read
  // inside `rescan` never comes back here, so a core that keeps answering `scanning` cannot loop.
  const reload = useCallback(async () => {
    const rows = await read()
    if (rows && (rows.usage === 'scanning' || Date.now() - scannedAt.current > RESCAN_AFTER_MS)) await rescan()
  }, [read, rescan])

  // The agents' files change outside Winch, so coming back to the window reads them again.
  useEffect(() => {
    const onFocus = () => void reload()
    onFocus()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [reload])

  // One write or Undo at a time: `write` refuses while one runs, and an Undo waits for it.
  const exclusive = useCallback(
    (run: () => Promise<void>): Promise<boolean> => {
      const turn = async () => {
        writing.current = true
        setBusy(true)
        try {
          await run()
          return true
        } catch (error) {
          toast.error(messageOf(error))
          return false
        } finally {
          const rows = await read()
          writing.current = false
          setBusy(false)
          if (rows?.usage === 'scanning') void rescan()
        }
      }
      const result = last.current.then(turn)
      last.current = result
      return result
    },
    [read, rescan],
  )

  // The reason when the core refused, else null; it has already said that the change is undone.
  const reverse = useCallback(
    async (entry: JournalEntryRef, about?: string): Promise<string | null> => {
      // A second click on a toast or a row that is closing must not undo twice.
      if (undone.current.has(entry.id)) return null
      undone.current.add(entry.id)
      let refused: string | null = null
      await exclusive(async () => {
        if (/^Moved .* to the Trash/.test(entry.label)) moved()
        try {
          await window.winch.call('journal.undo', { id: entry.id })
        } catch (error) {
          if (!(await isUndone(entry.id))) {
            refused = messageOf(error)
            return
          }
        }
        // An Undo from Settings leaves the toast's with nothing to do. Without an id, dismiss would close every toast.
        const offer = offers.current.get(entry.id)
        if (offer !== undefined) toast.dismiss(offer)
        offers.current.delete(entry.id)
        toast(`Undone: ${entry.label}`, { description: about })
      })
      if (refused !== null) undone.current.delete(entry.id) // it can still be undone once the cause is gone
      return refused
    },
    [exclusive, moved],
  )

  const offerUndo = useCallback(
    (entry: JournalEntryRef, text: string, about?: string, refusal?: string, partial?: string | null) => {
      const say = partial ? toast.warning : toast
      const offer = say(text, {
        description: [about, partial, refusal].filter(Boolean).join(' · ') || undefined,
        duration: UNDO_MS,
        action: {
          label: 'Undo',
          onClick: (event) => {
            if (undone.current.has(entry.id)) return event.preventDefault()
            // The offer comes back with the reason: a second toast would cover it.
            void reverse(entry, about).then((refused) => {
              if (refused !== null) offerUndo(entry, `Not undone: ${entry.label}`, about, refused)
            })
          },
        },
      })
      offers.current.set(entry.id, offer)
    },
    [reverse],
  )

  const undo = useCallback(
    async (entry: JournalEntryRef) => {
      const refused = await reverse(entry)
      if (refused !== null) toast.error(`Not undone: ${entry.label}`, { description: refused })
    },
    [reverse],
  )

  const write = useCallback(
    async (method: CoreMethod, params: Record<string, unknown>, about?: string, readResult?: ReadResult) => {
      if (writing.current) return false
      return exclusive(async () => {
        if (method === 'clean.move' || method === 'clean.putBack') moved() // also when it fails: a part can have moved
        const result = await window.winch.call<{ entry?: JournalEntryRef | null }>(method, params)
        const { entry } = result
        const said = readResult?.(result)
        if (said?.done) {
          const say = said.partial ? toast.warning : toast
          say(said.done, { description: said.partial ?? undefined })
          return
        }
        if (!entry) throw { message: 'Nothing to change: the file already holds that.' }
        const label = coreText(entry.label)
        offerUndo({ ...entry, label }, label, said?.about ?? about, undefined, said?.partial)
      })
    },
    [exclusive, moved, offerUndo],
  )

  // The scan's answer is kept whole: an agent turned on again has its figures at once.
  const { usage: scanned, off, rows } = state
  const roots = rows?.roots
  const usage = useMemo(() => scanned && usageWithout(scanned, idsOf(off), roots ?? {}), [scanned, off, roots])

  return { ...state, usage, busy, reload, rescan, write, undo }
}
