import { useState, type ReactNode } from 'react'
import { Activity, Bot, Check, ChevronDown, ChevronRight, Clock, FileX, Gauge, HardDrive, MessageCircleQuestion, Scale, ShieldAlert, Trash2, TriangleAlert, Undo2, Webhook, Zap, type LucideIcon } from 'lucide-react'
import { cn } from 'cn'
import { AgentMark } from '@/components/agent-mark'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { GROUP_TITLE, ROW, Short } from '../equipment/cells'
import { SourceIcon } from '../equipment/SourceIcon'
import { canRemoveHook } from '../hooks/hook-rows'
import { JOBS, saidName, type Finding, type FindingKind } from './inbox-rows'

const AGENT = 'hidden w-16 shrink-0 @[520px]/list:flex'
const STATE = 'w-22 shrink-0'
const WHERE = 'hidden w-52 shrink-0 @[760px]/list:flex'
const ACTS = 'w-20 shrink-0'

const KIND_ICON: Record<FindingKind, LucideIcon> = { hook: Webhook, rule: Scale, skill: Zap, agent: Bot, session: Activity, limit: Gauge, storage: HardDrive }
const STATE_ICON: Record<Exclude<Finding['state']['icon'], 'count'>, LucideIcon> = { missing: FileX, errors: TriangleAlert, open: ShieldAlert, waiting: MessageCircleQuestion, limit: Gauge, never: Clock, size: HardDrive }
const TONE = { warn: 'text-warn', bad: 'text-destructive' }

// Shown under the pointer and on keyboard focus; it stands above the button that covers the row.
function Act({ label, hint, icon, busy, onClick }: { label: string; hint: string; icon: ReactNode; busy: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            // Not `disabled`: such a button lets the click through to the row, and gives up the focus.
            aria-disabled={busy}
            aria-label={label}
            className="relative z-10 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 aria-disabled:cursor-default aria-disabled:bg-transparent aria-disabled:text-muted-foreground/50 [&_svg]:size-3.5 [&_svg]:stroke-[1.75]"
            onClick={(e) => !busy && e.detail < 2 && onClick()}
          />
        }
      >
        {icon}
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

function Agents({ finding, agentName }: { finding: Finding; agentName: (id: string) => string }) {
  return finding.agents.map(({ id, missing }) => {
    const name = `${agentName(id)}${missing ? ': missing' : ''}`
    return (
      <span key={id} role="img" aria-label={name} title={name} className={cn('grid size-6 shrink-0 place-items-center rounded-md', missing ? 'border border-dashed border-tile-line text-muted-foreground/60' : 'bg-tile text-foreground')}>
        <AgentMark id={id} name={agentName(id)} plain={missing} />
      </span>
    )
  })
}

interface RowProps {
  kept: boolean // the list of kept findings
  agentName: (id: string) => string
  busy: boolean
  canKeep: boolean
  tied: (finding: Finding) => boolean // kept with its whole script, so not to be freed alone
  short: (text: string) => string
  onOpen: (finding: Finding) => void
  onKeep: (finding: Finding) => void // or stop keeping it
  onRemove: (finding: Finding) => void
}

// `member`: a hook in the opened row of its missing script, which says once what is wrong with all of them.
function Row({ finding: f, member = false, open = false, onToggle, ...rest }: RowProps & { finding: Finding; member?: boolean; open?: boolean; onToggle?: () => void }) {
  const { kept, agentName, busy, canKeep, tied, short, onOpen, onKeep, onRemove } = rest
  const Kind = KIND_ICON[f.kind]
  const State = f.state.icon === 'count' ? Kind : STATE_ICON[f.state.icon]
  const said = member ? `${saidName(f)} on ${f.name}` : f.name
  return (
    <li data-finding={f.id}>
      <div className={cn(ROW, member && 'h-12')}>
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <span className={cn('grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground', !member && 'bg-tile')} aria-hidden>
            {!member && <Kind className="size-4" strokeWidth={1.75} />}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="flex min-w-0 items-center gap-2">
              {/* The whole row is this button's, so that a click anywhere on it opens the finding's page, or the hooks of a script. */}
              <button
                type="button"
                data-open
                aria-expanded={f.members && open}
                title={f.name}
                className={cn('truncate text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset', f.mono ? 'font-mono text-xs' : 'font-medium')}
                onClick={(e) => e.detail < 2 && (f.members ? onToggle?.() : onOpen(f))} // the second click of a double click on Keep can land on the next row
              >
                {f.name}
              </button>
              {f.tag && (
                <span className="flex h-5 max-w-1/2 shrink-0 items-center rounded-sm border border-input px-1.5 font-mono text-2xs text-muted-foreground" title={`Matcher: ${f.tag}`}>
                  <span className="truncate">{f.tag}</span>
                </span>
              )}
            </span>
            <span className="truncate text-xs text-muted-foreground" title={short(f.why)}>{short(f.why)}</span>
          </span>
        </span>
        <span className={cn(AGENT, 'gap-1')}>
          <Agents finding={f} agentName={agentName} />
        </span>
        <span className={cn(STATE, 'relative z-10')}>
          {!member && <Short icon={<State className={cn(f.state.tone && TONE[f.state.tone])} />} hint={f.state.hint}>{f.state.text}</Short>}
        </span>
        <span className={cn(WHERE, 'min-w-0 items-center gap-1.5 text-muted-foreground')} title={f.where?.text}>
          {f.where && (
            <>
              <SourceIcon source={f.where.source} className="size-3.5" />
              <span className="truncate">{f.where.text}</span>
            </>
          )}
        </span>
        <span className={cn(ACTS, 'flex items-center justify-end gap-1 text-muted-foreground')}>
          {canKeep && !(member && tied(f)) && (kept ? <Act label={`Stop Keeping ${said}`} hint="Stop Keeping" icon={<Undo2 />} busy={busy} onClick={() => onKeep(f)} /> : <Act label={`Keep ${said}`} hint="Keep: take it off the list" icon={<Check />} busy={busy} onClick={() => onKeep(f)} />)}
          {(f.members ?? [f]).some((m) => m.hook && canRemoveHook(m.hook)) && <Act label={`Remove ${said}…`} hint="Remove…" icon={<Trash2 />} busy={busy} onClick={() => onRemove(f)} />}
          {f.members ? (
            <ChevronDown className={cn('size-3.5 shrink-0', open && 'rotate-180')} strokeWidth={1.75} aria-hidden />
          ) : (
            <ChevronRight className="invisible size-3.5 shrink-0 group-hover/row:visible" strokeWidth={1.75} aria-hidden />
          )}
        </span>
      </div>
      {f.members && open && (
        <ul aria-label={`Hooks that call ${f.name}`}>
          {f.members.map((m) => (
            <Row key={m.id} finding={m} member {...rest} />
          ))}
        </ul>
      )}
    </li>
  )
}

export function InboxList({ findings, ...rest }: RowProps & { findings: Finding[] }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) => setOpened((had) => new Set(had.has(id) ? [...had].filter((o) => o !== id) : [...had, id]))
  return (
    <div className="@container/list tabular-nums">
      <div className="flex h-9 items-center gap-4 border-b px-3 text-xs text-muted-foreground" aria-hidden>
        <span className="min-w-0 flex-1">Finding</span>
        <span className={AGENT}>Agent</span>
        <span className={STATE}>State</span>
        <span className={WHERE}>Where</span>
        <span className={ACTS} />
      </div>
      <div className="flex flex-col gap-6 pt-4">
        {JOBS.map(({ key, title }) => ({ key, title, own: findings.filter((f) => f.job === key) }))
          .filter(({ own }) => own.length > 0)
          .map(({ key, title, own }) => (
            <section key={key} aria-label={title}>
              <div className="flex items-baseline gap-2 px-3 pb-1.5">
                <h2 className={GROUP_TITLE}>{title}</h2>
                <span className="text-muted-foreground">{own.length}</span>
              </div>
              <ul>
                {own.map((f) => (
                  <Row key={f.id} finding={f} open={opened.has(f.id)} onToggle={() => toggle(f.id)} {...rest} />
                ))}
              </ul>
            </section>
          ))}
      </div>
    </div>
  )
}
