import { Ban, Check, MessageCircleQuestionMark, ShieldAlert } from 'lucide-react'
import { cn } from 'cn'
import type { Verdict } from '@shared/wire'

const ICONS = { allow: Check, ask: MessageCircleQuestionMark, deny: Ban, open: ShieldAlert }

// One icon per verdict, the same in the figures and on a row, and always beside its word (LB4). `open` is an allow of a
// whole tool with no prompt, the one that asks for a look.
export function VerdictIcon({ verdict, className }: { verdict: Verdict | 'open'; className?: string }) {
  const Icon = ICONS[verdict]
  return <Icon className={cn('size-3.5 shrink-0', verdict === 'open' && 'text-warn', className)} strokeWidth={1.75} aria-hidden />
}

// The verdict at the head of a row. An allow is the quiet one and a deny the solid one, so that what is blocked is found
// without reading. In tone, not in red: a deny is no error (PRODUCT.md).
export function VerdictTile({ verdict }: { verdict: Verdict | 'open' }) {
  return (
    <span className={cn('grid size-6 shrink-0 place-items-center rounded-md', verdict === 'deny' ? 'bg-foreground text-background' : verdict === 'ask' ? 'bg-tile text-foreground' : 'text-muted-foreground')}>
      <VerdictIcon verdict={verdict} />
    </span>
  )
}
