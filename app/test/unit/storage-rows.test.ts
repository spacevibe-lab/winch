import { describe, expect, it } from 'vitest'
import type { CleanLock, CleanMoveResult, CleanScan } from '../../src/shared/wire'
import {
  byteText,
  cacheRows,
  countStorage,
  filterStorage,
  logRows,
  moveParams,
  NO_PICKS,
  pickAge,
  pickCache,
  pickedSize,
  progressText,
  putBackText,
  stayedText,
  tickAge,
  validPicks,
  withoutPicks,
} from '../../src/renderer/src/storage/storage-rows'

const lock: CleanLock = { reason: 'sessions', sessions: ['s1'], message: 'Claude Code has 1 open session, so its caches are in use.' }
const scan: CleanScan = {
  clis: [
    {
      cli: 'claude',
      logs: { state: 'measured', buckets: [{ olderThanDays: 30, files: 5, bytes: 5000 }, { olderThanDays: 90, files: 2, bytes: 2000 }] },
      caches: [{ id: 'claude:debug', path: '/h/.claude/debug', entries: 1, files: 1, bytes: 300 }],
      locks: { logs: null, caches: lock },
    },
    {
      cli: 'codex',
      logs: { state: 'measured', buckets: [{ olderThanDays: 30, files: 1, bytes: 100 }] },
      caches: [
        { id: 'codex:shell_snapshots', path: '/h/.codex/shell_snapshots', entries: 1, files: 1, bytes: 10 },
        { id: 'codex:cache', path: '/h/.codex/cache', entries: 2, files: 4, bytes: 40 },
      ],
      locks: { logs: null, caches: null },
    },
  ],
  items: [],
}
const logs = logRows(scan, { claude: '/h/.claude', codex: '/h/.codex' })
const caches = cacheRows(scan)

describe('byteText', () => {
  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [4096, '4.1 KB'],
    [9_960, '10 KB'],
    [96_000, '96 KB'],
    [999_600, '1 MB'],
    [4_200_000_000, '4.2 GB'],
  ])('%d is %s', (bytes, text) => expect(byteText(bytes)).toBe(text))
})

describe('the rows', () => {
  it('leaves out an agent with no logs folder and keeps one that cannot be read', () => {
    const odd: CleanScan = { ...scan, clis: scan.clis.map((c, i) => ({ ...c, logs: { state: i === 0 ? 'missing' : 'unreadable', buckets: [] } })) }
    expect(logRows(odd, {}).map((r) => [r.cli, r.state, r.path])).toEqual([['codex', 'unreadable', null]])
  })
  it('does not call a linked logs folder empty', () => {
    const linked: CleanScan = { ...scan, problems: ['/h/.codex/sessions is a link to another place, so Winch does not count or move its files.'] }
    expect(logRows(linked, { claude: '/h/.claude', codex: '/h/.codex' }).map((r) => r.state)).toEqual(['measured', 'unreadable'])
  })
  it('does not count as in use what a failed process check locked', () => {
    const unsure = caches.map((c) => ({ ...c, lock: c.lock && { ...c.lock, reason: 'processUnknown' as const, sessions: [] } }))
    expect(countStorage(logs, unsure).used.bytes).toBe(0)
    expect(filterStorage(logs, unsure, 'used').caches).toEqual([])
    expect(filterStorage(logs, unsure, 'caches').caches).toHaveLength(2)
  })
  it('names the caches, the biggest first', () => {
    expect(caches.map((c) => c.name)).toEqual(['Debug logs', 'App and plugin catalogs', 'Shell snapshots'])
  })
  it('counts each agent’s logs once, though every age holds the older ones, and what is in use apart', () => {
    const count = countStorage(logs, caches)
    expect(count.logs).toEqual({ files: 6, bytes: 5100 })
    expect(count.caches).toEqual({ files: 5, bytes: 50 })
    expect(count.all).toEqual({ files: 11, bytes: 5150 })
    expect(count.used).toEqual({ files: 1, bytes: 300 })
    expect(count.sessions).toBe(1)
  })
  it('filters by kind and by lock', () => {
    expect(filterStorage(logs, caches, 'caches').caches.map((c) => c.id)).toEqual(['codex:cache', 'codex:shell_snapshots'])
    expect(filterStorage(logs, caches, 'used')).toMatchObject({ logs: [], caches: [{ id: 'claude:debug' }] })
    expect(filterStorage(logs, caches, 'all').caches).toHaveLength(3)
  })
})

describe('the picks', () => {
  it('ticks 90 days, or the oldest younger age', () => expect(logs.map(tickAge)).toEqual([90, 30]))
  it('picks one age per agent, and the same one again drops it', () => {
    const one = pickAge(pickAge(NO_PICKS, 'claude', 30), 'claude', 90)
    expect(one.logs).toEqual({ claude: 90 })
    expect(pickAge(one, 'claude', 90).logs).toEqual({})
  })
  it('keeps the ticks a move did not take', () => {
    const all = { logs: { claude: 90 as const, codex: 30 as const }, caches: ['a', 'b'] }
    expect(withoutPicks(all, { logs: { codex: 30 }, caches: ['b'] })).toEqual({ logs: { claude: 90 }, caches: ['a'] })
  })
  it('sends and sums only what a new scan still lets go', () => {
    const picks = pickCache(pickCache(pickAge(pickAge(NO_PICKS, 'claude', 90), 'codex', 90), 'claude:debug'), 'codex:cache')
    const valid = validPicks(picks, logs, caches)
    expect(moveParams(valid)).toEqual({ logs: [{ cli: 'claude', olderThanDays: 90 }], caches: ['codex:cache'] })
    expect(pickedSize(valid, logs, caches)).toEqual({ files: 6, bytes: 2040 })
  })
})

describe('the move', () => {
  it('says how far it is', () => {
    expect(progressText({ id: 1, phase: 'moving', done: 58, total: 99, bytes: 0 })).toBe('Moving 58%')
    expect(progressText({ id: 1, phase: 'reading', done: 0, total: 0, bytes: 0 })).toBe('Saving usage 0%')
  })
  it('says which pick stayed and why', () => {
    const picks = { logs: { claude: 90 as const }, caches: ['codex:cache'] }
    const say = (...groups: CleanMoveResult['groups']) =>
      stayedText({ entry: null, moved: { files: 1, bytes: 1 }, groups, cancelled: false, trash: null }, picks, logs, caches, (id) => (id === 'codex' ? 'Codex' : 'Claude Code'))
    const group = (id: string, files: number, stayed: number, reason: string | null) => ({ id, moved: { files, bytes: files }, stayed, reason })
    // A cache counts the entries of its folder, not its files, so one entry moved is all of it.
    expect(say(group('logs:claude', 2, 0, null), group('codex:cache', 1, 0, null))).toBeNull()
    expect(say(group('logs:claude', 0, 2, 'It runs.'), group('codex:cache', 0, 1, 'In use.'))).toBe('2 logs of Claude Code not moved. It runs. App and plugin catalogs of Codex was not moved. In use.')
    // A log whose session has opened since the scan is left out with no word from the core.
    expect(say(group('logs:claude', 1, 0, null))).toBe('1 log of Claude Code not moved. Something changed or was opened after the last scan.')
    expect(say(group('codex:cache', 0, 0, null))).toBe('App and plugin catalogs of Codex was not moved. It changed after the last scan.')
  })

  it('says what a put-back did, and what could not go back', () => {
    expect(putBackText({ files: 3, trashed: 0, left: 0 })).toEqual({ done: 'Put back 3 files', partial: null })
    expect(putBackText({ files: 0, trashed: 1, left: 2 })).toEqual({
      done: 'Put back 0 files',
      partial: "1 file had a newer one in its place and went to the Trash. 2 files could not go back and stay in Winch's folder.",
    })
    expect(putBackText({ files: 0, trashed: 0, left: 0 }).done).toBe('The files are already back')
  })
})
