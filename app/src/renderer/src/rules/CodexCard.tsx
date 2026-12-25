import { Lock } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import type { CodexPermissions } from '@shared/wire'
import { codexFacts } from './rule-rows'

// Codex has settings and command rules, not a list Winch can edit: a read-only summary (RL1).
export function CodexCard({ codex, path, short }: { codex: CodexPermissions; path: string; short: (text: string) => string }) {
  return (
    <section aria-label="Codex" className="mt-1 flex flex-col gap-3 rounded-xl border bg-card px-4 py-3">
      <div className="flex items-center gap-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-tile">
          <AgentMark id="codex" name="Codex" />
        </span>
        <h2 className="text-lg font-medium">Codex</h2>
        <span className="min-w-0 truncate text-xs text-muted-foreground">{short(path)} · read-only summary</span>
        <Lock className="ml-auto size-3 shrink-0 text-muted-foreground" strokeWidth={1.75} role="img" aria-label="Read-only" />
      </div>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {codexFacts(codex).map(({ label, value, open }) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-2xs font-medium text-muted-foreground">{label}</dt>
            <dd className={cn('font-mono text-xs wrap-anywhere', open && 'text-warn-text')}>{value}</dd>
          </div>
        ))}
      </dl>
      {codex.unrestricted && <p className="text-xs text-warn-text">Codex runs commands with no sandbox.</p>}
      {codex.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground" aria-label="Codex settings Winch could not use">
          {codex.warnings.map((w) => (
            <li key={w} className="flex gap-2 wrap-anywhere">
              <span className="mt-1.25 size-1.5 shrink-0 rounded-full bg-warn" aria-hidden />
              {short(w)}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        {!codex.present && !codex.notReadable && 'There is no config.toml, so Codex uses its own defaults. '}
        No rule list to show: Winch reads these settings and counts command rules, never their patterns.
      </p>
    </section>
  )
}
