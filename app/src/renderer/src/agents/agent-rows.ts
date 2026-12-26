// What the Agents page lists: every agent the core reads, with the counts its own pages show (LB7).
import type { FoundAgent, ItemKind, RegistryAgent, UsageResult } from '@shared/wire'
import { agentsOnMac, buildItemRows, holds } from '../equipment/item-rows'
import { buildHookRows, hookAgents } from '../hooks/hook-rows'
import type { Rows } from '../switched-off'

export type FigureKey = 'skills' | 'subagents' | 'hooks' | 'activity'
export interface Figure {
  value: number | null // null when nothing can be said yet, or at all
  partial: boolean // some of the agent's files could not be read, so there can be more
  why: string | null // why there is no value
}
// Where the page lists an agent. `folder` is one with settings on this Mac and no program found: it can be left over from
// an agent that was removed, or belong to one installed where the core does not look. `command` is a command of its name
// that an unrelated tool has too, with no settings beside it.
export type Place = 'here' | 'folder' | 'command' | 'absent'
export interface AgentRow {
  agent: RegistryAgent
  path: string | null
  place: Place
  figures: Record<FigureKey, Figure>
}

const known = (count: number, unread: boolean): Figure =>
  count === 0 && unread ? { value: null, partial: true, why: 'Not known: some files could not be read' } : { value: count, partial: unread, why: null }

const PLACES: Record<FoundAgent['state'], Place> = { program: 'here', folderOnly: 'folder', commandOnly: 'command', absent: 'absent' }

// The agents Winch is built for (MC4) whose files the core does not read yet.
export const notRead = (found: FoundAgent[], registry: RegistryAgent[]) =>
  found.filter((f) => !registry.some((agent) => agent.id === f.id)).map((f) => ({ id: f.id, name: f.name, path: f.program ?? f.folder ?? null, place: PLACES[f.state] }))

export function agentRows(rows: Rows, registry: RegistryAgent[], found: FoundAgent[], usage: UsageResult | null, scanning: boolean): AgentRow[] {
  const items = { skill: buildItemRows(rows, registry, 'skill'), agent: buildItemRows(rows, registry, 'agent') }
  const hooks = buildHookRows(rows, registry)
  const present = new Set([...agentsOnMac(rows, registry, 'skill'), ...agentsOnMac(rows, registry, 'agent'), ...hookAgents(rows, registry)].map((a) => a.id))
  return registry.map((agent) => {
    const unread = rows.unreadable?.[agent.id] ?? []
    const place = PLACES[found.find((f) => f.id === agent.id)?.state ?? 'absent']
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
      // Files that were read, or could not be, are there.
      place: place === 'absent' && (present.has(agent.id) || unread.length > 0) ? 'folder' : place,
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

export interface ListedAgent extends Omit<AgentRow, 'figures'> {
  figures: AgentRow['figures'] | null // null for one that is turned off: its figures would count what no page shows
}
// Every agent the core reads, in one order, so that a row keeps its place when its switch is used.
export function withOff(rows: Rows, registry: RegistryAgent[], off: RegistryAgent[], found: FoundAgent[], usage: UsageResult | null, scanning: boolean): ListedAgent[] {
  const place = (r: ListedAgent) => found.findIndex((f) => f.id === r.agent.id)
  const hidden = agentRows({ ...rows, off: [] }, off, found, null, false).map((r) => ({ ...r, figures: null }))
  return [...agentRows(rows, registry, found, usage, scanning), ...hidden].sort((a, b) => place(a) - place(b))
}
