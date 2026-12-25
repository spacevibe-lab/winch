// The twelve servers of the approved MCP servers mock (MS4) on the fixture home: both agents' config, a plugin's and two
// shared servers, one allow rule, and the log lines that give each a last-used day. Every secret is a fake one.
import { appendFileSync, existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { FixtureHome } from './fixture'

const DAY_MS = 86_400_000
const OLD = new Date(Date.now() - 60 * DAY_MS)

export const mcpPaths = (home: FixtureHome) => {
  const work = (project: string) => join(home.dir, 'work', `spacevibe-${project}`)
  return {
    claude: join(home.dir, '.claude', '.claude.json'),
    codex: join(home.dir, '.codex', 'config.toml'),
    bench: work('bench'),
    api: work('api'),
    academy: work('academy'),
  }
}

// Changes a JSON file in place and dates it as old as the rest of the fixture's config.
function merge(file: string, change: (json: any) => void) {
  const json = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  change(json)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(json, null, 2)}\n`)
  utimesSync(file, OLD, OLD)
}

function append(file: string, text: string) {
  appendFileSync(file, text)
  utimesSync(file, OLD, OLD)
}

const remote = (url: string, headers?: Record<string, string>, type = 'http') => ({ type, url, ...(headers && { headers }) })
const local = (command: string, args: string[], env?: Record<string, string>) => ({ type: 'stdio', command, args, ...(env && { env }) })
const npx = (pkg: string, env?: Record<string, string>) => local('npx', ['-y', pkg], env)

// Sentry stands in Codex alone. Added after the app has read once, it reads "Added recently".
export function addSentry(home: FixtureHome): void {
  append(mcpPaths(home).codex, '\n[mcp_servers.sentry]\nurl = "https://mcp.sentry.dev/mcp"\n')
}

export function addMockMcp(home: FixtureHome, { sentry = true } = {}): void {
  const paths = mcpPaths(home)
  const { bench, api, academy } = paths
  const context7 = npx('@upstash/context7-mcp', { CONTEXT7_API_KEY: 'fixture-secret-context7' })
  const github = remote('https://api.githubcopilot.com/mcp/', { Authorization: 'Bearer fixture-secret-github' })
  const memory = npx('@modelcontextprotocol/server-memory')
  const playwright = local('npx', ['@playwright/mcp@latest'])

  merge(paths.claude, (json) => {
    json.mcpServers = {
      ...json.mcpServers,
      asana: remote('https://mcp.asana.com/sse', undefined, 'sse'),
      context7,
      github,
      jira: local('node', [join(home.dir, 'tools', 'jira-mcp', 'dist', 'index.js')], { JIRA_TOKEN: 'fixture-secret-jira' }),
      linear: remote('https://mcp.linear.app/mcp', { Authorization: 'Bearer fixture-secret-linear' }),
      memory,
      playwright,
    }
    json.projects ??= {}
    for (const project of [bench, api, academy]) json.projects[project] ??= {}
    json.projects[academy].disabledMcpServers = ['linear']
    // The project's own files approve a shared server only in a trusted folder.
    json.projects[api].hasTrustDialogAccepted = true
  })

  append(
    paths.codex,
    `
[mcp_servers.context7]
command = "npx"
args = ["-y", "@upstash/context7-mcp"]
env = { CONTEXT7_API_KEY = "fixture-secret-context7" }

[mcp_servers.exa]
command = "npx"
args = ["-y", "exa-mcp-server"]
env = { EXA_API_KEY = "fixture-secret-exa" }

[mcp_servers.github]
url = "https://api.githubcopilot.com/mcp/"
http_headers = { Authorization = "Bearer fixture-secret-github" }

[mcp_servers.memory]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-memory"]

[mcp_servers.playwright]
command = "npx"
args = ["@playwright/mcp@latest"]
enabled = false
`,
  )
  if (sentry) addSentry(home)

  merge(join(api, '.mcp.json'), (json) => {
    json.mcpServers = { postgres: npx('@modelcontextprotocol/server-postgres', { DATABASE_URL: 'postgres://app:fixture-secret-db@localhost/app' }) }
  })
  merge(join(api, '.claude', 'settings.local.json'), (json) => {
    json.enabledMcpjsonServers = ['postgres']
  })
  merge(join(api, '.claude', 'settings.json'), (json) => {
    json.permissions.allow = [...(json.permissions.allow ?? []), 'mcp__linear__create_issue']
  })
  // Nobody approved this one.
  merge(join(academy, '.mcp.json'), (json) => {
    json.mcpServers = { filesystem: npx('@modelcontextprotocol/server-filesystem') }
  })

  const plugin = join(home.dir, '.claude', 'plugins', 'cache', 'figma')
  merge(join(plugin, '.mcp.json'), (json) => {
    json.mcpServers = { figma: remote('https://mcp.figma.com/mcp') }
  })
  merge(join(home.dir, '.claude', 'plugins', 'installed_plugins.json'), (json) => {
    json.plugins['figma@fixture-market'] = [{ installPath: plugin }]
  })
  merge(join(home.dir, '.claude', 'settings.json'), (json) => {
    json.enabledPlugins['figma@fixture-market'] = true
  })

  addLogs(home)
}

// Days before today of the last call of each server.
const CLAUDE_CALLS: [tool: string, age: number][] = [
  ['mcp__asana__list_tasks', 8],
  ['mcp__context7__query_docs', 0],
  ['mcp__plugin_figma_figma__get_file', 2],
  ['mcp__github__list_issues', 1],
  ['mcp__jira__get_issue', 23],
  ['mcp__linear__create_issue', 3],
  ['mcp__playwright__browser_navigate', 5],
  ['mcp__postgres__query', 0],
]
const CODEX_CALLS: [namespace: string, age: number][] = [['mcp__exa', 6]]

function addLogs(home: FixtureHome) {
  const put = (file: string, at: Date, lines: object[]) => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, lines.map((l) => `${JSON.stringify(l)}\n`).join(''))
    utimesSync(file, at, at)
  }
  const cwd = mcpPaths(home).bench
  const when = (age: number) => new Date(Date.now() - age * DAY_MS - 1000)
  CLAUDE_CALLS.forEach(([name, age], i) => {
    const at = when(age)
    const timestamp = at.toISOString()
    put(join(home.dir, '.claude', 'projects', '-work-spacevibe-bench', `mcp-${i}.jsonl`), at, [
      { type: 'user', timestamp, cwd, message: { role: 'user', content: 'Synthetic request' } },
      { type: 'assistant', timestamp, message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_mcp_${i}`, name, input: {} }] } },
    ])
  })
  CODEX_CALLS.forEach(([namespace, age], i) => {
    const at = when(age)
    const timestamp = at.toISOString()
    put(join(home.dir, '.codex', 'sessions', timestamp.slice(0, 4), timestamp.slice(5, 7), `rollout-mcp-${i}.jsonl`), at, [
      { timestamp, type: 'session_meta', payload: { id: `fixture-mcp-${i}`, cwd } },
      { timestamp, type: 'response_item', payload: { type: 'function_call', namespace, name: 'web_search', arguments: '{}', call_id: `m${i}` } },
    ])
  })
}
