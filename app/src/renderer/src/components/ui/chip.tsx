import * as React from 'react'
import { cn } from 'cn'

// A filter chip: 28px, one of a row, pressed when its filter is on.
function Chip({ className, pressed = false, dot = false, count, children, ...props }: React.ComponentProps<'button'> & {
  pressed?: boolean
  dot?: boolean
  count?: number | string
}) {
  return (
    <button
      type="button"
      data-slot="chip"
      aria-pressed={pressed}
      className={cn(
        'flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 font-medium whitespace-nowrap text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-input aria-pressed:bg-muted aria-pressed:text-foreground [&_svg]:size-3',
        className,
      )}
      {...props}
    >
      {dot && <span className="size-1.5 rounded-full bg-warn" aria-hidden />}
      {children}
      {count !== undefined && <span className="tabular-nums">{count}</span>}
    </button>
  )
}

export { Chip }
