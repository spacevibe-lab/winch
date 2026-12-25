// How the Usage page writes and draws what one `tokens.query` answered. The core does every sum.
import type { UsageAmount, UsageRow } from '@shared/wire'

export type Measure = 'cost' | 'tokens' | 'sessions'

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const cents = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export function money(usd: number | null): string {
  if (usd === null) return 'n/a'
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return usd === 0 || usd >= 9.995 ? whole.format(usd) : cents.format(usd)
}

export const amount = (n: number) => compact.format(n)

// The cost of a row, with what it leaves out in words. Tokens without a price are never written as $0.
export function costHint(row: UsageAmount): string {
  if (row.usd === null) return row.tokens > 0 ? `Unmeasurable: no price is known for these ${amount(row.tokens)} tokens` : 'Nothing used'
  return `Estimated ${money(row.usd)}${row.unpricedTokens > 0 ? `, without ${amount(row.unpricedTokens)} tokens that have no known price` : ''}`
}

// The most expensive first, and what has no price last, by its tokens.
export const byCost = <A extends UsageAmount>(parts: A[]): A[] => [...parts].sort((a, b) => (b.usd ?? -1) - (a.usd ?? -1) || b.tokens - a.tokens)

export const valueOf = (row: UsageAmount, measure: Measure): number => (measure === 'cost' ? (row.usd ?? 0) : row[measure])

export function valueText(row: UsageAmount, measure: Measure): string {
  if (measure === 'cost') return row.usd === null && row.tokens === 0 ? '$0' : money(row.usd)
  return amount(row[measure])
}

// Three round steps from 0 to at least the largest value, highest first.
export function ticks(largest: number, measure: Measure): number[] {
  const least = measure === 'cost' ? 0.01 : 1
  const rough = Math.max(largest / 3, least)
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = Math.max(least, [1, 1.5, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999999) ?? 10 * power)
  const round = measure === 'cost' ? step : Math.ceil(step)
  return [3, 2, 1, 0].map((n) => n * round)
}

export function tickText(value: number, step: number, measure: Measure): string {
  if (measure !== 'cost') return amount(value)
  if (value >= 1000) return `$${amount(value)}`
  return Number.isInteger(step) ? whole.format(value) : cents.format(value)
}

const shortDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
export const dayName = (day: string) => shortDay.format(new Date(day))

// The dates written under the bars, counted back from today so that today always has its own.
export function labelled(index: number, count: number): boolean {
  const every = count <= 7 ? 1 : count <= 30 ? 3 : 10
  return (count - 1 - index) % every === 0
}

export function age(at: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000))
  if (minutes < 60) return minutes < 1 ? 'Now' : `${minutes}m`
  return minutes < 24 * 60 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / (24 * 60))}d`
}

export const nameOf = (row: UsageRow) => row.name ?? 'Unknown project'

export function matching(rows: UsageRow[], text: string, written: (row: UsageRow) => string): UsageRow[] {
  const wanted = text.trim().toLowerCase()
  return wanted ? rows.filter((row) => written(row).toLowerCase().includes(wanted)) : rows
}
