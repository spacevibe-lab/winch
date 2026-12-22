import type { ReactNode } from 'react'
import { ALL_PAGES, groupLabel, type PageKey } from '../pages'

// The 52px bar of every page: "<group> / <page>" and the page's own controls. The window drags from it.
export function PageHeader({ page, children }: { page: PageKey; children?: ReactNode }) {
  const group = groupLabel(page)
  return (
    <header className="flex h-13 flex-none items-center justify-between gap-3 border-b px-5" data-drag>
      <div className="flex shrink-0 items-center gap-2 font-medium">
        {group && (
          <>
            <span className="text-muted-foreground">{group}</span>
            <span className="text-muted-foreground" aria-hidden>
              /
            </span>
          </>
        )}
        <span data-slot="page-title">{ALL_PAGES.find((p) => p.key === page)?.label}</span>
      </div>
      {children && <div className="flex min-w-0 flex-1 items-center justify-end gap-2">{children}</div>}
    </header>
  )
}
