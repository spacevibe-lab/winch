const title = (verdict: string) => verdict[0].toUpperCase() + verdict.slice(1)

// The core's sentences call a subagent an "agent", and its frozen goldens hold them (SV5). On screen an agent is Claude
// Code or Codex, so the word is changed here, only where the core's fixed wording puts it, never inside a name or a path.
export function coreText(text: string): string {
  return text
    .replace(/^(Copied|Removed) agent /, '$1 subagent ')
    // On screen an item is added to an agent; "copy" is the core's word for the same write (LB4).
    .replace(/^Copied (?=(?:skill|subagent|the MCP server) )/, 'Added ')
    .replace(/ has no instructions to copy, so nothing was copied\.$/, ' has no instructions, so nothing was added.')
    .replace(/, so (nothing was|it was not) copied(?=\.(?:$| Rename | Nothing was changed\.$))/, ', so $1 added')
    .replace(/, so the copy was stopped\.$/, ', so it was not added.')
    .replace(/, so Winch does not copy it\. /, ', so Winch does not add it to another agent. ')
    .replace(/^Winch does not copy hooks into /, 'Winch does not add hooks to ')
    .replace(/^Winch does not copy a plugin's servers$/, "Winch does not add a plugin's servers to another agent")
    .replace(/, and Winch does not copy that(?=$|, so )/, ', and Winch does not add such a server')
    .replace(/^This MCP server cannot be copied\.$/, 'This MCP server cannot be added.')
    .replace(/^its turned-off state \(the copy is on\)$/, 'its turned-off state (it starts turned on)')
    .replace(/^This agent (?=file is larger |has no instructions\b)/, 'This subagent ')
    .replace(/^The agent (?=")/, 'The subagent ')
    .replace(/ already has an agent named /, ' already has a subagent named ')
    // A rule's journal label ends with the project's whole path; the Rules page calls that file "<project> · shared".
    .replace(/ \((project|local) \/(?:.*\/)?([^/]+)\)$/, (_, kind: string, name: string) => ` (${name} · ${kind === 'local' ? 'local' : 'shared'})`)
    .replace(/^(Changed .* from )(allow|ask|deny) to (allow|ask|deny)(?= \([^()]*\)$)/, (_, start: string, from: string, to: string) => `${start}${title(from)} to ${title(to)}`)
    .replace(/^((?:Changed|Added|Removed|Set) .*) \(global\)$/, '$1 (Global)')
    .replace(/(, so (?:its |this )?(?:plugin )?(?:skills, )?)agent(s? (?:and hooks |cannot be |is not |are not ))/, '$1subagent$2')
}
