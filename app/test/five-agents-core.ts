// A stand-in core with five agents, more than the registry has today: it passes every line on to the real core and shares
// the use of each row among one to five of them, the cheapest first so that the page has to sort them. The fifth has some
// tokens without a price.
import { execPath } from 'node:process'
import { join } from 'node:path'

const real = process.env.SPACEVIBE_CORE_BINARY ?? join(__dirname, '..', '..', '.build', 'winch-core', 'winch')

export const fiveAgentsCore = `#!${execPath}
const { spawn } = require('node:child_process')
const lines = (stream, each) => require('node:readline').createInterface({ input: stream }).on('line', each)
const NEW = [['opencode', 'OpenCode'], ['cursor', 'Cursor CLI'], ['qwen', 'Qwen Code']]
const SHARES = [5, 3, 1.5, 0.4, 0.1]
const core = spawn(${JSON.stringify(real)}, process.argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'] })
const asked = new Map()
lines(process.stdin, (line) => {
  const { id, method } = JSON.parse(line)
  asked.set(id, method)
  core.stdin.write(line + '\\n')
}).on('close', () => core.stdin.end())
const share = (row, i) => {
  if (row.tokens === 0) return
  const ids = ['claude', 'codex', ...NEW.map(([id]) => id)]
  const used = [...ids.slice(i % 5), ...ids.slice(0, i % 5)].slice(0, 5 - (i % 5))
  const all = used.reduce((sum, _, n) => sum + SHARES[n], 0)
  row.clis = used.map((cli, n) => ({ cli, usd: row.usd === null ? null : (row.usd * SHARES[n]) / all, tokens: Math.round((row.tokens * SHARES[n]) / all), unpricedTokens: n === 4 ? 1000 : 0, sessions: 1 })).reverse()
}
lines(core.stdout, (line) => {
  const message = JSON.parse(line)
  const method = asked.get(message.id)
  if (method === 'clis.registry') for (const [id, name] of NEW) message.result.clis.push({ id, name, supports: { skill: false, agent: false, hook: false, rule: false, logs: true, limits: false } })
  if (method === 'tokens.query' && message.result) for (const list of ['projects', 'models', 'days']) message.result[list].forEach(share)
  process.stdout.write(JSON.stringify(message) + '\\n')
})
core.on('exit', (code) => process.exit(code ?? 1))
`
