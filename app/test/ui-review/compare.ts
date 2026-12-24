// The approved mock against the app, by number: the same words must have the same size, weight, face, colour and column,
// and the same distance to the words above them.
import type { Icon, TextRun } from './probe'

export interface Drift {
  text: string
  prop: 'size' | 'weight' | 'mono' | 'color' | 'icon' | 'x' | 'y-step'
  mock: string
  app: string
  after?: string // y-step: the words above
}
export interface Compared {
  drift: Drift[]
  matched: number
  onlyMock: string[]
  onlyApp: string[]
}

const byText = (runs: TextRun[]) => Map.groupBy(runs, (r) => r.text)
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const colourGap = (a: string, b: string) => Math.max(...channels(a).map((n, i) => Math.abs(n - channels(b)[i])))

const follows = (r: TextRun, all: TextRun[]) => all.some((o) => o !== r && Math.abs(o.y + o.h / 2 - r.y - r.h / 2) < 6 && o.x < r.x && r.x - o.x - o.w < 32)
const between = (up: TextRun, at: TextRun, all: TextRun[]) => all.some((o) => o !== up && o !== at && Math.abs(o.x - at.x) < 4 && o.y > up.y + 2 && o.y < at.y - 2)

// Icons are paired by the words beside them, when only one icon on each side has those words.
export function compareIcons(mock: Icon[], app: Icon[]): Drift[] {
  const alone = (icons: Icon[]) => new Map([...Map.groupBy(icons, (i) => i.near)].filter(([, own]) => own.length === 1).map(([near, own]) => [near, own[0].size]))
  const inApp = alone(app)
  return [...alone(mock)].flatMap(([text, size]) => {
    const own = inApp.get(text)
    return own !== undefined && Math.abs(own - size) > 0.5 ? [{ text, prop: 'icon' as const, mock: `${size}px`, app: `${own}px` }] : []
  })
}

export function compare(mock: TextRun[], app: TextRun[], tolerance = 2): Compared {
  const inApp = byText(app)
  const inMock = byText(mock)
  const pairs: { m: TextRun; a: TextRun }[] = []
  for (const [text, ms] of inMock) {
    if (/^(\d+|Mon|Tue|Wed|Thu|Fri|Sat|Sun)$/.test(text)) continue // a count or a day says nothing about which text it is
    const as = inApp.get(text)
    // The same words a different number of times cannot be paired one by one.
    if (as?.length === ms.length) ms.forEach((m, i) => pairs.push({ m, a: as[i] }))
  }
  const drift: Drift[] = []
  for (const { m, a } of pairs) {
    if (Math.abs(m.size - a.size) > 0.1) drift.push({ text: m.text, prop: 'size', mock: `${m.size}px`, app: `${a.size}px` })
    if (m.weight !== a.weight) drift.push({ text: m.text, prop: 'weight', mock: String(m.weight), app: String(a.weight) })
    if (m.mono !== a.mono) drift.push({ text: m.text, prop: 'mono', mock: String(m.mono), app: String(a.mono) })
    if (colourGap(m.color, a.color) > 3) drift.push({ text: m.text, prop: 'color', mock: m.color, app: a.color })
    // Words that follow others on a line start where those end, which changes with the data and the font.
    if (Math.abs(m.x - a.x) > tolerance && !follows(m, mock) && !follows(a, app)) drift.push({ text: m.text, prop: 'x', mock: `${m.x}`, app: `${a.x}` })
  }
  // Steps down one column, so one extra line at the top is reported once and not for every line below it.
  for (const column of Map.groupBy(pairs, (p) => Math.round(p.m.x / 4)).values()) {
    column.sort((p, q) => p.m.y - q.m.y)
    for (let i = 1; i < column.length; i++) {
      const [up, at] = [column[i - 1], column[i]]
      if (between(up.m, at.m, mock) || between(up.a, at.a, app)) continue // a row only one of them has
      const [m, a] = [at.m.y - up.m.y, at.a.y - up.a.y]
      if (Math.abs(m - a) > tolerance) drift.push({ text: at.m.text, prop: 'y-step', mock: `${Math.round(m)}px`, app: `${Math.round(a)}px`, after: up.m.text })
    }
  }
  const count = (runs?: TextRun[]) => runs?.length ?? 0
  const more = (a: Map<string, TextRun[]>, b: Map<string, TextRun[]>) => [...a].filter(([t, r]) => r.length > count(b.get(t))).map(([t, r]) => (r.length > 1 ? `${t} (${r.length} vs ${count(b.get(t))})` : t))
  return { drift, matched: pairs.length, onlyMock: more(inMock, inApp), onlyApp: more(inApp, inMock) }
}
