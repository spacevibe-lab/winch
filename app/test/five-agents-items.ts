// A stand-in core with five agents, more than the registry has today, for the Skills and the Subagents page: it passes
// every line on to the real core and gives three made-up agents their folders and, in turn, copies of the global items,
// so that a row has from one to five agents. Only reads work: the real core knows no folder of theirs.
import { execPath } from 'node:process'
import { coreBinary } from './fixture'

export const fiveAgentsItems = () => `#!${execPath}
const { spawn } = require('node:child_process')
const lines = (stream, each) => require('node:readline').createInterface({ input: stream }).on('line', each)
const NEW = [['opencode', 'OpenCode'], ['cursor', 'Cursor CLI'], ['qwen', 'Qwen Code']]
const core = spawn(${JSON.stringify(coreBinary())}, process.argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'] })
const asked = new Map()
lines(process.stdin, (line) => {
  const { id, method } = JSON.parse(line)
  asked.set(id, method)
  core.stdin.write(line + '\\n')
}).on('close', () => core.stdin.end())
function addAgents(rows) {
  const home = process.env.HOME
  const counted = [...rows.items, ...rows.extraItems].some((i) => Object.values(i.cliCells).some((c) => c.state === 'counted'))
  for (const kind of ['skill', 'agent']) {
    const own = rows.items.filter((i) => i.kind === kind && i.scope === 'global' && i.removable)
    const names = [...new Set(own.map((i) => i.key))]
    NEW.forEach(([id], n) => {
      const folder = home + '/.' + id + '/' + kind + 's'
      rows.folders.push({ path: folder, realPath: folder, kind, readBy: [id], ownedBy: id, copyTarget: true })
      names.forEach((key, i) => {
        if (n >= i % 4) return // of every four items: none, one, two and three of the new agents have it
        const first = own.find((o) => o.key === key)
        const path = folder + '/' + first.entry
        rows.items.push({ ...first, id: id + ':' + first.id, folder, path, realPath: path, trail: [path] })
      })
      names.forEach((key, i) => {
        const sessions = (i * 37 + n * 53) % 160
        const cell = n >= i % 4 ? { state: 'missing' } : counted ? { state: 'counted', sessions, days: [], last: sessions ? '2026-12-20' : null } : { state: 'scanning' }
        for (const item of rows.items) if (item.key === key && item.kind === kind) item.cliCells = { ...item.cliCells, [id]: cell }
      })
    })
  }
}
lines(core.stdout, (line) => {
  const message = JSON.parse(line)
  const method = asked.get(message.id)
  if (message.result && method === 'clis.registry') for (const [id, name] of NEW) message.result.clis.push({ id, name, supports: { skill: true, agent: true, hook: false, rule: false, logs: true, limits: false } })
  if (message.result && method === 'loadout.rows') addAgents(message.result)
  process.stdout.write(JSON.stringify(message) + '\\n')
})
core.on('exit', (code) => process.exit(code ?? 1))
`
