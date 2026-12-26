// The Agents page (LB7) in every state a person can meet. Its approved mock is a picture, so no state names a mock file.
import { expect } from '@playwright/test'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { addProgram, type FixtureHome } from '../fixture'
import type { PageStates } from './states'

// A file where the folder should be cannot be listed, and unlike a folder without permission it can be removed afterwards.
const closeCodexLogs = (home: FixtureHome) => {
  const logs = join(home.dir, '.codex', 'sessions')
  rmSync(logs, { recursive: true })
  writeFileSync(logs, '')
}

export const agentsStates: PageStates = {
  label: 'Agents',
  ready: async (page) => {
    await expect(page.locator('main h1')).toHaveText('Agents', { timeout: 20_000 })
    await expect(page.getByRole('button', { name: /sessions? in its logs/ }).first()).toBeVisible({ timeout: 20_000 })
  },
  moving: () => [],
  states: [
    { name: 'agents', about: 'both agents on this Mac' },
    { name: 'agents-small', about: 'the smallest window', size: [960, 600] },
    { name: 'agents-wide', about: 'a wide window', size: [1728, 1000] },
    { name: 'figure-hover', about: 'the pointer on a figure', pointer: true, go: (page) => page.getByRole('button', { name: /^Claude Code: .* hooks?$/ }).hover() },
    { name: 'one-agent', about: 'Codex is not on this Mac', home: (home) => [join('.local', 'bin', 'codex'), '.codex'].forEach((path) => rmSync(join(home.dir, path), { recursive: true })) },
    {
      name: 'found',
      about: 'one agent Winch does not read yet, two folders with no program and a command another tool has too',
      home: (home) => {
        rmSync(join(home.dir, '.local', 'bin', 'codex'))
        mkdirSync(join(home.dir, '.qwen'))
        addProgram(home.dir, 'opencode')
        addProgram(home.dir, 'goose')
      },
    },
    {
      name: 'turned-off',
      about: 'Codex is turned off',
      go: async (page) => {
        await page.getByRole('switch', { name: 'Show Codex in Winch' }).click()
        await expect(page.getByText('hidden from every other page')).toBeVisible()
      },
    },
    { name: 'unreadable', about: 'the hooks of Claude Code cannot be read', home: (home) => writeFileSync(join(home.dir, '.claude', 'settings.json'), '{broken') },
    { name: 'closed-logs', about: 'the log folder of Codex cannot be read', home: closeCodexLogs, go: (page) => expect(page.getByText('?', { exact: true })).toBeVisible() },
    { name: 'reading', about: 'the core has not answered yet', core: '#!/bin/sh\nexec cat >/dev/null\n', open: false },
    { name: 'core-failed', about: 'the core cannot start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.getByRole('button', { name: 'Try Again' })).toBeVisible({ timeout: 30_000 }) },
  ],
}
