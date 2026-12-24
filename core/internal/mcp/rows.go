package mcp

import (
	"regexp"
	"strings"
	"time"

	"winch.spacevibe.dev/core/internal/inventory"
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
}

// Rows is the mcp.rows result.
type Rows struct {
	Usage    string      `json:"usage"`
	Agents   []usage.CLI `json:"agents"`
	Servers  []Row       `json:"servers"`
	Projects []string    `json:"projects"`
	Problems []string    `json:"problems"`
}

// Input is what Build adds to a snapshot.
type Input struct {
	Usage     *usage.Result // nil until a scan has finished
	FirstSeen map[string]float64
	Rules     []Rule // Whole is set here
	Now       time.Time
}

// Build is the masked projection of a snapshot.
func Build(r roots.Roots, snap Snapshot, in Input) Rows {
	out := Rows{Usage: "ready", Agents: snap.Agents, Servers: []Row{}, Projects: snap.Projects, Problems: snap.Problems}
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
		claude := cell(in, s, usage.Claude, s.Claude, s.ClaudeState, known[usage.Claude])
		codex := cell(in, s, usage.Codex, s.Codex, s.CodexState, known[usage.Codex])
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
			codex.Copy = &Copy{Reason: "It belongs to a plugin"}
		}
		rules, free := rulesOf(s, in.Rules)
		out.Servers = append(out.Servers, Row{
			ID: s.ID(), Name: s.Name, Source: s.Source, Plugin: s.Plugin, Project: s.Project,
			Cells: map[string]Cell{string(usage.Claude): claude, string(usage.Codex): codex}, Rules: rules, RunsWithoutAsking: free,
		})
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

func cell(in Input, s Server, cli usage.CLI, entry *Entry, state State, known []string) Cell {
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
	switch {
	case window.Files == 0:
		c.Use, c.Reason = "unmeasurable", inventory.NoLogsScanned
	case ambiguous:
		c.Use, c.Reason = "unmeasurable", "The logs do not tell it from a server with a similar name"
	case last == nil && !exact && cli == usage.Codex && !codexPlain.MatchString(s.Name):
		c.Use, c.Reason = "unmeasurable", "Codex writes its name differently in the logs"
	default:
		c.Use, c.Last = "counted", last
		if last == nil {
			var added *float64
			if ms, ok := in.FirstSeen[s.ID()]; ok {
				added = &ms
			}
			c.Note = inventory.PendingReason(added, &window, in.Now)
		}
	}
	return c
}

var notToolChar = regexp.MustCompile(`[^A-Za-z0-9_-]`)

// rulesOf are the rules that name the server, and the allow rules among them that run it without asking. Deny beats
// ask beats allow whatever file they are in; a project's rule counts in that project only.
func rulesOf(s Server, all []Rule) (rules []Rule, free []Free) {
	rules, free = []Rule{}, []Free{}
	if s.Claude == nil {
		return rules, free
	}
	prefix := "mcp__" + notToolChar.ReplaceAllString(s.toolName(), "_")
	here := s.Project
	for _, r := range all {
		tool, _, _ := strings.Cut(textjs.Trim(r.Rule), "(")
		r.Whole = tool == prefix || tool == prefix+"__*" || (r.Verdict != "allow" && (tool == "*" || tool == "mcp__*"))
		if !r.Whole && !strings.HasPrefix(tool, prefix+"__") {
			continue
		}
		if here != "" && r.Dir != nil && textjs.Normalize(*r.Dir) != textjs.Normalize(here) {
			continue
		}
		rules = append(rules, r)
	}
	if s.ClaudeState != On {
		return rules, free
	}
	seen := map[string]bool{}
	for _, r := range rules {
		if r.Verdict != "allow" || (r.Dir != nil && containsDir(s.OffIn, *r.Dir)) || (r.Dir != nil && containsDir(s.ReplacedIn, *r.Dir)) {
			continue
		}
		beaten := false
		for _, o := range rules {
			reaches := o.Dir == nil || (r.Dir != nil && *o.Dir == *r.Dir)
			covers := o.Whole || textjs.Trim(o.Rule) == textjs.Trim(r.Rule)
			beaten = beaten || (o.Verdict != "allow" && reaches && covers)
		}
		dir := r.Dir
		if dir == nil && here != "" {
			dir = &here
		}
		key := r.Rule
		if dir != nil {
			key += "\x00" + *dir
		}
		if !beaten && !seen[key] {
			seen[key] = true
			free = append(free, Free{Rule: r.Rule, Dir: dir})
		}
	}
	return rules, free
}

func containsDir(dirs []string, dir string) bool {
	for _, d := range dirs {
		if textjs.Normalize(d) == textjs.Normalize(dir) {
			return true
		}
	}
	return false
}
