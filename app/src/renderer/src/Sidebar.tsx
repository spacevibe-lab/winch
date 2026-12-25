import { Terminal } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import type { LoadoutState } from './loadout'
import { NAV_GROUPS, SETTINGS_PAGE, type PageDef, type PageKey } from './pages'

function NavItem({ page, active, count = 0, onSelect }: { page: PageDef; active: boolean; count?: number; onSelect: (key: PageKey) => void }) {
  const Icon = page.icon
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={active} aria-current={active ? 'page' : undefined} onClick={() => onSelect(page.key)}>
        <Icon strokeWidth={1.75} />
        <span>{page.label}</span>
      </SidebarMenuButton>
      {count > 0 && <SidebarMenuBadge className="text-muted-foreground">{count}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )
}

type Scan = Pick<LoadoutState, 'scannedAt' | 'scanning' | 'scanError'>

function scanText({ scannedAt, scanning, scanError }: Scan, now: Date): string {
  if (scanning) return 'Scanning logs…'
  if (scanError) return 'Logs could not be scanned'
  if (scannedAt === null) return 'Logs not scanned yet'
  const minutes = Math.floor((now.getTime() - scannedAt) / 60_000)
  if (minutes < 1) return 'Logs scanned just now'
  return minutes < 60 ? `Logs scanned ${minutes} min ago` : `Logs scanned ${Math.floor(minutes / 60)} h ago`
}

// The window's sidebar: traffic-light row, brand row, pages grouped by job, Settings pinned to the bottom.
export function AppSidebar({ active, onSelect, scan, findings, now }: {
  active: PageKey
  onSelect: (key: PageKey) => void
  scan: Scan
  findings: number // the open ones of the Inbox
  now: Date
}) {
  return (
    <Sidebar collapsible="none" className="gap-3 short:gap-1 border-r border-sidebar-border p-3">
      <SidebarHeader className="gap-0 p-0">
        <div className="h-7" data-drag />
        <div className="flex items-center gap-2 px-2 pt-1">
          <span className="grid size-7 place-items-center rounded-lg border bg-card text-foreground">
            <Terminal className="size-4" strokeWidth={1.75} aria-hidden />
          </span>
          <span className="font-medium text-foreground">Winch</span>
        </div>
      </SidebarHeader>
      <SidebarContent className="gap-4 pt-1 short:gap-2 short:pt-0 short:[&_[data-slot=sidebar-group-label]]:pb-0 short:[&_[data-slot=sidebar-menu-button]]:h-7">
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label ?? 'top'}>
            {group.label && <SidebarGroupLabel>{group.label}</SidebarGroupLabel>}
            <SidebarMenu>
              {group.pages.map((p) => (
                <NavItem key={p.key} page={p} active={active === p.key} count={p.key === 'inbox' ? findings : 0} onSelect={onSelect} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-0 pt-3">
        <SidebarMenu>
          <NavItem page={SETTINGS_PAGE} active={active === 'settings'} onSelect={onSelect} />
        </SidebarMenu>
        <div className="px-2 text-xs text-muted-foreground">{scanText(scan, now)}</div>
      </SidebarFooter>
    </Sidebar>
  )
}
