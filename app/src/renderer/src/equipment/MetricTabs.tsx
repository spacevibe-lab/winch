import type { ReactNode } from 'react'
import { cn } from 'cn'

export interface Metric {
  key: string
  icon?: ReactNode
  label: string
  short?: string // the label where the strip is narrow and the icon says the rest
  value: number | null // the rows a click lists; null when it is not known
  text?: string // written instead of the value, where the figure is not that count, such as a size or a share
  hint?: string
}

// The page's figures and its main filter in one strip (LB4): each figure is the number of rows a click on it lists, and the
// line under it says which list is shown.
export function MetricTabs({ metrics, selected, onSelect }: { metrics: Metric[]; selected: string; onSelect: (key: string) => void }) {
  return (
    <div className="@container/metrics">
      <div className="flex divide-x overflow-hidden rounded-xl border bg-card" role="group" aria-label="Summary">
        {metrics.map(({ key, icon, label, short, value, text, hint }) => (
          <button
            key={key}
            type="button"
            aria-pressed={selected === key}
            aria-label={`${label}: ${text ?? value ?? 'not known'}${hint ? `, ${hint}` : ''}`}
            title={short && label}
            disabled={!value && selected !== key}
            className="relative flex min-w-0 flex-1 flex-col gap-1.5 px-4 py-3 text-left transition-colors duration-75 outline-none after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset enabled:hover:bg-raised aria-pressed:bg-raised aria-pressed:after:bg-foreground"
            onClick={() => onSelect(key)}
          >
            <span className="flex w-full items-center gap-1.5 text-xs text-muted-foreground">
              {icon}
              <span className={cn('truncate', short && 'hidden @[760px]/metrics:inline')}>{label}</span>
              {short && <span className="truncate @[760px]/metrics:hidden">{short}</span>}
            </span>
            <span className="flex w-full items-baseline gap-2">
              <span className={cn('text-xl font-medium tabular-nums', !value && 'text-muted-foreground')}>{text ?? value ?? '?'}</span>
              {hint && <span className="hidden truncate text-xs text-muted-foreground @[760px]/metrics:inline">{hint}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
