// A stand-in core that passes every line on to the real core and writes `marker` once a token scan has failed, so that a
// test knows when the app's own scan is over.
import { execPath } from 'node:process'
import { coreBinary } from './fixture'

export const failedScanCore = (marker: string) => `#!${execPath}
const { spawn } = require('node:child_process')
const lines = (stream, each) => require('node:readline').createInterface({ input: stream }).on('line', each)
const core = spawn(${JSON.stringify(coreBinary())}, process.argv.slice(2), { stdio: ['pipe', 'pipe', 'inherit'] })
const scans = new Set()
lines(process.stdin, (line) => {
  const { id, method } = JSON.parse(line)
  if (method === 'tokens.scan') scans.add(id)
  core.stdin.write(line + '\\n')
}).on('close', () => core.stdin.end())
lines(core.stdout, (line) => {
  const { id, error } = JSON.parse(line)
  process.stdout.write(line + '\\n')
  if (error && scans.has(id)) require('node:fs').writeFileSync(${JSON.stringify(marker)}, '')
})
core.on('exit', (code) => process.exit(code ?? 1))
`
