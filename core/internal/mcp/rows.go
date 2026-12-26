package mcp

import (
	"regexp"
	"slices"
	"strings"
	"time"

	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/redact"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/textjs"
	"winch.spacevibe.dev/core/internal/usage"
)

// Copy is what a copy to an agent without the server would do.
type Copy struct {
	OK      bool     `json:"ok"`
	Carries *int     `json:"carries,omitempty"`
	Drops   []string `json:"drops,omitzero"`
	SignIn  *bool    `json:"signIn,omitempty"`
	Reason  string   `json:"reason,omitempty"`
}

// Cell is one agent's side of a server (McpCell, core-protocol.md).
type Cell struct {
	State      State       `json:"state"`
	File       string      `json:"file,omitempty"`
	Definition *Definition `json:"definition,omitempty"`
	Use        string      `json:"use,omitempty"`
	Last       *string     `json:"last,omitempty"`
	Note       string      `json:"note,omitempty"`
	Reason     string      `json:"reason,omitempty"`
	Partial    bool        `json:"partial,omitempty"` // unmeasurable because some logs could not be read
	Skipped    string      `json:"skipped,omitempty"`
	OffIn      []string    `json:"offIn,omitempty"`
	ReplacedIn []string    `json:"replacedIn,omitempty"`
	Copy       *Copy       `json:"copy,omitempty"`
	Removable  bool        `json:"removable"`
	Switchable bool        `json:"switchable"`
}

// Rule is a Claude Code permission rule, given by the caller: internal/rules cannot be read from here.
type Rule struct {
	Rule    string  `json:"rule"`
	Verdict string  `json:"verdict"`
	Scope   string  `json:"scope"`
	Dir     *string `json:"dir"`
	Whole   bool    `json:"whole"`
}

// Free is an allow rule that no ask or deny rule beats.
type Free struct {
	Rule string  `json:"rule"`
	Dir  *string `json:"dir"`
}

// Row is one server.
type Row struct {
	ID                string          `json:"id"`
	Name              string          `json:"name"`
	Source            Source          `json:"source"`
	Plugin            string          `json:"plugin,omitempty"`
	Project           string          `json:"project,omitempty"`
	Cells             map[string]Cell `json:"cells"`
	Rules             []Rule          `json:"rules"`
	RunsWithoutAsking []Free          `json:"runsWithoutAsking"`
	// Differs says that the two agents hold different definitions, also where the shell cannot see the difference.
	Differs bool `json:"differs"`
}

// Rows is the mcp.rows result.
type Rows struct {
	Usage string `json:"usage"`
	// RulesRead is false when a rule file could not be read, so more tools can run without asking than the rows say.
	RulesRead bool `json:"rulesRead"`
	// ClaudeRead and CodexRead are false when a file with that agent's servers could not be read whole.
	ClaudeRead bool        `json:"claudeRead"`
	CodexRead  bool        `json:"codexRead"`
	Agents     []usage.CLI `json:"agents"`
	Servers    []Row       `json:"servers"`
	Projects   []string    `json:"projects"`
	Problems   []string    `json:"problems"`
}

// Input is what Build adds to a snapshot.
type Input struct {
	Usage     *usage.Result // nil until a scan has finished
	FirstSeen map[string]float64
	Rules     []Rule // Whole is set here
	RulesRead bool
	// ShowRule is the text of a rule the shell may see: rules can hold credentials, and matching needs the raw text.
	ShowRule func(raw string) string
	Now      time.Time
}

// Build is the masked projection of a snapshot.
func Build(r roots.Roots, snap Snapshot, in Input) Rows {
	out := Rows{Usage: "ready", RulesRead: in.RulesRead, ClaudeRead: !snap.claudePart, CodexRead: !snap.codexPart, Agents: snap.Agents, Servers: []Row{}, Projects: snap.Projects, Problems: snap.Problems}
	if in.Usage == nil {
		out.Usage = "scanning"
	}
	if out.Agents == nil {
		out.Agents = []usage.CLI{}
	}
	if out.Projects == nil {
		out.Projects = []string{}
	}
	if out.Problems == nil {
		out.Problems = []string{}
	}
	known := map[usage.CLI][]string{}
	for _, s := range snap.Servers {
		if s.Claude != nil {
			known[usage.Claude] = append(known[usage.Claude], s.toolName())
		}
		if s.Codex != nil {
			known[usage.Codex] = append(known[usage.Codex], s.Name)
		}
	}
	for _, s := range snap.Servers {
		rivals := slices.ContainsFunc(snap.Servers, func(o Server) bool {
			return o.ID() != s.ID() && o.Claude != nil && o.toolName() == s.toolName() && (o.ClaudeState == On || o.ClaudeState == Off)
		})
		claude := cell(in, s, usage.Claude, s.Claude, s.ClaudeState, known[usage.Claude], rivals)
		codex := cell(in, s, usage.Codex, s.Codex, s.CodexState, known[usage.Codex], false)
		claude.Skipped = s.Skipped
		claude.OffIn, claude.ReplacedIn = s.OffIn, s.ReplacedIn
		claude.Removable = s.Claude != nil && (s.Source == User || s.Source == Local)
		claude.Switchable = s.Claude != nil && s.Source != Shared
		codex.Removable = s.Codex != nil
		codex.Switchable = s.Codex != nil
		if s.Source == User {
			if claude.State == Missing {
				claude.File, claude.Copy = r.ClaudeState, copyOf(usage.Codex, s.Name, s.Codex)
			}
			if codex.State == Missing {
				codex.File, codex.Copy = inventory.CodexConfig(r), copyOf(usage.Claude, s.Name, s.Claude)
			}
		} else if codex.State == Missing {
			codex.Copy = &Copy{Reason: "Winch does not copy a plugin's servers"}
		}
		rules, free := shownRules(in, s, snap.Trusted)
		out.Servers = append(out.Servers, Row{
			ID: s.ID(), Name: s.Name, Source: s.Source, Plugin: s.Plugin, Project: s.Project,
			Cells: map[string]Cell{string(usage.Claude): claude, string(usage.Codex): codex}, Rules: rules, RunsWithoutAsking: free,
			Differs: s.Claude != nil && s.Codex != nil && !sameDefinition(s.Claude.Raw, s.Codex.Raw),
		})
	}
	return out
}

// shownRules are the rules of a server as the shell sees them. Rules that differ only in a hidden part are one there.
func shownRules(in Input, s Server, trusted func(dir string) bool) (rules []Rule, free []Free) {
	show := in.ShowRule
	if show == nil {
		show = redact.Command
	}
	dirOf := func(dir *string) string {
		if dir == nil {
			return ""
		}
		return *dir
	}
	rules, free = []Rule{}, []Free{}
	allRules, allFree := rulesOf(s, in.Rules, trusted)
	for _, r := range allRules {
		r.Rule = show(r.Rule)
		if !slices.ContainsFunc(rules, func(o Rule) bool {
			return o.Rule == r.Rule && o.Verdict == r.Verdict && o.Scope == r.Scope && dirOf(o.Dir) == dirOf(r.Dir)
		}) {
			rules = append(rules, r)
		}
	}
	for _, f := range allFree {
		f.Rule = show(f.Rule)
		if !slices.ContainsFunc(free, func(o Free) bool { return o.Rule == f.Rule && dirOf(o.Dir) == dirOf(f.Dir) }) {
			free = append(free, f)
		}
	}
	return rules, free
}

// seenID names one agent's side of the server in the first-seen store, so that a fresh copy is new there.
func (s Server) seenID(cli usage.CLI) string { return s.ID() + ":" + string(cli) }

// SeenIDs are the ids the first-seen store keeps a time for.
func (s Snapshot) SeenIDs() []string {
	var out []string
	for _, server := range s.Servers {
		if server.Claude != nil {
			out = append(out, server.seenID(usage.Claude))
		}
		if server.Codex != nil {
			out = append(out, server.seenID(usage.Codex))
		}
	}
	return out
}

// toolName is the server part of the name its tools have in Claude Code.
func (s Server) toolName() string {
	if s.Source == FromPlugin {
		return "plugin_" + s.Plugin + "_" + s.Name
	}
	return s.Name
}

func copyOf(from usage.CLI, name string, entry *Entry) *Copy {
	c := Convert(from, name, entry.Raw)
	if c.Refused != "" {
		return &Copy{Reason: c.Refused}
	}
	carries := 0
	for _, h := range hiddenOf(from, entry.Raw) {
		if h.From == "" {
			carries++
		}
	}
	return &Copy{OK: true, Carries: &carries, Drops: c.Drops, SignIn: &c.SignIn}
}

// codexPlain is a name Codex keeps as it is in the names of its tools.
var codexPlain = regexp.MustCompile(`^[A-Za-z0-9_]+$`)

func cell(in Input, s Server, cli usage.CLI, entry *Entry, state State, known []string, rivals bool) Cell {
	c := Cell{State: state}
	if entry == nil {
		return c
	}
	definition := entry.definition(cli)
	c.File, c.Definition = entry.File, &definition
	if in.Usage == nil {
		c.Use = "scanning"
		return c
	}
	name := s.toolName()
	if cli == usage.Codex {
		name = s.Name
	}
	last, exact, ambiguous := usage.MCPLast(in.Usage.Totals.For(cli), cli, name, known)
	window := in.Usage.Windows.For(cli)
	unread := slices.Contains(in.Usage.Unreadable, cli)
	switch {
	case window.Files == 0 && unread:
		c.Use, c.Reason, c.Partial = "unmeasurable", inventory.LogsUnread, true
	case window.Files == 0:
		c.Use, c.Reason = "unmeasurable", inventory.NoLogsScanned
	case rivals && last != nil:
		c.Use, c.Reason = "unmeasurable", "The logs do not tell it from another server of the same name"
	case ambiguous:
		c.Use, c.Reason = "unmeasurable", "The logs do not tell it from a server with a similar name"
	case last == nil && !exact && cli == usage.Codex && !codexPlain.MatchString(s.Name):
		c.Use, c.Reason = "unmeasurable", "Codex writes its name differently in the logs"
	default:
		c.Use, c.Last = "counted", last
		if last == nil {
			var added *float64
			if ms, ok := in.FirstSeen[s.seenID(cli)]; ok {
				added = &ms
			}
			c.Note = inventory.PendingReason(added, &window, in.Now)
			if inventory.ZeroUnknown(c.Note, unread) {
				c.Use, c.Reason, c.Note, c.Partial = "unmeasurable", inventory.LogsUnread, "", true
			}
		}
	}
	return c
}

var notToolChar = regexp.MustCompile(`[^A-Za-z0-9_-]`)

// ruleTool is the tool pattern of a rule; part is true when the rule covers only some calls of the tool, as Tool(x).
func ruleTool(rule string) (tool string, part bool) {
	tool, inner, limited := strings.Cut(textjs.Trim(rule), "(")
	return tool, limited && inner != "*)"
}

// meet says that one text can match both patterns; "*" stands for any characters.
func meet(a, b string) bool {
	headA, _, starA := strings.Cut(a, "*")
	headB, _, starB := strings.Cut(b, "*")
	if n := min(len(headA), len(headB)); headA[:n] != headB[:n] || (!starA && !starB && a != b) {
		return false
	}
	// row[j] says that a from i on and b from j on can meet.
	row := make([]bool, len(b)+1)
	for i := len(a); i >= 0; i-- {
		diagonal := false // the row before, one to the right
		for j := len(b); j >= 0; j-- {
			below := row[j]
			switch {
			case i == len(a) && j == len(b):
				row[j] = true
			case i < len(a) && a[i] == '*':
				row[j] = below || (j < len(b) && row[j+1])
			case j < len(b) && b[j] == '*':
				row[j] = row[j+1] || (i < len(a) && below)
			default:
				row[j] = i < len(a) && j < len(b) && a[i] == b[j] && diagonal
			}
			diagonal = below
		}
	}
	return row[0]
}

// covers says that every text of inner matches outer.
func covers(outer, inner string) bool {
	parts := strings.Split(outer, "*")
	if len(parts) == 1 {
		return outer == inner
	}
	rest, ok := strings.CutPrefix(inner, parts[0])
	if !ok {
		return false
	}
	last := parts[len(parts)-1]
	for _, part := range parts[1 : len(parts)-1] {
		_, after, found := strings.Cut(rest, part)
		if !found {
			return false
		}
		rest = after
	}
	return strings.HasSuffix(rest, last)
}

// rulesOf are the rules that name the server, and the allow rules among them that run it without asking. Deny beats
// ask beats allow whatever file they are in and however exact they are; a project's rule counts in that project only,
// and an allow rule a repository brings only once the person trusted the folder.
func rulesOf(s Server, all []Rule, trusted func(dir string) bool) (rules []Rule, free []Free) {
	rules, free = []Rule{}, []Free{}
	if s.Claude == nil {
		return rules, free
	}
	prefix := "mcp__" + notToolChar.ReplaceAllString(s.toolName(), "_")
	every := prefix + "__*"
	pattern := func(r Rule) (string, bool) {
		tool, part := ruleTool(r.Rule)
		if tool == prefix {
			tool = every
		}
		return tool, part
	}
	here := s.Project
	for _, r := range all {
		tool, part := pattern(r)
		if len(tool) > maxRuleTool {
			continue
		}
		// An allow rule has to name the server; a deny or ask rule can reach it with a pattern.
		if (r.Verdict == "allow" && !strings.HasPrefix(tool, prefix+"__")) || !meet(tool, every) {
			continue
		}
		if here != "" && r.Dir != nil && textjs.Normalize(*r.Dir) != textjs.Normalize(here) {
			continue
		}
		r.Whole = !part && covers(tool, every)
		rules = append(rules, r)
	}
	if s.ClaudeState != On && len(s.loadsIn) == 0 {
		return rules, free
	}
	seen := map[string]bool{}
	for _, r := range rules {
		if r.Verdict != "allow" || (r.Scope == "project" && r.Dir != nil && !trusted(*r.Dir)) {
			continue
		}
		dirs := []*string{r.Dir}
		if r.Dir == nil && here != "" {
			dirs = []*string{&here}
		}
		if len(s.loadsIn) > 0 {
			dirs = nil
			for _, dir := range s.loadsIn {
				dir = textjs.Normalize(dir) // spelled as the rules spell it
				if r.Dir == nil || textjs.Normalize(*r.Dir) == textjs.Normalize(dir) {
					dirs = append(dirs, &dir)
				}
			}
		}
		tool, _ := pattern(r)
		for _, dir := range dirs {
			if dir != nil && (containsDir(s.OffIn, *dir) || containsDir(s.ReplacedIn, *dir)) {
				continue
			}
			beaten := slices.ContainsFunc(rules, func(o Rule) bool {
				other, part := pattern(o)
				reaches := o.Dir == nil || (dir != nil && textjs.Normalize(*o.Dir) == textjs.Normalize(*dir))
				return o.Verdict != "allow" && reaches && ((!part && covers(other, tool)) || textjs.Trim(o.Rule) == textjs.Trim(r.Rule))
			})
			key := r.Rule
			if dir != nil {
				key += "\x00" + *dir
			}
			if !beaten && !seen[key] {
				seen[key] = true
				free = append(free, Free{Rule: r.Rule, Dir: dir})
			}
		}
	}
	return rules, free
}

// A rule longer than this is no tool name.
const maxRuleTool = 512

func containsDir(dirs []string, dir string) bool {
	for _, d := range dirs {
		if textjs.Normalize(d) == textjs.Normalize(dir) {
			return true
		}
	}
	return false
}
