// Rules the fixture home lacks: one with a credential, an MCP tool's, one longer than a row.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from './fixture'

export const globalSettings = (home: FixtureHome) => join(home.dir, '.claude', 'settings.json')
export const projectSettings = (home: FixtureHome, project: string, file = 'settings.json') => join(home.dir, 'work', project, '.claude', file)

export const SECRET = 'fixture-secret-token'
export const SECRET_RULE = `Bash(curl -H "Authorization: Bearer ${SECRET}" https://api.example.com/deployments)`
export const LONG_RULE =
  'Bash(node ./scripts/validate-every-changed-file-against-the-shared-team-policy.mjs --config ./config/policies/production.json --report ./reports/policy-check.html --fail-on-warning:*)'

export function editPermissions(file: string, change: (permissions: Record<'allow' | 'ask' | 'deny', string[]>) => void): void {
  const json = JSON.parse(readFileSync(file, 'utf8'))
  json.permissions = { allow: [], ask: [], deny: [], ...json.permissions }
  change(json.permissions)
  writeFileSync(file, JSON.stringify(json, null, 2))
}

export function addOddRules(home: FixtureHome): void {
  editPermissions(globalSettings(home), (p) => {
    p.allow.push(SECRET_RULE, LONG_RULE, 'mcp__exa__web_search', 'NotebookEdit')
  })
}
