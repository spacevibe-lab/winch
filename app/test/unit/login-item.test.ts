import { describe, expect, it, vi } from 'vitest'
import { readLoginItem, setLoginItem, type LoginItemApp } from '../../src/main/login-item'

type Status = 'not-registered' | 'enabled' | 'requires-approval' | 'not-found'

// A stand-in for macOS: `after` is what it says once it was asked for a change.
function fakeApp(status: Status, { after = status, isPackaged = true }: { after?: Status; isPackaged?: boolean } = {}) {
  let now = status
  const get = vi.fn(() => ({ status: now }))
  const set = vi.fn(() => void (now = after))
  return { app: { isPackaged, getLoginItemSettings: get, setLoginItemSettings: set } as unknown as LoginItemApp, get, set }
}

describe('open at login', () => {
  it('says what macOS says, and reading changes nothing', () => {
    for (const [status, state] of [['enabled', 'on'], ['requires-approval', 'approval'], ['not-registered', 'off'], ['not-found', 'off']] as const) {
      const { app, set } = fakeApp(status)
      expect(readLoginItem(app, 'darwin')).toBe(state)
      expect(set).not.toHaveBeenCalled()
    }
  })

  it('turns it on and off, and answers with what macOS did', () => {
    const on = fakeApp('not-found', { after: 'enabled' })
    expect(setLoginItem(on.app, true, 'darwin')).toBe('on')
    expect(on.set).toHaveBeenCalledExactlyOnceWith({ openAtLogin: true })
    const off = fakeApp('enabled', { after: 'not-registered' })
    expect(setLoginItem(off.app, false, 'darwin')).toBe('off')
    expect(off.set).toHaveBeenCalledExactlyOnceWith({ openAtLogin: false })
    expect(setLoginItem(fakeApp('not-registered', { after: 'requires-approval' }).app, true, 'darwin')).toBe('approval')
    expect(setLoginItem(fakeApp('not-found').app, true, 'darwin')).toBe('off') // macOS refused in silence
  })

  it('never asks the system in an unpackaged run or on another system', () => {
    for (const [isPackaged, platform] of [[false, 'darwin'], [true, 'linux'], [true, 'win32']] as const) {
      const { app, get, set } = fakeApp('enabled', { isPackaged })
      expect(readLoginItem(app, platform)).toBe('unavailable')
      expect(setLoginItem(app, true, platform)).toBe('unavailable')
      expect(get).not.toHaveBeenCalled()
      expect(set).not.toHaveBeenCalled()
    }
  })
})
