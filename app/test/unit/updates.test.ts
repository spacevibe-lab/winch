import { describe, expect, it } from 'vitest'
import { DAY, newerRelease, parseSettings, Updates, type UpdateFeed, type UpdatesOptions, type UpdateSettings } from '../../src/main/updates'

const NOW = 1_800_000_000_000

interface Setup {
  latest?: string | null
  settings?: UpdateSettings
  downloaded?: string | null
  answers?: { offer?: boolean; ready?: boolean }
  fail?: 'check' | 'download' | 'install'
  options?: Partial<UpdatesOptions>
}

// Records every call, so a test sees what was asked of the network and of the person, in order.
function setup({ latest = '0.3.0', settings = { automatic: true, lastCheck: null }, downloaded = null, answers = {}, fail, options }: Setup = {}) {
  const calls: string[] = []
  const saved: UpdateSettings[] = []
  const step = (name: 'check' | 'download' | 'install') => {
    calls.push(name)
    if (fail === name) throw new Error(`secret detail of ${name}`)
  }
  const feed: UpdateFeed = {
    check: async () => (step('check'), latest),
    download: async () => (step('download'), downloaded),
    // The real one never settles when it works, because the app quits.
    install: async () => (step('install'), undefined as never),
  }
  const updates = new Updates({
    feed,
    prompts: {
      offer: async (v) => (calls.push(`offer ${v}`), answers.offer ?? true),
      ready: async (v) => (calls.push(`ready ${v}`), answers.ready ?? true),
      upToDate: async () => void calls.push('up to date'),
      noSource: async () => void calls.push('no source'),
      moveFirst: async (v) => void calls.push(`move first ${v}`),
      failed: async (s) => void calls.push(`failed ${s}`),
    },
    store: { read: () => settings, write: (s) => void saved.push(s) },
    online: () => true,
    visible: () => true,
    replaceable: () => true,
    now: () => NOW,
    onChange: () => {},
    ...options,
  })
  return { updates, calls, saved, answers }
}

describe('Updates', () => {
  it('checks once a day by itself and says nothing when there is nothing new', async () => {
    const { updates, calls, saved } = setup({ latest: null })
    await updates.tick()
    await updates.tick()
    expect(calls).toEqual(['check'])
    expect(saved).toEqual([{ automatic: true, lastCheck: NOW }])
  })

  it.each([
    ['a check less than a day ago', { automatic: true, lastCheck: NOW - DAY + 1 }, 0],
    ['a check a day ago', { automatic: true, lastCheck: NOW - DAY }, 1],
    ['a last check in the future', { automatic: true, lastCheck: NOW + DAY }, 1],
    ['automatic checks turned off', { automatic: false, lastCheck: null }, 0],
  ])('after %s', async (_name, settings, checks) => {
    const { updates, calls } = setup({ latest: null, settings })
    await updates.tick()
    expect(calls.length).toBe(checks)
  })

  it.each(['online', 'visible'] as const)('makes no request by itself while not %s, and does not spend the day on it', async (what) => {
    const { updates, calls, saved } = setup({ options: { [what]: () => false } })
    await updates.tick()
    expect(calls).toEqual([])
    expect(saved).toEqual([])
  })

  it('makes no request without a feed, and says why when asked', async () => {
    const { updates, calls } = setup({ options: { feed: null } })
    await updates.tick()
    expect(calls).toEqual([])
    expect(updates.automatic).toBe(false)
    await updates.act()
    expect(calls).toEqual(['no source'])
  })

  it('keeps an automatic failure quiet, counts it for the day, and shows one the person asked for', async () => {
    const { updates, calls } = setup({ fail: 'check' })
    await updates.tick()
    await updates.tick()
    expect(calls).toEqual(['check'])
    await updates.act()
    expect(calls).toEqual(['check', 'check', 'failed check'])
    expect(updates.phase).toBe('idle')
  })

  it('downloads only after the first click and restarts only after the second', async () => {
    const no = setup({ answers: { offer: false } })
    await no.updates.act()
    expect(no.calls).toEqual(['check', 'offer 0.3.0'])

    const yes = setup()
    void yes.updates.act()
    await expect.poll(() => yes.calls).toEqual(['check', 'offer 0.3.0', 'download', 'ready 0.3.0', 'install'])
  })

  it('keeps the restart in the menu when it waits, without a second check or download', async () => {
    const { updates, calls, answers } = setup({ answers: { ready: false } })
    await updates.act()
    expect(calls).toEqual(['check', 'offer 0.3.0', 'download', 'ready 0.3.0'])
    expect(updates.phase).toBe('ready')
    await updates.tick()
    answers.ready = true
    calls.length = 0
    await updates.act()
    expect(calls.slice(0, 2)).toEqual(['ready 0.3.0', 'install'])
  })

  it('names the version that was downloaded, not an older one that was offered', async () => {
    const { updates, calls } = setup({ downloaded: '0.4.0', answers: { ready: false } })
    await updates.act()
    expect(calls).toEqual(['check', 'offer 0.3.0', 'download', 'ready 0.4.0'])
  })

  it('can start again after a failed download, but not after a failed restart', async () => {
    const download = setup({ fail: 'download' })
    await download.updates.act()
    expect(download.calls.at(-1)).toBe('failed download')
    expect(download.updates.phase).toBe('idle')

    const install = setup({ fail: 'install' })
    await install.updates.act()
    expect(install.calls.at(-1)).toBe('failed install')
    expect(install.updates.phase).toBe('stopped')
    install.calls.length = 0
    await install.updates.tick()
    await install.updates.act()
    expect(install.calls).toEqual([])
  })

  it('does not download where macOS cannot replace the app', async () => {
    const { updates, calls } = setup({ options: { replaceable: () => false } })
    await updates.act()
    expect(calls).toEqual(['check', 'move first 0.3.0'])
  })

  it('runs one flow at a time', async () => {
    const { updates, calls } = setup({ latest: null })
    await Promise.all([updates.act(), updates.act(), updates.tick()])
    expect(calls).toEqual(['check', 'up to date'])
  })

  it('never checks by itself when the day cannot be kept, and keeps the old choice when a new one cannot', async () => {
    const { updates, calls } = setup({
      options: {
        store: {
          read: () => ({ automatic: true, lastCheck: null }),
          write: () => {
            throw new Error('disk full')
          },
        },
      },
    })
    await updates.tick()
    expect(calls).toEqual([])
    updates.setAutomatic(false)
    expect(updates.automatic).toBe(true)
  })
})

describe('newerRelease', () => {
  it.each([
    ['0.3.0', '0.3.0'],
    ['0.10.0', '0.10.0'],
    ['1.0.0', '1.0.0'],
    ['0.2.0', null],
    ['0.1.9', null],
  ])('reads %s against 0.2.0', (currentRelease, newer) => {
    expect(newerRelease({ currentRelease, releases: [] }, '0.2.0')).toBe(newer)
  })

  it.each([null, {}, { currentRelease: 3 }, { currentRelease: 'v0.3.0' }, { currentRelease: '0.3.0-beta.1' }])('refuses %j', (feed) => {
    expect(() => newerRelease(feed, '0.2.0')).toThrow()
  })
})

describe('parseSettings', () => {
  it('is on for a new user, and off when the file may have said off', () => {
    expect(parseSettings(null)).toEqual({ automatic: true, lastCheck: null })
    expect(parseSettings('{"automatic":fal')).toEqual({ automatic: false, lastCheck: null })
    expect(parseSettings('null')).toEqual({ automatic: false, lastCheck: null })
    expect(parseSettings('{"automatic":true,"lastCheck":"x"}')).toEqual({ automatic: true, lastCheck: null })
    expect(parseSettings('{"automatic":false,"lastCheck":5}')).toEqual({ automatic: false, lastCheck: 5 })
  })
})
