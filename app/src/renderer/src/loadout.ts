// The renderer's one copy of what the agents are equipped with: `loadout.rows` plus the log scan it needs. Every
// equipment page reads it, and every write goes through `write`, which offers Undo and reads the rows again.
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { CoreFailure, CoreMethod } from '@shared/methods'
import type { JournalEntryRef, LoadoutRows, RegistryAgent, UsageResult } from '@shared/wire'

const RESCAN_AFTER_MS = 5 * 60_000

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
  busy: boolean // a write is running
  reload(): Promise<void>
  write(method: CoreMethod, params: Record<string, unknown>): Promise<boolean>
}

const EMPTY: LoadoutState = { registry: [], rows: null, usage: null, scannedAt: null, scanning: false, loadError: null, scanError: null }
const messageOf = (error: unknown) => (error as Partial<CoreFailure>)?.message ?? 'Winch could not reach its engine.'

export function useLoadout(): Loadout {
  const [state, setState] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const writing = useRef(false)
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
      patch({ scanning: true })
      try {
        const usage = await window.winch.call<UsageResult>('usage.scan')
        scannedAt.current = Date.now()
        patch({ usage, scannedAt: scannedAt.current, scanError: null })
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

  // Rows first, so the list shows while the logs are read; a restarted core has no usage and needs a new scan.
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

  const write = useCallback(
    async (method: CoreMethod, params: Record<string, unknown>) => {
      if (writing.current) return false
      writing.current = true
      setBusy(true)
      const undo = async (id: string) => {
        try {
          const { label } = await window.winch.call<{ label: string }>('journal.undo', { id })
          toast(`Undone: ${label}`)
        } catch (error) {
          toast.error(messageOf(error))
        }
        await read()
      }
      try {
        const { entry } = await window.winch.call<{ entry: JournalEntryRef }>(method, params)
        toast(entry.label, { duration: 10_000, action: { label: 'Undo', onClick: () => void undo(entry.id) } })
        return true
      } catch (error) {
        toast.error(messageOf(error))
        return false
      } finally {
        await read()
        writing.current = false
        setBusy(false)
      }
    },
    [read],
  )

  return { ...state, busy, reload, write }
}
