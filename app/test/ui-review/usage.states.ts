// The Usage page (US1) in every state a person can meet.
import { expect } from '@playwright/test'
import { fiveAgentsCore } from '../five-agents-core'
import { slowScanCore } from '../slow-scan-core'
import { clearLogs, writeEdgeUsage, writeTypicalUsage } from '../usage-home'
import type { PageStates } from './states'

export const usageStates: PageStates = {
  label: 'Usage',
  ready: (page) => expect(page.locator('main h1')).toHaveText(/^(Usage|No usage yet|Reading the session logs…)$/),
  moving: (page) => [page.locator('main')],
  states: [
    { name: 'list', about: 'thirty days of two agents, by project, with one model that has no price', home: writeTypicalUsage },
    { name: 'list-small', about: 'the same in the smallest window', size: [960, 600], home: writeTypicalUsage },
    { name: 'list-wide', about: 'the same in a wide window', size: [1728, 1000], home: writeTypicalUsage },
    { name: 'day-hover', about: 'the pointer on a day of the chart', home: writeTypicalUsage, pointer: true, go: async (page) => {
      await page.locator('[data-day]').nth(13).hover()
      await expect(page.locator('[data-slot="tooltip-content"]')).toBeVisible()
    } },
    { name: 'five-agents', about: 'five agents: three costs and "+N" in a row', home: writeTypicalUsage, core: fiveAgentsCore },
    { name: 'five-agents-small', about: 'the same in the smallest window: two costs and "+N"', size: [960, 600], home: writeTypicalUsage, core: fiveAgentsCore, go: (page) => page.locator('[data-usage]').last().scrollIntoViewIfNeeded() },
    { name: 'models', about: 'by model, the tokens in the chart', home: writeTypicalUsage, go: async (page) => {
      await page.getByRole('button', { name: 'Models' }).click()
      await page.getByRole('button', { name: /^Tokens/ }).click()
    } },
    { name: 'days-90', about: 'ninety days, by day', home: writeTypicalUsage, go: async (page) => {
      await page.getByRole('button', { name: 'Days', exact: true }).click()
      await page.getByRole('button', { name: '90 days' }).click()
    } },
    { name: 'edge', about: 'a long name, a very large and a very small cost, a project without a price, a log without a folder, a record without a time', home: writeEdgeUsage },
    { name: 'edge-small', about: 'the same in the smallest window', size: [960, 600], home: writeEdgeUsage },
    { name: 'empty', about: 'the agents have no logs', home: clearLogs },
    { name: 'no-match', about: 'a filter that matches nothing', home: writeTypicalUsage, go: (page) => page.getByRole('textbox', { name: 'Filter projects' }).fill('zzz') },
    { name: 'first-read', about: 'the first read of the logs, a fifth of the way', home: writeTypicalUsage, core: slowScanCore('/nonexistent/go'), go: (page) => expect(page.getByRole('progressbar')).toBeVisible() },
    { name: 'core-failed', about: 'the core does not start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.locator('main h1')).toHaveText('Usage could not be read', { timeout: 30_000 }) },
  ],
}
