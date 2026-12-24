// One `clean.scan` when the page opens, on Scan Again, after every write and when the window comes back after five minutes,
// never on a timer: it walks every log and cache.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { CleanProgress, CleanScan } from '@shared/wire'

export interface StorageState {
  scan: CleanScan | null
  scanning: boolean
  error: string | null
  progress: CleanProgress | null // of the move that runs now, also one that began before the page was opened again
  rescan(): Promise<void>
  clearProgress(): void
}

const OLD_MS = 5 * 60_000

export function useStorage(writing: boolean): StorageState {
  const [scan, setScan] = useState<CleanScan | null>(null)
  const [scanning, setScanning] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [progress, setProgress] = useState<CleanProgress | null>(null)
  const latest = useRef(0)
  const scannedAt = useRef(0)

  const rescan = useCallback(async () => {
    const turn = ++latest.current
    setScanning(true)
    setError(null)
    try {
      const next = await window.winch.call<CleanScan>('clean.scan')
      if (turn !== latest.current) return
      setScan(next)
      scannedAt.current = Date.now()
    } catch (failure) {
      if (turn === latest.current) setError((failure as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.')
    } finally {
      if (turn === latest.current) setScanning(false)
    }
  }, [])

  useEffect(() => window.winch.on('clean/progress', (next) => setProgress(next as CleanProgress)), [])

  // When the page opens, and again when a move or an Undo has ended.
  const wrote = useRef(true)
  useEffect(() => {
    if (!writing) setProgress(null)
    if (wrote.current || !writing) void rescan()
    wrote.current = false
  }, [writing, rescan])

  // Logs pass an age line while the window is away, so an old scan is asked again when it comes back.
  useEffect(() => {
    const onFocus = () => {
      if (!writing && scannedAt.current > 0 && Date.now() - scannedAt.current > OLD_MS) void rescan()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [writing, rescan])

  // An answer that arrives after the page is left changes nothing.
  useEffect(() => () => void latest.current++, [])

  const clearProgress = useCallback(() => setProgress(null), [])
  return { scan, scanning, error, progress, rescan, clearProgress }
}
