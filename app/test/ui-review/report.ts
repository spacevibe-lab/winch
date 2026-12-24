// Puts the measurements of every state into one page the reviewer reads first: <out>/measured.md.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Result } from './review.spec'
import { PAGES } from './states'

export default function report(): void {
  const out = process.env.WINCH_REVIEW_DIR
  if (!out || !existsSync(join(out, 'data'))) return
  const results = readdirSync(join(out, 'data')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(out, 'data', f), 'utf8')) as Result)
  const order = PAGES[process.env.WINCH_REVIEW_PAGE ?? ''].states.map((s) => s.name)
  results.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))
  const lines = ['# Measured', '', 'Read from the running app, not from pictures. The same fault in several states is listed once.', '']

  const not = process.env.WINCH_REVIEW_PLANT === '1' ? [] : order.filter((s) => !results.some((r) => r.state === s))
  if (not.length) lines.push(`**NOT CAPTURED (the run failed there): ${not.join(', ')}**`, '')
  lines.push('| State | Shows | Window | Mock | Approved picture |', '| --- | --- | --- | --- | --- |')
  for (const r of results) lines.push(`| ${r.state} | ${r.about} | ${r.size.join(' x ')} | ${r.mock ? `${r.mock.file}, ${r.mock.matched} texts paired` : 'none'} | ${r.approved} |`)

  const once = (title: string, rows: { key: string; state: string }[]) => {
    lines.push('', `## ${title}`, '')
    const groups = Map.groupBy(rows, (r) => r.key)
    if (groups.size === 0) lines.push('None found.')
    for (const [key, own] of groups) lines.push(`- ${key} (${[...new Set(own.map((o) => o.state))].join(', ')})`)
  }
  const cell = (s: string) => (s.length > 70 ? `${s.slice(0, 67)}...` : s)
  once('Rule faults', results.flatMap((r) => r.measured.faults.map((f) => ({ state: r.state, key: `${f.rule}: \`${cell(f.what)}\` is ${f.measured}, expected ${f.expected}` }))))
  if (results.some((r) => r.layout === null)) lines.push('', '## Layout', '', 'NOT CHECKED: no layout-check.mjs on this Mac (WINCH_LAYOUT_CHECK).')
  else once('Layout: overflow, cut, overlap', results.flatMap((r) => r.layout!.map((l) => ({ state: r.state, key: `${l.kind}: ${l.line}` }))))
  once('Shortened with an ellipsis: can the person read the rest?', results.flatMap((r) => r.measured.ellipsis.map((e) => ({ state: r.state, key: `\`${cell(e.text)}\` hides ${e.hiddenPx}px, ${e.title ? `title "${cell(e.title)}"` : 'no title attribute'}` }))))
  once('Differs from the mock', results.flatMap((r) => (r.mock?.drift ?? []).map((d) => ({ state: r.state, key: `${d.prop} of \`${cell(d.text)}\`: mock ${d.mock}, app ${d.app}${d.after ? ` below \`${cell(d.after)}\`` : ''}` }))))
  once('Words only in the mock', results.flatMap((r) => (r.mock?.onlyMock ?? []).map((t) => ({ state: r.state, key: `\`${cell(t)}\`` }))))
  once('Words only in the app', results.flatMap((r) => (r.mock?.onlyApp ?? []).map((t) => ({ state: r.state, key: `\`${cell(t)}\`` }))))
  writeFileSync(join(out, 'measured.md'), `${lines.join('\n')}\n`)
}
