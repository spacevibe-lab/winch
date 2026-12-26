import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { LITERAL } from './cells'

export const readOnlyText = (readOnly: 'plugin' | 'project' | null, why: string) =>
  readOnly ? `Read-only: it belongs to a ${readOnly}.` : `Cannot be removed: ${why}`

// The selected row's panel: docked on the right of a wide page, laid over the list on a narrow one.
export function PanelFrame({ name, mono = false, removeBlocked, busy, writing = busy, onClose, onRemove, children }: {
  name: string
  mono?: boolean // the name is a file or a command
  removeBlocked?: string | null // the sentence that says why Remove is not offered; null when it is
  busy: boolean // the controls are off
  writing?: boolean // they are off for a write, not only while the list is read again
  onClose: () => void
  onRemove?: () => void // nothing here can be removed without it, so there is no footer
  children: ReactNode
}) {
  const panel = useRef<HTMLElement>(null)
  // A write disables or removes the button that had the focus; keep the focus in the panel so Escape still closes it.
  // A button that was turned off loses the focus only when the browser next draws a frame, which can be after a quick write
  // has ended: the panel takes it before that frame, so where the focus ends does not depend on it.
  useLayoutEffect(() => {
    const at = document.activeElement
    if (at?.matches(':disabled') ? writing && panel.current?.contains(at) : !busy && at === document.body) panel.current?.focus({ preventScroll: true })
  }, [busy, writing])
  // A toast that closes takes the focus with it, to the page itself; Escape has to work from there too.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && document.activeElement === document.body && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      aria-label={name}
      className="absolute inset-y-0 right-0 z-30 flex w-full max-w-90 flex-col border-l bg-background outline-none @[920px]:static @[920px]:z-auto @[920px]:w-90 @[920px]:shrink-0"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b pr-3 pl-5">
        <h2 className={cn('truncate', mono ? cn(LITERAL, 'font-mono font-medium') : 'text-lg font-medium')} title={name}>{name}</h2>
        <Button variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X className="size-3.5" strokeWidth={1.75} />
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5">{children}</div>
      {onRemove && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-t px-5 py-3">
          <span className="text-xs text-muted-foreground">{removeBlocked ?? 'You can undo this.'}</span>
          {!removeBlocked && (
            <Button variant="outline" disabled={busy} onClick={onRemove}>
              Remove…
            </Button>
          )}
        </div>
      )}
    </aside>
  )
}
