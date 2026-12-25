// A state of a page as the review sees it. Each one starts its own app on its own synthetic home.
import type { Locator, Page } from '@playwright/test'
import type { FixtureHome } from '../fixture'
import { activityStates } from './activity.states'
import { agentsStates } from './agents.states'
import { hooksStates } from './hooks.states'
import { inboxStates } from './inbox.states'
import { skillsStates, subagentsStates } from './items.states'
import { limitsStates } from './limits.states'
import { mcpStates } from './mcp.states'
import { rulesStates } from './rules.states'
import { settingsStates } from './settings.states'
import { storageStates } from './storage.states'
import { usageStates } from './usage.states'

export interface State {
  name: string
  about: string // what the reviewer is looking at
  size?: [number, number] // 1280 x 1024 unless given
  mock?: string // the mock file that draws this state, at the same size
  home?: (home: FixtureHome) => void | (() => void) // what it returns runs before the home is removed
  core?: string // a shell script that stands in for the core
  open?: false // the page never gets ready in this state
  go?: (page: Page) => Promise<void>
  pointer?: true // the state is about the pointer, so it stays where `go` left it
}
export interface PageStates {
  label: string // in the sidebar
  ready: (page: Page) => Promise<void>
  states: State[]
  moving: (page: Page) => Locator[] // changes with the date; covered in the approved pictures
}

export const PAGES: Record<string, PageStates> = { activity: activityStates, agents: agentsStates, skills: skillsStates, subagents: subagentsStates, hooks: hooksStates, inbox: inboxStates, limits: limitsStates, mcp: mcpStates, rules: rulesStates, settings: settingsStates, storage: storageStates, usage: usageStates }
