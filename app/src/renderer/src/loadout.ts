// The renderer's one copy of what the agents are equipped with: `loadout.rows` plus the log scan it needs. Every
// equipment page reads it, and every write goes through `write`, which offers Undo and reads the rows again.
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { CoreFailure, CoreMethod } from '@shared/methods'
import type { JournalEntryRef, LoadoutRows, RegistryAgent, UsageResult } from '@shared/wire'

const RESCAN_AFTER_MS = 5 * 60_000
const UNDO_MS = 10_000
const SCAN_RUNNING = 409

export interface LoadoutState {
  registry: RegistryAgent[]
  rows: LoadoutRows | null
  usage: UsageResult | null
  scannedAt: number | null
  scanning: boolean
  loadError: string | null
  scanError: string | null
}

export interface Loadout extends LoadoutState {
  busy: boolean // a write or an Undo is running
  reload(): Promise<void>
  rescan(): Promise<void>
  write(method: CoreMethod, params: Record<string, unknown>): Promise<boolean>
}

const EMPTY: LoadoutState = { registry: [], rows: null, usage: null, scannedAt: null, scanning: false, loadError: null, scanError: null }
const messageOf = (error: unknown) => (error as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.'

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

export function useLoadout(): Loadout {
  const [state, setState] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
  const undone = useRef(new Set<string>())
  const scan = useRef<Promise<void> | null>(null)
  const scannedAt = useRef(0)
  const latestRead = useRef(0)
  const patch = useCallback((next: Partial<LoadoutState>) => setState((s) => ({ ...s, ...next })), [])

  const read = useCallback(async () => {
    const turn = ++latestRead.current
    try {
      const [{ clis }, rows] = await Promise.all([
        window.winch.call<{ clis: RegistryAgent[] }>('clis.registry'),
        window.winch.call<LoadoutRows>('loadout.rows'),
      ])
      // An older answer that arrives late must not replace a newer one.
      if (turn === latestRead.current) patch({ registry: clis, rows, loadError: null })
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
        scannedAt.current = Date.now()
        patch({ usage, scannedAt: scannedAt.current })
        await read()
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

  // One write or Undo at a time. The caller has checked `writing`.
  const exclusive = useCallback(
    async (run: () => Promise<void>): Promise<boolean> => {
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
    },
    [read, rescan],
  )

  const offerUndo = useCallback(
    (entry: JournalEntryRef, text: string) => {
      toast(text, {
        duration: UNDO_MS,
        action: {
          label: 'Undo',
          onClick: (event) => {
            // A second click on a toast that is closing, or a click while a write runs: the toast stays, nothing starts.
            if (writing.current || undone.current.has(entry.id)) return event.preventDefault()
            undone.current.add(entry.id)
            void exclusive(async () => {
              const { label } = await window.winch.call<{ label: string }>('journal.undo', { id: entry.id })
              toast(`Undone: ${label}`)
            }).then((ok) => {
              if (ok) return
              // The entry can still be undone once the cause is gone, so the offer comes back beside the error.
              undone.current.delete(entry.id)
              offerUndo(entry, `Not undone: ${entry.label}`)
            })
          },
        },
      })
    },
    [exclusive],
  )

  const write = useCallback(
    async (method: CoreMethod, params: Record<string, unknown>) => {
      if (writing.current) return false
      return exclusive(async () => {
        const { entry } = await window.winch.call<{ entry: JournalEntryRef }>(method, params)
        offerUndo(entry, entry.label)
      })
    },
    [exclusive, offerUndo],
  )

  return { ...state, busy, reload, rescan, write }
}
