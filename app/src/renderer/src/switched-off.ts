// Hides the agents a person turned off (MC3): what the core answered, without them, for every page but Agents. The core
// goes on reading their files, because a removal has to know every agent that reads a file. Pure.
import type { ActivityReport, CleanScan, LimitsEntry, LoadoutRows, McpAgent, McpCell, McpRows, McpServer, RegistryAgent, UsageResult } from '../../shared/wire'

// The rows keep every item, hook and folder. `off` says whose to leave out: buildItemRows and buildHookRows do, and still
// say what a write would do to an agent that is off.
export interface Rows extends LoadoutRows {
  off?: RegistryAgent[]
}

const without = <T>(record: Record<string, T>, off: string[]) => Object.fromEntries(Object.entries(record).filter(([id]) => !off.includes(id)))
export const idsOf = (agents: RegistryAgent[] = []) => agents.map((a) => a.id)

// A sentence of the core begins with the path it is about. One about an agent's own folder, or the `.claude.json` beside it, is
// only for that agent; any other stays, because hiding it could hide a problem of an agent that is on.
const others = (problems: string[], roots: Record<string, string>, off: string[]) =>
  problems.filter((p) => !off.some((id) => roots[id] && (p.startsWith(`${roots[id]}/`) || p.startsWith(`${roots[id]} `) || p.startsWith(`${roots[id]}.json `))))

export function rowsWithout(rows: LoadoutRows, off: RegistryAgent[]): Rows {
  if (off.length === 0) return rows
  const ids = idsOf(off)
  return {
    ...rows,
    off,
    events: without(rows.events, ids),
    unreadable: rows.unreadable && without(rows.unreadable, ids),
    problems: others(rows.problems, rows.roots, ids),
    extraProblems: others(rows.extraProblems, rows.roots, ids),
  }
}

export function usageWithout(usage: UsageResult, off: string[], roots: Record<string, string>): UsageResult {
  if (off.length === 0) return usage
  return {
    sessions: without(usage.sessions, off),
    windows: without(usage.windows, off),
    problems: usage.problems && others(usage.problems, roots, off),
    unreadable: usage.unreadable?.filter((id) => !off.includes(id)),
  }
}

export const limitsWithout = (limits: LimitsEntry[], off: string[]) => limits.filter((l) => !off.includes(l.cli))

export const activityWithout = (report: ActivityReport, off: string[]): ActivityReport => ({
  ...report,
  sessions: report.sessions.filter((s) => !off.includes(s.cli)),
  failures: report.failures.filter((f) => !off.includes(f.cli)),
  unmeasurable: report.unmeasurable.filter((u) => !off.includes(u.cli)),
})

// `interrupted` stays: those files belong to no agent until they are back.
export const storageWithout = (scan: CleanScan, off: string[], roots: Record<string, string>): CleanScan => ({
  ...scan,
  clis: scan.clis.filter((c) => !off.includes(c.cli)),
  problems: scan.problems && others(scan.problems, roots, off),
})

const HIDDEN: McpCell = { state: 'missing', removable: false, switchable: false }

// `offHas`: an agent that is off has the server too, with the same settings or with others. `offKeep` names those whose file
// holds it: a removal on the page leaves it there, and the core has to be told so.
export interface ShownServer extends McpServer {
  offHas?: 'same' | 'other'
  offKeep?: string[]
}
export interface ShownMcp extends McpRows {
  servers: ShownServer[]
}

// The rules that let a server run without asking are Claude Code's.
export function mcpWithout(data: McpRows, off: string[], roots: Record<string, string>): ShownMcp {
  if (off.length === 0) return data
  const [claude, codex] = [off.includes('claude'), off.includes('codex')]
  return {
    ...data,
    agents: data.agents.filter((id) => !off.includes(id)),
    claudeRead: claude || data.claudeRead,
    codexRead: codex || data.codexRead,
    rulesRead: claude || data.rulesRead,
    problems: others(data.problems, roots, off),
    servers: data.servers.flatMap((server) => {
      const cells = { claude: claude ? HIDDEN : server.cells.claude, codex: codex ? HIDDEN : server.cells.codex }
      // `unknown` too: a server is only listed with it because the other agent has it.
      const has = (c: McpCell) => !['missing', 'notRead', 'unknown'].includes(c.state)
      if (!Object.values(cells).some(has)) return []
      const offHas = off.some((id) => id in server.cells && has(server.cells[id as McpAgent])) ? (server.differs ? 'other' : 'same') : undefined
      const offKeep = off.filter((id) => server.cells[id as McpAgent]?.definition)
      return [{ ...server, cells, differs: false, offHas, offKeep, ...(claude && { rules: [], runsWithoutAsking: [] }) }]
    }),
  }
}
