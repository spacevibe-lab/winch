import type { JournalEntryRef } from '@shared/wire'
import { shortSpan } from '../activity/activity-rows'
import { coreText } from '../core-text'

export type ChangeKind = 'added' | 'removed' | 'changed' | 'moved' | 'other'
export interface ChangeRow {
  entry: JournalEntryRef
  kind: ChangeKind
  text: string
  age: string
  undone: boolean
  asks: boolean // its Undo takes away what was added as it is now; the core checks every other change for later edits
}

const KINDS: [RegExp, ChangeKind][] = [
  [/^(Added|Enabled) /, 'added'],
  [/^(Removed|Disabled) /, 'removed'],
  [/^(Changed|Set) /, 'changed'],
  [/^Moved /, 'moved'],
]

// The journal's own labels, in the words of the screen, newest first as the core lists them.
export function changeRows(entries: JournalEntryRef[], now: Date): ChangeRow[] {
  return entries.map((entry) => {
    const text = coreText(entry.label).replace(/^(Enable|Disable) /, '$1d ') // the status-line labels name the act
    return {
      entry: { ...entry, label: text },
      kind: KINDS.find(([start]) => start.test(text))?.[1] ?? 'other',
      text,
      age: shortSpan(now.getTime() - Date.parse(entry.at)),
      undone: entry.undone,
      asks: /^Added (skill |subagent |\w+ hook to )/.test(text),
    }
  })
}

// How the core quotes a word for the shell (core/internal/statusline/quote.go).
export const shellQuote = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`

// The install keeps the helper in Winch's own folder. The person runs this; Winch only copies it (RD24, S-R4).
export const removeCommand = (dataDir: string): string => `${shellQuote(`${dataDir}/bin/winch`)} statusline uninstall`

// Seconds since 1970, the one place the core does not send ISO text.
export const readingAge = (at: number, now: Date): string => shortSpan(now.getTime() - at * 1000)
