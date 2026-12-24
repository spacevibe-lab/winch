// The two pages that share ItemPage differ only in these words. Each set follows its own approved mock (SB1, SA2).
import type { ItemKind } from '@shared/wire'
import type { PageKey } from '../pages'

export interface KindWords {
  page: PageKey
  one: string
  many: string
  column: string
  agentsColumn: { label: string; minWidth: number }
  plugin: (owner: string) => string // where a plugin's item comes from, on its row
  readOnly: (owner: 'plugin' | 'project') => string // the lock's hint
  empty: string
}

export const KIND_WORDS: Record<ItemKind, KindWords> = {
  skill: {
    page: 'skills',
    one: 'skill',
    many: 'skills',
    column: 'Skill',
    agentsColumn: { label: 'Pinned agents', minWidth: 84 },
    plugin: (owner) => owner,
    readOnly: (owner) => `Belongs to a ${owner}: no Copy or Remove`,
    empty: "Skills in your agents' skills folders show here.",
  },
  agent: {
    page: 'subagents',
    one: 'subagent',
    many: 'subagents',
    column: 'Subagent',
    agentsColumn: { label: 'Agents', minWidth: 56 },
    plugin: (owner) => `${owner} plugin`,
    readOnly: (owner) => `Belongs to a ${owner}: no Copy or Remove`,
    empty: "Subagents in your agents' agents folders show here.",
  },
}
