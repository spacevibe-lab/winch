import { FolderGit2, Globe, Puzzle, type LucideIcon } from 'lucide-react'
import { cn } from 'cn'
import type { Source } from './item-rows'

export const SOURCES: Record<Source, { label: string; Icon: LucideIcon }> = {
  global: { label: 'Global', Icon: Globe },
  project: { label: 'Projects', Icon: FolderGit2 },
  plugin: { label: 'Plugins', Icon: Puzzle },
}

// One icon per place an item comes from, the same in the menu and on a row, and always beside its word (LB4).
export function SourceIcon({ source, className }: { source: Source; className?: string }) {
  const { Icon } = SOURCES[source]
  return <Icon className={cn('shrink-0', className)} strokeWidth={1.75} aria-hidden />
}
