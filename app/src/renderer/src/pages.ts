import {
  Activity,
  Bot,
  ChartColumn,
  Gauge,
  HardDrive,
  Inbox,
  Plug,
  Scale,
  Settings,
  Terminal,
  Webhook,
  Zap,
  type LucideIcon,
} from 'lucide-react'

// The sidebar's pages, grouped by job (SF1); ⌘1…⌘9 follow this order.
export type PageKey =
  | 'inbox'
  | 'hooks'
  | 'rules'
  | 'mcp'
  | 'skills'
  | 'subagents'
  | 'limits'
  | 'usage'
  | 'activity'
  | 'storage'
  | 'agents'
  | 'settings'

export interface PageDef {
  key: PageKey
  label: string
  icon: LucideIcon
}

export const NAV_GROUPS: { label: string | null; pages: PageDef[] }[] = [
  { label: null, pages: [{ key: 'inbox', label: 'Inbox', icon: Inbox }] },
  {
    label: 'Control',
    pages: [
      { key: 'hooks', label: 'Hooks', icon: Webhook },
      { key: 'rules', label: 'Rules', icon: Scale },
      { key: 'mcp', label: 'MCP servers', icon: Plug },
    ],
  },
  {
    label: 'Balance',
    pages: [
      { key: 'skills', label: 'Skills', icon: Zap },
      { key: 'subagents', label: 'Subagents', icon: Bot },
    ],
  },
  {
    label: 'Watch',
    pages: [
      { key: 'limits', label: 'Limits', icon: Gauge },
      { key: 'usage', label: 'Usage', icon: ChartColumn },
      { key: 'activity', label: 'Activity', icon: Activity },
    ],
  },
  { label: 'Clean up', pages: [{ key: 'storage', label: 'Storage', icon: HardDrive }] },
  { label: 'Setup', pages: [{ key: 'agents', label: 'Agents', icon: Terminal }] },
]

export const SETTINGS_PAGE: PageDef = { key: 'settings', label: 'Settings', icon: Settings }

export const ALL_PAGES: PageDef[] = [...NAV_GROUPS.flatMap((g) => g.pages), SETTINGS_PAGE]

export function groupLabel(key: PageKey): string | null {
  return NAV_GROUPS.find((g) => g.pages.some((p) => p.key === key))?.label ?? null
}
