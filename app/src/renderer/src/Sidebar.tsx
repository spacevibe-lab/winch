import { Terminal } from 'lucide-react'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { NAV_GROUPS, SETTINGS_PAGE, type PageDef, type PageKey } from './pages'

function NavItem({ page, active, onSelect }: { page: PageDef; active: boolean; onSelect: (key: PageKey) => void }) {
  const Icon = page.icon
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={active} aria-current={active ? 'page' : undefined} onClick={() => onSelect(page.key)}>
        <Icon strokeWidth={1.75} />
        <span>{page.label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

// The window's sidebar: traffic-light row, brand row, pages grouped by job, Settings pinned to the bottom.
export function AppSidebar({ active, onSelect }: { active: PageKey; onSelect: (key: PageKey) => void }) {
  return (
    <Sidebar collapsible="none" className="gap-3 border-r border-sidebar-border p-3">
      <SidebarHeader className="gap-0 p-0">
        <div className="h-7" data-drag />
        <div className="flex items-center gap-2 px-2 pt-1">
          <span className="grid size-7 place-items-center rounded-lg border bg-card text-foreground">
            <Terminal className="size-4" strokeWidth={1.75} aria-hidden />
          </span>
          <span className="font-medium text-foreground">Winch</span>
        </div>
      </SidebarHeader>
      <SidebarContent className="gap-4 pt-1">
        {NAV_GROUPS.map((group) => (
          <SidebarGroup key={group.label ?? 'top'}>
            {group.label && <SidebarGroupLabel>{group.label}</SidebarGroupLabel>}
            <SidebarMenu>
              {group.pages.map((p) => (
                <NavItem key={p.key} page={p} active={active === p.key} onSelect={onSelect} />
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-0 pt-3">
        <SidebarMenu>
          <NavItem page={SETTINGS_PAGE} active={active === 'settings'} onSelect={onSelect} />
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
