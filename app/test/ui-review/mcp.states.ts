// The MCP servers page (MS4) in every state a person can meet.
import { expect, type Page } from '@playwright/test'
import { chmodSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FixtureHome } from '../fixture'
import { addMockMcp, mcpPaths } from '../mcp-home'
import type { PageStates } from './states'

const row = (page: Page, name: string) => page.locator(`[role="option"][data-name="${name}"]`)
const select = (name: string) => async (page: Page) => {
  await row(page, name).first().click({ position: { x: 40, y: 20 } }) // its middle can be a logo, which is a switch
  await expect(page.getByRole('complementary', { name })).toBeVisible()
}
const edit = (file: string, change: (json: any) => void) => {
  const json = JSON.parse(readFileSync(file, 'utf8'))
  change(json)
  writeFileSync(file, JSON.stringify(json, null, 2))
}

const LONG = 'a-server-with-a-very-long-name-that-goes-on-and-on-past-the-width-of-any-row'
function longNames(home: FixtureHome) {
  addMockMcp(home)
  edit(mcpPaths(home).claude, (json) => {
    json.mcpServers[LONG] = {
      type: 'stdio',
      command: 'node',
      args: [`${home.dir}/work/a-project-with-a-rather-long-name/tools/server/dist/index.js`, '--config', 'production.json', '--verbose'],
      env: { A_VERY_LONG_ENVIRONMENT_VARIABLE_NAME_THAT_DOES_NOT_FIT: 'fixture-secret-long' },
    }
  })
}

// The same name as a user, a shared and a local server.
function sameName(home: FixtureHome) {
  addMockMcp(home)
  const { claude, bench } = mcpPaths(home)
  edit(claude, (json) => {
    json.projects[bench].mcpServers = { postgres: { type: 'stdio', command: 'pg-local' } }
    json.mcpServers.postgres = { type: 'stdio', command: 'pg-user' }
  })
}

function differs(home: FixtureHome) {
  addMockMcp(home)
  edit(mcpPaths(home).claude, (json) => (json.mcpServers.github = { type: 'stdio', command: 'github-mcp', args: ['--read-only'], env: { GITHUB_TOKEN: 'fixture-secret-differs' } }))
}
function withArgs(home: FixtureHome) {
  addMockMcp(home)
  edit(mcpPaths(home).claude, (json) => {
    json.mcpServers.files = { type: 'stdio', command: 'npx', args: ['-y', 'files-mcp', '--token', 'fixture-secret-args', '/tmp'] }
    json.mcpServers.keyed = { type: 'http', url: 'https://mcp.keyed.example/s/fixture-secret-url/mcp' }
  })
}
function rejected(home: FixtureHome) {
  addMockMcp(home)
  const file = join(home.dir, '.claude', 'settings.json')
  edit(file, (json) => (json.disabledMcpjsonServers = ['filesystem']))
}
function skipped(home: FixtureHome) {
  addMockMcp(home)
  edit(mcpPaths(home).claude, (json) => (json.mcpServers.untyped = { url: 'https://mcp.untyped.example/mcp' }))
}

export const mcpStates: PageStates = {
  label: 'MCP servers',
  ready: async (page) => {
    await expect(page.locator('main h1')).toBeVisible()
    await expect(page.locator('main')).not.toContainText('Scanning', { timeout: 20_000 })
  },
  moving: (page) => [page.getByText(/usage since/), page.getByRole('option').getByText(/^(Today|\d+(d|mo|y)|Last used .*)$/)],
  states: [
    { name: 'list', about: 'the list, nothing selected', mock: 'mcp-b-closed.html', home: addMockMcp },
    { name: 'panel', about: 'linear selected, its panel open', mock: 'mcp-b.html', home: addMockMcp, go: select('linear') },
    { name: 'list-small', about: 'the list in the smallest window', size: [960, 600], mock: 'mcp-b-closed.html', home: addMockMcp },
    { name: 'panel-small', about: 'the panel over the list in the smallest window', size: [960, 600], mock: 'mcp-b.html', home: addMockMcp, go: select('linear') },
    { name: 'list-wide', about: 'the list in a wide window', size: [1728, 1000], home: addMockMcp },
    { name: 'panel-shared', about: 'a shared server waiting for approval: no Add, no Remove', home: addMockMcp, go: select('filesystem') },
    { name: 'panel-plugin', about: "a plugin's server selected", home: addMockMcp, go: select('figma') },
    { name: 'panel-codex-off', about: 'a server Codex has turned off', home: addMockMcp, go: select('playwright') },
    { name: 'panel-codex-only', about: 'a Codex-only server: Claude Code offers Add', home: addMockMcp, go: select('exa') },
    { name: 'panel-dead', about: 'a server whose script is missing', home: addMockMcp, go: select('jira') },
    { name: 'panel-sse', about: 'an SSE server Codex cannot get', home: addMockMcp, go: select('asana') },
    {
      name: 'project-picker',
      about: 'the Turn off in a project list open',
      home: addMockMcp,
      go: async (page) => {
        await select('linear')(page)
        await page.getByRole('button', { name: 'Turn off in a project…' }).click()
        await expect(page.locator('[data-slot="popover-content"]').getByRole('option', { name: /spacevibe-api/ })).toBeVisible()
      },
    },
    {
      name: 'copy-hover',
      about: 'the pointer on the dashed Claude Code logo',
      pointer: true,
      home: addMockMcp,
      go: async (page) => {
        await row(page, 'exa').getByRole('button', { name: /^Add/ }).hover()
        await expect(page.locator('[data-slot="tooltip-content"][data-open]')).toBeVisible()
      },
    },
    { name: 'missing-menu', about: 'the Show menu open', home: addMockMcp, go: (page) => page.getByRole('button', { name: 'Show', exact: true }).click() },
    { name: 'no-match', about: 'a filter nothing matches', home: addMockMcp, go: (page) => page.getByRole('textbox', { name: 'Filter servers' }).fill('zzz') },
    {
      name: 'focus-list',
      about: 'keyboard focus on the list, no row selected yet',
      home: addMockMcp,
      go: async (page) => {
        await page.getByRole('button', { name: 'Sort by Last used' }).focus()
        await page.keyboard.press('Tab')
        await expect(page.getByRole('listbox', { name: 'MCP servers' })).toBeFocused()
      },
    },
    {
      name: 'remove-dialog',
      about: 'Remove… on a server both agents have',
      home: addMockMcp,
      go: async (page) => {
        await select('github')(page)
        await page.getByRole('button', { name: 'Remove…', exact: true }).click()
        await page.getByRole('alertdialog').getByRole('checkbox', { name: 'Codex' }).click()
      },
    },
    {
      name: 'remove-both',
      about: 'the dialog with both agents ticked',
      home: addMockMcp,
      go: async (page) => {
        await select('github')(page)
        await page.getByRole('button', { name: 'Remove…', exact: true }).click()
        for (const name of ['Claude Code', 'Codex']) await page.getByRole('alertdialog').getByRole('checkbox', { name }).click()
      },
    },
    { name: 'panel-local', about: 'a local program both or one agent has', home: addMockMcp, go: select('memory') },
    { name: 'panel-differs', about: 'the two agents hold different definitions', home: differs, go: select('github') },
    { name: 'panel-args', about: 'a local program with arguments that are not shown', home: withArgs, go: select('files') },
    { name: 'panel-rejected', about: 'a shared server turned down', home: rejected, go: select('filesystem') },
    { name: 'panel-skipped', about: 'a server Claude Code does not load: a URL without a type', home: skipped, go: select('untyped') },
    {
      name: 'removed-toast',
      about: 'just after a server was removed from Codex: the toast with Undo',
      home: addMockMcp,
      go: async (page) => {
        await row(page, 'github').getByRole('button', { name: 'Remove github from Codex' }).click()
        await expect(page.locator('[data-sonner-toast]')).toBeVisible()
      },
    },
    { name: 'long', about: 'a very long name, command and variable name, selected', home: longNames, go: select(LONG) },
    { name: 'same-name', about: 'one name as user, shared and local servers', home: sameName, go: (page) => page.getByRole('textbox', { name: 'Filter servers' }).fill('postgres') },
    {
      name: 'empty',
      about: 'no agent has an MCP server',
      home: (home) => {
        // The fixture has no server of its own.
        rmSync(join(home.dir, '.claude', '.claude.json'), { force: true })
      },
    },
    {
      name: 'unreadable',
      about: "Codex's config.toml cannot be read",
      home: (home) => {
        addMockMcp(home)
        chmodSync(mcpPaths(home).codex, 0o000)
      },
    },
    { name: 'reading', about: 'the core has not answered yet', core: '#!/bin/sh\nexec cat >/dev/null\n', open: false },
    { name: 'core-failed', about: 'the core cannot start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 30_000 }) },
  ],
}
