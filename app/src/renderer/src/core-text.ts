const title = (verdict: string) => verdict[0].toUpperCase() + verdict.slice(1)

// The core's sentences call a subagent an "agent", and its frozen goldens hold them (SV5). On screen an agent is Claude
// Code or Codex, so the word is changed here, only where the core's fixed wording puts it, never inside a name or a path.
export function coreText(text: string): string {
  return text
    .replace(/^(Copied|Removed) agent /, '$1 subagent ')
    .replace(/^This agent (?=file is larger |has no instructions )/, 'This subagent ')
    .replace(/^The agent (?=")/, 'The subagent ')
    .replace(/ already has an agent named /, ' already has a subagent named ')
    // A rule's journal label ends with the project's whole path; the Rules page calls that file "<project> · shared".
    .replace(/ \((project|local) \/(?:.*\/)?([^/]+)\)$/, (_, kind: string, name: string) => ` (${name} · ${kind === 'local' ? 'local' : 'shared'})`)
    .replace(/^(Changed .* from )(allow|ask|deny) to (allow|ask|deny)(?= \([^()]*\)$)/, (_, start: string, from: string, to: string) => `${start}${title(from)} to ${title(to)}`)
    .replace(/^((?:Changed|Added|Removed|Set) .*) \(global\)$/, '$1 (Global)')
    .replace(/(, so (?:its |this )?(?:plugin )?(?:skills, )?)agent(s? (?:and hooks |cannot be |is not |are not ))/, '$1subagent$2')
}
