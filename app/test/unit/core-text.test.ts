import { describe, expect, it } from 'vitest'
import { coreText } from '../../src/renderer/src/core-text'

describe('coreText', () => {
  it.each([
    ['Copied agent rev to Codex', 'Added subagent rev to Codex'],
    ['Copied the MCP server linear to Codex', 'Added the MCP server linear to Codex'],
    ["Winch does not copy a plugin's servers", "Winch does not add a plugin's servers to another agent"],
    ['A script makes its headers, and Winch does not copy that', 'A script makes its headers, and Winch does not add such a server'],
    ['Removed agent rev from Claude Code and Codex', 'Removed subagent rev from Claude Code and Codex'],
    ['This agent has no instructions to copy, so nothing was copied.', 'This subagent has no instructions, so nothing was added.'],
    ['This agent file is larger than 1 MiB, so it was not copied. Nothing was changed.', 'This subagent file is larger than 1 MiB, so it was not added. Nothing was changed.'],
    ['Codex already has an agent named rev.', 'Codex already has a subagent named rev.'],
    ['/h/.codex/agents cannot be read, so its agents cannot be shown.', '/h/.codex/agents cannot be read, so its subagents cannot be shown.'],
    ['/h/.claude/agents/x.md cannot be read, so this agent is not shown.', '/h/.claude/agents/x.md cannot be read, so this subagent is not shown.'],
    ['/h/.claude/agents/x.md is ignored by Claude Code because it has no description, so this agent is not shown.', '/h/.claude/agents/x.md is ignored by Claude Code because it has no description, so this subagent is not shown.'],
    ['/h/.codex cannot be read, so its skills, agents and hooks cannot be shown.', '/h/.codex cannot be read, so its skills, subagents and hooks cannot be shown.'],
    ['/h/p.json is not valid JSON, so plugin skills, agents and hooks are not shown.', '/h/p.json is not valid JSON, so plugin skills, subagents and hooks are not shown.'],
    ['/h/p.json is too large to read, so plugin skills, agents and hooks are not shown.', '/h/p.json is too large to read, so plugin skills, subagents and hooks are not shown.'],
    ['The agent "Rev Two" has a name Winch cannot use as a file name, so nothing was copied.', 'The subagent "Rev Two" has a name Winch cannot use as a file name, so nothing was added.'],
  ])('says subagent: %s', (core, shown) => expect(coreText(core)).toBe(shown))

  it.each(['Removed skill my agent notes from Codex', 'Codex already has a skill named agent.', 'The agent smith changed since the list was read, so nothing was removed. Look at it again first.', 'This agent changed since the list was read, so nothing was removed. Look at it again first.'])(
    'leaves an item named agent alone: %s',
    (text) => expect(coreText(text)).toBe(text),
  )

  it('says add where the core says copy, but not for a duplicate', () => {
    expect(coreText('Copied skill agent to Codex')).toBe('Added skill agent to Codex')
    expect(coreText('Copied skill tdd to Codex')).toBe('Added skill tdd to Codex')
    expect(coreText('The skill folder "A b" has a name Winch cannot use as a file name, so nothing was copied. Rename the folder in Codex first.')).toBe('The skill folder "A b" has a name Winch cannot use as a file name, so nothing was added. Rename the folder in Codex first.')
    expect(coreText('This skill has a file over 16 MiB, so the copy was stopped.')).toBe('This skill has a file over 16 MiB, so it was not added.')
    expect(coreText('This one belongs to a plugin, so Winch does not copy it. Install the plugin in the other CLI instead.')).toBe('This one belongs to a plugin, so Winch does not add it to another agent. Install the plugin in the other CLI instead.')
    expect(coreText('Removed a copy of skill tdd')).toBe('Removed a copy of skill tdd')
  })

  it('ends a rule label with the file name the Rules page uses, not a whole path', () => {
    expect(coreText('Added ask rule Bash(x) (project /h/my work/api)')).toBe('Added ask rule Bash(x) (api · shared)')
    expect(coreText('Changed Read(/a/b) from allow to ask (local /h/api)')).toBe('Changed Read(/a/b) from Allow to Ask (api · local)')
    expect(coreText('Removed deny rule Edit(/project/x) (global)')).toBe('Removed deny rule Edit(/project/x) (Global)')
    expect(coreText('Changed Bash(a from allow to ask) from ask to deny (global)')).toBe('Changed Bash(a from allow to ask) from Ask to Deny (Global)')
  })
})
