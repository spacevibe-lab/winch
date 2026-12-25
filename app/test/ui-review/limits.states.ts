// The Limits page (LM1) in every state a person can meet.
import { expect } from '@playwright/test'
import { writeEdgeLimits, writeTypicalLimits } from '../limits-home'
import type { PageStates } from './states'

export const limitsStates: PageStates = {
  label: 'Limits',
  ready: async (page) => {
    await expect(page.locator('main h1')).toBeVisible()
    await expect(page.locator('main h1')).not.toHaveText('Reading limits…')
  },
  moving: (page) => [page.locator('main')],
  states: [
    { name: 'list', about: 'five windows of two agents, one used faster than time', home: writeTypicalLimits },
    { name: 'list-small', about: 'the same in the smallest window', size: [960, 600], home: writeTypicalLimits },
    { name: 'list-wide', about: 'the same in a wide window', size: [1728, 1000], home: writeTypicalLimits },
    { name: 'edge', about: 'a passed reset, 4% left, over the limit, a countdown and a reading of 9 hours ago', home: writeEdgeLimits },
    { name: 'no-reading', about: 'no agent has recorded a limit' },
    { name: 'meter-hover', about: 'the pointer on a bar', home: writeTypicalLimits, pointer: true, go: (page) => page.getByRole('meter', { name: 'Weekly, Opus' }).hover() },
    { name: 'filtered', about: 'only the windows used faster than time', home: writeTypicalLimits, go: (page) => page.getByRole('button', { name: /^Faster than time/ }).click() },
    { name: 'core-failed', about: 'the core does not start', core: '#!/bin/sh\nexit 1\n', open: false, go: (page) => expect(page.locator('main h1')).toHaveText('Limits could not be read', { timeout: 30_000 }) },
  ],
}
