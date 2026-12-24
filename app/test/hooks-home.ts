// The rows of the approved Hooks mock (HK1) the fixture home has no hook for: Codex only, a plugin's, an event Codex
// lacks, a credential in a command.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from './fixture'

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
  const plugin = join(home.dir, '.claude', 'plugins', 'cache', 'neon', 'hooks')
  mkdirSync(plugin)
  writeFileSync(join(plugin, 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Edit|Write|MultiEdit', hooks: [{ type: 'command', command: 'python3 "${CLAUDE_PLUGIN_ROOT}/hooks/security_reminder.py"' }] }] } }))
}
