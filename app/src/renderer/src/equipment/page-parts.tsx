// What every equipment page says around its list: a title alone, what could not be read, and an empty filter.
import { Button } from '@/components/ui/button'
import { coreText } from '../core-text'
import type { Loadout } from '../loadout'
import { shortPath } from './item-rows'

export const dayText = (day: string) => new Date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

export function Note({ title, text, action }: { title: string; text?: string; action?: { label: string; run: () => void } }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <h1 className="text-xl font-medium">{title}</h1>
      {text && <p className="text-muted-foreground">{text}</p>}
      {action && (
        <Button variant="outline" className="mt-3" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  )
}

export const problemsOf = ({ rows, usage }: Loadout): string[] => [...(rows ? [...rows.problems, ...rows.extraProblems] : []), ...(usage?.problems ?? [])]

// The core's sentences hold absolute paths, so each path in one is shortened on its own.
export const sentence = (text: string, home: string | null) => coreText(text).replace(/\/[^\s,;:"']+/g, (path) => shortPath(path, home))

// Every file the core could not use.
export function Problems({ problems, home }: { problems: string[]; home: string | null }) {
  return (
    problems.length > 0 && (
      <ul className="flex max-h-32 flex-col gap-1 overflow-y-auto rounded-xl border bg-card px-4 py-3 text-xs text-muted-foreground" aria-label="Could not be read">
        {problems.map((p) => (
          <li key={p} className="flex gap-2 break-words">
            <span className="mt-1.25 size-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
            {sentence(p, home)}
          </li>
        ))}
      </ul>
    )
  )
}

// The lines above the list: a failed read, a failed scan, and every file the core could not use.
export function Notices({ loadout, problems, home }: { loadout: Loadout; problems: string[]; home: string | null }) {
  return (
    <>
      {loadout.loadError && (
        <div className="flex items-center gap-3">
          <p className="text-destructive-text">This list may be out of date. {loadout.loadError}</p>
          <Button variant="outline" onClick={() => void loadout.reload()}>
            Try Again
          </Button>
        </div>
      )}
      {loadout.scanError && !loadout.scanning && (
        <div className="flex items-center gap-3">
          <p className="text-destructive-text">{loadout.scanError}</p>
          <Button variant="outline" onClick={() => void loadout.rescan()}>
            Scan Again
          </Button>
        </div>
      )}
      <Problems problems={problems} home={home} />
    </>
  )
}

export function NoMatch({ noun, onClear }: { noun: string; onClear: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-xl border bg-card p-4">
      <p className="text-muted-foreground">No {noun} matches this filter.</p>
      <Button variant="outline" onClick={onClear}>
        Clear Filters
      </Button>
    </div>
  )
}
