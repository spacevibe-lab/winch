// The rows of the approved Hooks mock (HK1) the fixture home has no hook for: Codex only, a plugin's, an event Codex
// lacks, a credential in a command.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { FixtureHome } from './fixture'

// Hooks of Codex's config.toml: one that stands in hooks.json too, one of its own on an event Codex got later.
export function addInlineHooks(home: FixtureHome): void {
  const notify = JSON.parse(readFileSync(join(home.dir, '.codex', 'hooks.json'), 'utf8')).hooks.Stop[0].hooks[0].command
  appendFileSync(
    join(home.dir, '.codex', 'config.toml'),
    `
[[hooks.Stop]]
[[hooks.Stop.hooks]]
type = "command"
command = ${JSON.stringify(notify)}

[[hooks.PreCompact]]
hooks = [{ type = "command", command = "~/.codex/save-notes.sh" }]
`,
  )
  reviewCodexHooks(home, 'config.toml', ['stop:0:0', 'pre_compact:0:0'])
}

// Codex runs a hook only after its review, which it keeps by the place the hook stands at.
export function reviewCodexHooks(home: FixtureHome, file: string, places: string[]): void {
  const config = join(home.dir, '.codex', 'config.toml')
  const before = readFileSync(config, 'utf8')
  const headers = places.map((at) => `[hooks.state.${JSON.stringify(`${resolve(home.dir, '.codex', file)}:${at}`)}]`)
  appendFileSync(config, headers.filter((h) => !before.includes(h)).map((h) => `\n${h}\ntrusted_hash = "sha256:0"\n`).join(''))
}

export function addMockHooks(home: FixtureHome): void {
  const settings = join(home.dir, '.claude', 'settings.json')
  const codexHooks = join(home.dir, '.codex', 'hooks.json')
  const config = JSON.parse(readFileSync(settings, 'utf8'))
  config.hooks.Notification = [{ hooks: [{ type: 'command', command: '~/.claude/hooks/notify-attention.sh' }] }]
  config.hooks.Stop.push({ hooks: [{ type: 'command', command: 'curl -s -X POST -H "Authorization: Bearer fixture-secret-token" https://hooks.example.com/notify' }] })
  writeFileSync(settings, JSON.stringify(config, null, 2))
  const codex = JSON.parse(readFileSync(codexHooks, 'utf8'))
  codex.hooks.SessionStart = [{ matcher: 'startup', hooks: [{ type: 'command', command: '~/.codex/codex-banner.sh', timeout: 5, async: true }] }]
  writeFileSync(codexHooks, JSON.stringify(codex))
  reviewCodexHooks(home, 'hooks.json', ['session_start:0:0', 'stop:0:0'])
  const plugin = join(home.dir, '.claude', 'plugins', 'cache', 'neon', 'hooks')
  mkdirSync(plugin)
  writeFileSync(join(plugin, 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Edit|Write|MultiEdit', hooks: [{ type: 'command', command: 'python3 "${CLAUDE_PLUGIN_ROOT}/hooks/security_reminder.py"' }] }] } }))
}
