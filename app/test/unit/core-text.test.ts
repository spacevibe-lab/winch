import { describe, expect, it } from 'vitest'
import { coreText } from '../../src/renderer/src/core-text'

describe('coreText', () => {
  it.each([
    ['Copied agent rev to Codex', 'Copied subagent rev to Codex'],
    ['Removed agent rev from Claude Code and Codex', 'Removed subagent rev from Claude Code and Codex'],
    ['This agent has no instructions to copy, so nothing was copied.', 'This subagent has no instructions to copy, so nothing was copied.'],
    ['This agent file is larger than 1 MiB, so it was not copied. Nothing was changed.', 'This subagent file is larger than 1 MiB, so it was not copied. Nothing was changed.'],
    ['Codex already has an agent named rev.', 'Codex already has a subagent named rev.'],
    ['/h/.codex/agents cannot be read, so its agents cannot be shown.', '/h/.codex/agents cannot be read, so its subagents cannot be shown.'],
    ['/h/.claude/agents/x.md cannot be read, so this agent is not shown.', '/h/.claude/agents/x.md cannot be read, so this subagent is not shown.'],
    ['/h/.claude/agents/x.md is ignored by Claude Code because it has no description, so this agent is not shown.', '/h/.claude/agents/x.md is ignored by Claude Code because it has no description, so this subagent is not shown.'],
    ['/h/.codex cannot be read, so its skills, agents and hooks cannot be shown.', '/h/.codex cannot be read, so its skills, subagents and hooks cannot be shown.'],
    ['/h/p.json is not valid JSON, so plugin skills, agents and hooks are not shown.', '/h/p.json is not valid JSON, so plugin skills, subagents and hooks are not shown.'],
    ['/h/p.json is too large to read, so plugin skills, agents and hooks are not shown.', '/h/p.json is too large to read, so plugin skills, subagents and hooks are not shown.'],
    ['The agent "Rev Two" has a name Winch cannot use as a file name, so nothing was copied.', 'The subagent "Rev Two" has a name Winch cannot use as a file name, so nothing was copied.'],
  ])('says subagent: %s', (core, shown) => expect(coreText(core)).toBe(shown))

  it.each(['Copied skill agent to Codex', 'Removed skill my agent notes from Codex', 'Codex already has a skill named agent.', 'The agent smith changed since the list was read, so nothing was removed. Look at it again first.', 'This agent changed since the list was read, so nothing was removed. Look at it again first.'])(
    'leaves an item named agent alone: %s',
    (text) => expect(coreText(text)).toBe(text),
  )
})
