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
