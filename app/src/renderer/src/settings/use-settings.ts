// What Settings reads: the journal and the age of the status-line reading. Each is asked when the page opens, after every
// write or Undo and when the window comes back, and each keeps its own failure.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CoreFailure } from '@shared/methods'
import type { JournalEntryRef } from '@shared/wire'

interface Answer<T> {
  value: T | null
  error: string | null
}
export interface SettingsState {
  changes: Answer<JournalEntryRef[]>
  reading: Answer<{ at: number | null }>
  refresh(): Promise<void>
}

const NONE = { value: null, error: null }
const messageOf = (failure: unknown) => (failure as Partial<CoreFailure>)?.message ?? 'Winch could not reach its core.'

export function useSettings(writing: boolean): SettingsState {
  const [changes, setChanges] = useState<SettingsState['changes']>(NONE)
  const [reading, setReading] = useState<SettingsState['reading']>(NONE)
  const latest = useRef(0)

  const refresh = useCallback(async () => {
    const turn = ++latest.current
    const now = () => turn === latest.current
    await Promise.all([
      window.winch.call<{ entries: JournalEntryRef[] }>('journal.history').then(
        ({ entries }) => now() && setChanges({ value: entries, error: null }),
        // An old list under a failed read would offer an Undo that may be gone.
        (failure) => now() && setChanges({ value: null, error: messageOf(failure) }),
      ),
      window.winch.call<{ statusline: { at: number | null } }>('limits.read').then(
        ({ statusline }) => now() && setReading({ value: statusline, error: null }),
        (failure) => now() && setReading({ value: null, error: messageOf(failure) }),
      ),
    ])
  }, [])

  useEffect(() => {
    if (!writing) void refresh()
  }, [writing, refresh])
  useEffect(() => {
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      latest.current++
    }
  }, [refresh])

  return { changes, reading, refresh }
}
