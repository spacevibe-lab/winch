import { useEffect, useState } from 'react'
import type { CoreFailure, CoreIdentity } from '@shared/methods'
import { SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ALL_PAGES, groupLabel, type PageKey } from './pages'
import { AppSidebar } from './Sidebar'

type CoreState = { kind: 'starting' } | { kind: 'ready'; identity: CoreIdentity } | { kind: 'failed'; message: string }

export function App() {
  const [page, setPage] = useState<PageKey>('skills')
  const [core, setCore] = useState<CoreState>({ kind: 'starting' })

  useEffect(() => {
    window.winch.identity().then(
      (identity) => setCore({ kind: 'ready', identity }),
      (failure: CoreFailure) => setCore({ kind: 'failed', message: failure.message }),
    )
  }, [])

  // ⌘1…⌘9 open the pages in sidebar order.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.metaKey || event.altKey || event.ctrlKey) return
      const n = Number(event.key)
      if (n >= 1 && n <= 9 && ALL_PAGES[n - 1]) {
        event.preventDefault()
        setPage(ALL_PAGES[n - 1].key)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const current = ALL_PAGES.find((p) => p.key === page) ?? ALL_PAGES[0]
  const group = groupLabel(page)
  return (
    <TooltipProvider>
      <SidebarProvider className="h-full min-h-0">
        <AppSidebar active={page} onSelect={setPage} />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-13 flex-none items-center gap-2 border-b px-5 font-medium" data-drag>
            {group && (
              <>
                <span className="text-muted-foreground">{group}</span>
                <span className="text-muted-foreground" aria-hidden>
                  /
                </span>
              </>
            )}
            <span data-slot="page-title">{current.label}</span>
          </header>
          <main className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-8" data-page={page} data-core={core.kind}>
            <h1 className="text-xl font-medium tracking-[-0.01em]">{current.label} is not built yet</h1>
            <p className="mt-1 text-muted-foreground">
              {core.kind === 'starting' && 'Starting the engine…'}
              {core.kind === 'ready' && `Engine ${core.identity.core.version} is running.`}
              {core.kind === 'failed' && core.message}
            </p>
          </main>
        </div>
      </SidebarProvider>
      <Toaster />
    </TooltipProvider>
  )
}
