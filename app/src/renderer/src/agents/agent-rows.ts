// What the Agents page lists: every agent the core reads, with the counts its own pages show (LB7).
import type { ItemKind, LoadoutRows, RegistryAgent, UsageResult } from '@shared/wire'
import { agentsOnMac, buildItemRows, holds } from '../equipment/item-rows'
import { buildHookRows, hookAgents } from '../hooks/hook-rows'

export type FigureKey = 'skills' | 'subagents' | 'hooks' | 'activity'
export interface Figure {
  value: number | null // null when nothing can be said yet, or at all
  partial: boolean // some of the agent's files could not be read, so there can be more
  why: string | null // why there is no value
}
export interface AgentRow {
  agent: RegistryAgent
  path: string | null
  onMac: boolean
  figures: Record<FigureKey, Figure>
}

const known = (count: number, unread: boolean): Figure =>
  count === 0 && unread ? { value: null, partial: true, why: 'Not known: some files could not be read' } : { value: count, partial: unread, why: null }

// The rest of the ten agents Winch is built for (MC4), in the order of their waves (MC20). The core reads none of them and does not look for them.
export const LATER = ['Copilot CLI', 'OpenCode', 'Qwen Code', 'Droid', 'Cursor CLI', 'Goose', 'Cline CLI', 'Antigravity CLI']

export function agentRows(rows: LoadoutRows, registry: RegistryAgent[], usage: UsageResult | null, scanning: boolean): AgentRow[] {
  const items = { skill: buildItemRows(rows, registry, 'skill'), agent: buildItemRows(rows, registry, 'agent') }
  const hooks = buildHookRows(rows, registry)
  const present = new Set([...agentsOnMac(rows, registry, 'skill'), ...agentsOnMac(rows, registry, 'agent'), ...hookAgents(rows, registry)].map((a) => a.id))
  return registry.map((agent) => {
    const unread = rows.unreadable?.[agent.id] ?? []
    const count = (kind: ItemKind | 'hook', list: { slots: { agent: RegistryAgent; state: Parameters<typeof holds>[0]['state'] }[] }[]): Figure =>
      agent.supports[kind]
        ? known(list.filter((row) => row.slots.some((slot) => slot.agent.id === agent.id && holds(slot))).length, unread.includes(kind))
        : { value: null, partial: false, why: `${agent.name} has none` }
    // The scan takes a log folder it cannot read for an empty one, so no log at all in a folder partly closed is not a zero.
    const sessions = usage?.sessions[agent.id]
    const noLogs = usage?.windows[agent.id]?.files === 0 && unread.length > 0
    return {
      agent,
      path: rows.roots[agent.id] ?? null,
      onMac: present.has(agent.id) || unread.length > 0, // a folder that cannot be read is there
      figures: {
        skills: count('skill', items.skill),
        subagents: count('agent', items.agent),
        hooks: count('hook', hooks),
        activity:
          sessions === undefined
            ? { value: null, partial: false, why: scanning ? 'Scanning the session logs' : 'The session logs were not scanned' }
            : known(noLogs ? 0 : sessions, noLogs),
      },
    }
  })
}
