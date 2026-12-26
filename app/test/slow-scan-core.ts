// A stand-in core that passes every line on to the real core, but holds each `tokens.scan` until the file `go` exists
// and says meanwhile that it has looked at 340 of 1,610 logs, so that the page can be seen while the first read runs.
import { execPath } from 'node:process'
import { coreBinary } from './fixture'

export const slowScanCore = (go: string) => `#!${execPath}
const { existsSync } = require('node:fs')
const { spawn } = require('node:child_process')
const lines = (stream, each) => require('node:readline').createInterface({ input: stream }).on('line', each)
const core = spawn(${JSON.stringify(coreBinary())}, process.argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'] })
const say = (line) => process.stdout.write(line + '\\n')
lines(process.stdin, (line) => {
  const { id, method } = JSON.parse(line)
  if (method !== 'tokens.scan' || existsSync(${JSON.stringify(go)})) return core.stdin.write(line + '\\n')
  say(JSON.stringify({ jsonrpc: '2.0', method: 'tokens/progress', params: { id, done: 340, total: 1610 } }))
  const wait = setInterval(() => {
    if (!existsSync(${JSON.stringify(go)})) return
    clearInterval(wait)
    core.stdin.write(line + '\\n')
  }, 50)
}).on('close', () => {
  core.stdin.end()
  process.exit(0)
})
lines(core.stdout, say)
core.on('exit', (code) => process.exit(code ?? 1))
`
