import * as React from 'react'
import { ChevronDown } from 'lucide-react'
import { cn } from 'cn'

// A filter chip: 28px, one of a row, pressed when its filter is on. Its count is a quiet badge, so the name reads first;
// `menu` draws the chevron, which turns while the menu is open. `size="lg"` is 36px, to stand beside a field over a list.
function Chip({ className, pressed = false, dot = false, menu = false, size, count, children, ...props }: React.ComponentProps<'button'> & {
  pressed?: boolean
  dot?: boolean
  menu?: boolean
  size?: 'lg'
  count?: number | string
}) {
  return (
    <button
      type="button"
      data-slot="chip"
      aria-pressed={pressed}
      className={cn(
        'flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 font-medium whitespace-nowrap text-muted-foreground transition-colors duration-75 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-input aria-pressed:bg-muted aria-pressed:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground [&_svg]:size-3',
        size === 'lg' && 'h-9 px-3',
        className,
      )}
      {...props}
    >
      {dot && <span className="size-1.5 rounded-full bg-warn" aria-hidden />}
      {children}
      {count !== undefined && <span className="-mr-1 grid h-4 min-w-4 place-items-center rounded-full bg-tile px-1 text-2xs tabular-nums">{count}</span>}
      {menu && <ChevronDown className="ml-0.5 transition-transform duration-100 in-aria-expanded:rotate-180" strokeWidth={1.75} aria-hidden />}
    </button>
  )
}

export { Chip }
