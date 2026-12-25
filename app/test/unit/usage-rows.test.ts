import { describe, expect, it } from 'vitest'
import { age, byCost, costHint, dayName, labelled, matching, money, nameOf, ticks, tickText, valueText } from '../../src/renderer/src/usage/usage-rows'
import type { UsageRow } from '../../src/shared/wire'

const row = (over: Partial<UsageRow> = {}): UsageRow => ({ key: 'k', name: 'acme', path: '/w/acme', usd: 12, tokens: 1_200_000, unpricedTokens: 0, sessions: 2, clis: [], lastAt: null, ...over })

describe('figures', () => {
  it('writes a cost no finer than an estimate deserves, and never $0 for what has no price', () => {
    expect([0, 0.004, 0.42, 9.99, 9.996, 599.4, 12_345].map(money)).toEqual(['$0', '<$0.01', '$0.42', '$9.99', '$10', '$599', '$12,345'])
    expect(money(null)).toBe('n/a')
    expect(valueText(row({ usd: null }), 'cost')).toBe('n/a')
    expect(valueText(row({ usd: null, tokens: 0 }), 'cost')).toBe('$0')
  })
  it('says what a cost leaves out', () => {
    expect(costHint(row())).toBe('Estimated $12')
    expect(costHint(row({ unpricedTokens: 200_000 }))).toBe('Estimated $12, without 200K tokens that have no known price')
    expect(costHint(row({ usd: null }))).toBe('Unmeasurable: no price is known for these 1.2M tokens')
  })
})

describe('chart', () => {
  it('has round steps that hold the largest value', () => {
    expect(ticks(41, 'cost')).toEqual([45, 30, 15, 0])
    expect(ticks(45, 'cost')).toEqual([45, 30, 15, 0])
    expect(ticks(2, 'sessions')).toEqual([3, 2, 1, 0])
    expect(ticks(4, 'sessions')).toEqual([6, 4, 2, 0])
    expect(ticks(0, 'cost')[0]).toBeGreaterThan(0)
    for (const measure of ['cost', 'tokens', 'sessions'] as const) {
      for (const value of [0.001, 0.02, 0.7, 1, 3, 7, 29.9, 30, 31, 99, 1234, 8.4e8]) expect(ticks(value, measure)[0]).toBeGreaterThanOrEqual(value * 0.99999)
    }
  })
  it('writes its steps short', () => {
    expect([tickText(45, 15, 'cost'), tickText(0.5, 0.25, 'cost'), tickText(1500, 1500, 'cost'), tickText(30e6, 15e6, 'tokens')]).toEqual(['$45', '$0.50', '$1.5K', '30M'])
  })
  it('always names today, and never crowds', () => {
    expect([7, 30, 90].map((n) => Array.from({ length: n }, (_, i) => labelled(i, n)).filter(Boolean).length)).toEqual([7, 10, 9])
    expect([7, 30, 90].every((n) => labelled(n - 1, n))).toBe(true)
  })
})

it('writes a day without moving it to another time zone, and an age in one unit', () => {
  expect(dayName('2026-12-24')).toBe('Dec 24')
  const min = 60_000
  expect([0, 5 * min, 90 * min, 49 * 60 * min].map((ms) => age(1e12 - ms, 1e12))).toEqual(['Now', '5m', '1h', '2d'])
})

it('puts the agent that cost the most first, and one without a price after every cost', () => {
  const part = (cli: string, usd: number | null, tokens: number) => ({ cli, usd, tokens, unpricedTokens: 0, sessions: 1 })
  expect(byCost([part('a', null, 5), part('b', 0, 1), part('c', null, 9), part('d', 7, 1)]).map((p) => p.cli)).toEqual(['d', 'b', 'c', 'a'])
})

it('filters by what a row shows', () => {
  const rows = [row(), row({ key: '', name: null, path: null })]
  expect(matching(rows, ' UNKNOWN ', nameOf)).toEqual([rows[1]])
  expect(matching(rows, ' ', nameOf)).toEqual(rows)
})
