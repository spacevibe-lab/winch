// Open at login, as macOS has it: read when the page opens and when the window comes back, because the person can change it
// in System Settings.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { LoginItem } from '@shared/login-item'
import type { CoreFailure } from '@shared/methods'

export interface LoginItemState {
  value: LoginItem | null
  error: string | null
  set(on: boolean): Promise<void>
}

export function useLoginItem(): LoginItemState {
  const [state, setState] = useState<Omit<LoginItemState, 'set'>>({ value: null, error: null })
  const latest = useRef(0)
  const changing = useRef(false)

  // Only the newest request says what shows: a read that started before a click must not put the switch back.
  const ask = useCallback(async (request: () => Promise<LoginItem>, wanted?: boolean) => {
    const turn = ++latest.current
    try {
      const value = await request()
      const refused = wanted !== undefined && wanted !== (value === 'on' || value === 'approval')
      if (turn === latest.current) setState({ value, error: refused ? `macOS did not turn this ${wanted ? 'on' : 'off'}.` : null })
    } catch (failure) {
      if (turn === latest.current) setState((s) => ({ ...s, error: (failure as CoreFailure).message }))
    }
  }, [])

  // One change at a time, and no read during it: that read would drop the reason of a change macOS refused.
  const set = useCallback(async (on: boolean) => {
    if (changing.current) return
    changing.current = true
    await ask(() => window.winch.setLoginItem(on), on)
    changing.current = false
  }, [ask])

  useEffect(() => {
    const read = () => {
      if (!changing.current) void ask(() => window.winch.loginItem())
    }
    read()
    window.addEventListener('focus', read)
    return () => {
      window.removeEventListener('focus', read)
      latest.current++
    }
  }, [ask])

  return { ...state, set }
}
