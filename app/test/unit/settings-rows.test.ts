import { describe, expect, it } from 'vitest'
import { changeRows, readingAge, removeCommand } from '../../src/renderer/src/settings/settings-rows'

const now = new Date('2026-12-24T10:00:00.000Z')
const entry = (label: string, at = '2026-12-24T09:56:00.000Z', undone = false) => ({ id: label, at, label, undone, count: 1 })

describe('changeRows', () => {
  it('writes the core’s labels in the words of the screen and tells their kind', () => {
    const rows = changeRows(
      [
        entry('Copied skill explain to Codex'),
        entry('Changed Bash(node:*) from allow to ask (global)', '2026-12-22T10:00:00.000Z'),
        entry('Removed agent x from Codex', undefined, true),
        entry('Moved 3 files to the Trash: Codex logs'),
        entry('Enable Claude limit capture'),
        entry('Kept a finding'),
      ],
      now,
    )
    expect(rows.filter((r) => r.asks).map((r) => r.text)).toEqual(['Added skill explain to Codex'])
    expect(rows.map((r) => [r.kind, r.text, r.age, r.undone])).toEqual([
      ['added', 'Added skill explain to Codex', '4m', false],
      ['changed', 'Changed Bash(node:*) from Allow to Ask (Global)', '2d', false],
      ['removed', 'Removed subagent x from Codex', '4m', true],
      ['moved', 'Moved 3 files to the Trash: Codex logs', '4m', false],
      ['added', 'Enabled Claude limit capture', '4m', false],
      ['other', 'Kept a finding', '4m', false],
    ])
  })

  it('asks where the core takes back what was added as it is now', () => {
    const asks = (label: string) => changeRows([entry(label)], now)[0].asks
    for (const label of ['Copied skill explain to Codex', 'Copied agent x to Codex', 'Added Stop hook to Claude Code']) expect(asks(label), label).toBe(true)
    for (const label of ['Added ask rule Bash(add hook to x) (global)', 'Removed Stop hook from Codex']) expect(asks(label), label).toBe(false)
  })
})

it('quotes the remove command for the shell', () => {
  expect(removeCommand("/Users/it's me/.spacevibe")).toBe("'/Users/it'\\''s me/.spacevibe/bin/winch' statusline uninstall")
})

it('reads the reading’s time as seconds', () => expect(readingAge(now.getTime() / 1000 - 720, now)).toBe('12m'))
