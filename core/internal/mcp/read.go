package mcp

import (
	"cmp"
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/hashes"
	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/textjs"
	"winch.spacevibe.dev/core/internal/usage"
)

// Source says where a server is defined.
type Source string

// The sources. A user server of Claude Code and the Codex server of the same name are one Server.
const (
	User       Source = "user"
	FromPlugin Source = "plugin"
	Shared     Source = "shared" // <project>/.mcp.json
	Local      Source = "local"  // projects.<project>.mcpServers of ~/.claude.json
)

// State is what an agent does with a server.
type State string

// The states of a cell.
const (
	On       State = "on"
	Off      State = "off"
	Waiting  State = "waiting"
	Rejected State = "rejected"
	Missing  State = "missing"
	Unknown  State = "unknown"
	NotRead  State = "notRead"
	Skipped  State = "skipped" // Claude Code does not load it; Server.Skipped says why
)

// Entry is one agent's definition of a server, as its file holds it.
type Entry struct {
	Raw  ojson.Value
	File string
}

// Server is one row: a name in one place.
type Server struct {
	Source  Source
	Name    string
	Plugin  string // with FromPlugin
	Project string // with Shared and Local: the folder, spelled as ~/.claude.json does
	Claude  *Entry
	Codex   *Entry
	// ClaudeState and CodexState are On to NotRead.
	ClaudeState State
	CodexState  State
	// OffIn are the projects whose disabledMcpServers names a user or plugin server.
	OffIn []string
	// ReplacedIn are the projects where a shared or local server takes the place of this user server.
	ReplacedIn []string
	Skipped    string
	// loadsIn are the projects a skipped plugin's server loads in all the same: where the person's own one is off.
	loadsIn []string
}

// ID names the server on the wire. It holds no secret and stays the same while the definition changes.
func (s Server) ID() string {
	return "mcp:" + string(s.Source) + ":" + hashes.Sha(s.Name+"\x00"+s.Plugin+"\x00"+s.Project)
}

// Token is how disabledMcpServers names the server.
func (s Server) Token() string {
	if s.Source == FromPlugin {
		return "plugin:" + s.Plugin + ":" + s.Name
	}
	return s.Name
}

// Snapshot is every server both agents have.
type Snapshot struct {
	Servers []Server
	// Projects are the folders ~/.claude.json lists that still exist, spelled as its keys.
	Projects []string
	Agents   []usage.CLI
	Problems []string
	// ClaudeKnown and CodexKnown are false when the agent's own file could not be read whole.
	ClaudeKnown bool
	CodexKnown  bool
	// trusted are the folders the person trusted in Claude Code; it covers what is under them.
	trusted []string
	// claudePart and codexPart are true when a problem names a file with that agent's servers.
	claudePart, codexPart bool
	// Unread are the settings files that could have approved a shared server.
	Unread []Unread
}

// Unread is a file that could not be read, with the line that says so.
type Unread struct{ File, Line string }

// Find is the server with this id.
func (s Snapshot) Find(id string) (Server, bool) {
	i := slices.IndexFunc(s.Servers, func(v Server) bool { return v.ID() == id })
	if i < 0 {
		return Server{}, false
	}
	return s.Servers[i], true
}

// Trusted says that the person accepted Claude Code's trust dialog for the folder or one above it.
func (s Snapshot) Trusted(dir string) bool {
	return slices.ContainsFunc(s.trusted, func(t string) bool {
		t, dir := textjs.Normalize(t), textjs.Normalize(dir)
		return t == dir || strings.HasPrefix(dir, strings.TrimSuffix(t, "/")+"/")
	})
}

type claudeProject struct {
	dir   string
	entry ojson.Value
	off   []string
}

type reader struct {
	r    roots.Roots
	snap Snapshot
}

// Read reads the servers. known are project folders found elsewhere, whose .mcp.json is read too.
func Read(ctx context.Context, r roots.Roots, known []string) (Snapshot, error) {
	rd := &reader{r: r, snap: Snapshot{ClaudeKnown: true, CodexKnown: true}}
	state, there, reason := inventory.ReadConfig(r.ClaudeState)
	if _, isObject := state.ObjectValue(); reason == "" && there && !isObject {
		reason = "does not hold a JSON object"
	}
	if reason != "" {
		rd.problem(r.ClaudeState, reason, "Claude Code's own MCP servers cannot be shown.")
		rd.snap.ClaudeKnown = false
		state = ojson.Object()
	}
	if there || fsx.PathPresence(r.Claude.Root) != fsx.Missing {
		rd.snap.Agents = append(rd.snap.Agents, usage.Claude)
	}
	codexHere := fsx.PathPresence(r.Codex.Root) != fsx.Missing
	if codexHere {
		rd.snap.Agents = append(rd.snap.Agents, usage.Codex)
	}

	projects := rd.projects(ctx, state)
	if err := ctx.Err(); err != nil {
		return Snapshot{}, err
	}
	rd.userServers(state, projects, codexHere)
	rd.pluginServers(projects)
	if err := rd.projectServers(ctx, projects, known); err != nil {
		return Snapshot{}, err
	}
	for i := range rd.snap.Servers {
		s := &rd.snap.Servers[i]
		if s.Claude != nil && s.ClaudeState != Rejected && s.ClaudeState != Unknown && s.ClaudeState != Off {
			if s.Skipped = skipped(s.Name, s.Claude.Raw); s.Skipped != "" {
				s.ClaudeState = Skipped
			}
		}
	}
	rd.replaced()
	order := []Source{User, FromPlugin, Shared, Local}
	slices.SortStableFunc(rd.snap.Servers, func(a, b Server) int {
		return cmp.Or(
			strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)), strings.Compare(a.Name, b.Name),
			slices.Index(order, a.Source)-slices.Index(order, b.Source), strings.Compare(a.Project, b.Project), strings.Compare(a.Plugin, b.Plugin),
		)
	})
	return rd.snap, nil
}

// replaced finds the servers another one takes the place of. Among a person's and a project's own servers the name
// decides; a plugin's server goes when one of those has the same endpoint.
func (rd *reader) replaced() {
	for i := range rd.snap.Servers {
		s := &rd.snap.Servers[i]
		if s.Claude == nil || s.ClaudeState == Skipped || (s.Source != User && s.Source != FromPlugin) {
			continue
		}
		twins := 0
		for _, other := range rd.snap.Servers {
			if other.Claude == nil || other.Source == FromPlugin || (other.ClaudeState != On && other.Source != Local) || other.ClaudeState == Skipped {
				continue
			}
			same := other.Name == s.Name
			if s.Source == FromPlugin {
				same = other.ClaudeState == On && endpoint(other.Claude.Raw) == endpoint(s.Claude.Raw)
			}
			switch {
			case !same:
			case other.Source != User:
				if !slices.Contains(s.ReplacedIn, other.Project) {
					s.ReplacedIn = append(s.ReplacedIn, other.Project)
				}
			case s.Source == FromPlugin:
				s.ClaudeState, s.Skipped = Skipped, "Claude Code uses your own server "+other.Name+" with the same address or command"
				// With more than one such server the plugin's loads only where all of them are off.
				if twins++; twins == 1 {
					s.loadsIn = slices.Clone(other.OffIn)
				} else {
					s.loadsIn = slices.DeleteFunc(s.loadsIn, func(dir string) bool { return !containsDir(other.OffIn, dir) })
				}
			}
		}
		where := "where that one is off"
		if twins > 1 {
			s.Skipped, where = "Claude Code uses your own servers with the same address or command", "where all of those are off"
		}
		if len(s.loadsIn) > 0 {
			s.Skipped += ", except in the projects " + where
		}
	}
}

func (rd *reader) problem(file, reason, effect string) {
	if file == inventory.CodexConfig(rd.r) {
		rd.snap.codexPart = true
	} else {
		rd.snap.claudePart = true
	}
	rd.snap.Problems = append(rd.snap.Problems, file+" "+reason+", so "+effect)
}

func (rd *reader) unread(file, reason string) {
	line := Unread{file, file + " " + reason + ", so Winch cannot tell which shared MCP servers are approved."}
	if !slices.Contains(rd.snap.Unread, line) {
		rd.snap.Unread = append(rd.snap.Unread, line)
	}
}

// projects are the entries of ~/.claude.json's projects whose folder exists or cannot be looked at.
func (rd *reader) projects(ctx context.Context, state ojson.Value) []claudeProject {
	value, _ := state.Member("projects")
	members, _ := value.ObjectValue()
	var out []claudeProject
	seen := map[string]bool{}
	for _, m := range members {
		if ctx.Err() != nil {
			return nil
		}
		if seen[m.Key] || !strings.HasPrefix(m.Key, "/") || strings.Contains(m.Key, "/.claude/worktrees/") || fsx.PathPresence(m.Key) == fsx.Missing {
			continue
		}
		seen[m.Key] = true
		entry, _ := value.Member(m.Key) // the last one with this key, as Claude Code reads it
		off, _ := entry.Member("disabledMcpServers")
		out = append(out, claudeProject{dir: m.Key, entry: entry, off: stringsOf(off)})
		rd.snap.Projects = append(rd.snap.Projects, m.Key)
		yes, _ := entry.Member("hasTrustDialogAccepted")
		if on, _ := yes.BoolValue(); on {
			rd.snap.trusted = append(rd.snap.trusted, m.Key)
		}
	}
	slices.Sort(rd.snap.Projects)
	return out
}

func offIn(projects []claudeProject, token string) []string {
	var out []string
	for _, p := range projects {
		if slices.Contains(p.off, token) {
			out = append(out, p.dir)
		}
	}
	slices.Sort(out)
	return out
}

// servers are the definitions of a name → definition object. One that is not an object is left out with a problem line.
func (rd *reader) servers(value ojson.Value, there bool, file string) []ojson.Member {
	if !there {
		return nil
	}
	members, ok := value.ObjectValue()
	if !ok {
		rd.problem(file, "has MCP servers in a form Winch does not know", "they are not shown.")
		return nil
	}
	var out []ojson.Member
	seen := map[string]bool{}
	for _, m := range members {
		if seen[m.Key] {
			continue
		}
		seen[m.Key] = true
		def, _ := value.Member(m.Key)
		if _, ok := def.ObjectValue(); !ok {
			rd.problem(file, "has an MCP server in a form Winch does not know", "it is not shown.")
			continue
		}
		out = append(out, ojson.Member{Key: m.Key, Value: def})
	}
	return out
}

func (rd *reader) userServers(state ojson.Value, projects []claudeProject, codexHere bool) {
	byName := map[string]*Server{}
	var names []string
	at := func(name string) *Server {
		s, ok := byName[name]
		if !ok {
			s = &Server{Source: User, Name: name, ClaudeState: Missing, CodexState: Missing}
			byName[name] = s
			names = append(names, name)
		}
		return s
	}
	value, there := state.Member("mcpServers")
	for _, m := range rd.servers(value, there, rd.r.ClaudeState) {
		s := at(m.Key)
		s.Claude, s.ClaudeState, s.OffIn = &Entry{m.Value, rd.r.ClaudeState}, On, offIn(projects, m.Key)
	}
	if there {
		if _, ok := value.ObjectValue(); !ok {
			rd.snap.ClaudeKnown = false
		}
	}
	if codexHere {
		file := inventory.CodexConfig(rd.r)
		table, complete, reason := inventory.CodexTable(rd.r, "mcp_servers")
		if reason == "" && !complete {
			reason = "could not be understood completely"
		}
		if reason != "" {
			rd.problem(file, reason, "some MCP servers of Codex may not be shown.")
			rd.snap.CodexKnown = false
		}
		for _, m := range rd.servers(table, true, file) {
			s := at(m.Key)
			s.Codex, s.CodexState = &Entry{m.Value, file}, On
			if enabled, ok := m.Value.Member("enabled"); ok {
				if on, isBool := enabled.BoolValue(); isBool && !on {
					s.CodexState = Off
				}
			}
		}
	}
	for _, name := range names {
		s := *byName[name]
		if s.Claude == nil && !rd.snap.ClaudeKnown {
			s.ClaudeState = Unknown
		}
		if s.Codex == nil && !rd.snap.CodexKnown {
			s.CodexState = Unknown
		}
		rd.snap.Servers = append(rd.snap.Servers, s)
	}
}

func (rd *reader) pluginServers(projects []claudeProject) {
	plugins, problems, known := inventory.EnabledPlugins(rd.r)
	if !known {
		rd.snap.claudePart = true
	}
	rd.snap.Problems = append(rd.snap.Problems, problems...)
	for _, p := range plugins {
		found := map[string]Entry{}
		var names []string
		add := func(value ojson.Value, there bool, file string) {
			for _, m := range rd.servers(value, there, file) {
				if _, dup := found[m.Key]; !dup {
					names = append(names, m.Key)
				}
				found[m.Key] = Entry{m.Value, file}
			}
		}
		addFile := func(file string) {
			value, there, reason := inventory.ReadConfig(file)
			if reason != "" {
				rd.problem(file, reason, "the MCP servers of the plugin "+p.Name+" may not be shown.")
				return
			}
			if inner, ok := value.Member("mcpServers"); ok {
				value = inner
			}
			add(value, there, file)
		}
		addFile(textjs.JoinPath(p.Path, ".mcp.json"))
		manifest := textjs.JoinPath(p.Path, ".claude-plugin", "plugin.json")
		config, _, reason := inventory.ReadConfig(manifest)
		if reason != "" {
			rd.problem(manifest, reason, "the MCP servers of the plugin "+p.Name+" may not be shown.")
		}
		declared, there := config.Member("mcpServers")
		shapes, isList := declared.ArrayValue()
		if !isList && there {
			shapes = []ojson.Value{declared}
		}
		for _, shape := range shapes {
			path, isPath := shape.StringValue()
			switch {
			case !isPath:
				add(shape, true, manifest)
			case strings.HasSuffix(path, ".json") && filepath.IsLocal(path):
				addFile(textjs.JoinPath(p.Path, path))
			default:
				rd.problem(manifest, "names an MCP bundle or a file outside the plugin", "its MCP servers are not shown.")
			}
		}
		for _, name := range names {
			entry := found[name]
			s := Server{Source: FromPlugin, Name: name, Plugin: p.Name, Claude: &entry, ClaudeState: On, CodexState: Missing}
			s.OffIn = offIn(projects, s.Token())
			rd.snap.Servers = append(rd.snap.Servers, s)
		}
	}
}

func (rd *reader) projectServers(ctx context.Context, projects []claudeProject, known []string) error {
	listed := map[string]bool{}
	for _, p := range projects {
		listed[textjs.Normalize(p.dir)] = true
	}
	all := slices.Clone(projects)
	for _, dir := range known {
		if !listed[textjs.Normalize(dir)] {
			all = append(all, claudeProject{dir: dir, entry: ojson.Object()})
		}
	}
	user, _, userReason := inventory.ReadConfig(rd.r.Claude.HookFile)
	for _, p := range all {
		if err := ctx.Err(); err != nil {
			return err
		}
		own, there := p.entry.Member("mcpServers")
		for _, m := range rd.servers(own, there, rd.r.ClaudeState) {
			state := On
			if slices.Contains(p.off, m.Key) {
				state = Off
			}
			rd.snap.Servers = append(rd.snap.Servers, Server{Source: Local, Name: m.Key, Project: p.dir,
				Claude: &Entry{m.Value, rd.r.ClaudeState}, ClaudeState: state, CodexState: NotRead})
		}

		file := textjs.JoinPath(p.dir, ".mcp.json")
		config, there, reason := inventory.ReadConfig(file)
		if reason != "" {
			rd.problem(file, reason, "its MCP servers cannot be shown.")
			continue
		}
		value, there := config.Member("mcpServers")
		shared := rd.servers(value, there, file)
		if len(shared) == 0 {
			continue
		}
		unsure := userReason != ""
		if unsure {
			rd.unread(rd.r.Claude.HookFile, userReason)
		}
		read := func(dir, name string) ojson.Value {
			file := textjs.JoinPath(dir, ".claude", name)
			value, _, reason := inventory.ReadConfig(file)
			if reason != "" {
				unsure = true
				rd.unread(file, reason)
			}
			return value
		}
		project, local := read(p.dir, "settings.json"), read(p.dir, "settings.local.json")
		// In a repository Claude Code keeps this file at the root, for a worktree at the main checkout's root.
		atRoot := ojson.Object()
		if root := LocalSettingsRoot(rd.r, p.dir); root != "" {
			atRoot = read(root, "settings.local.json")
		}
		approvals := approvals{user: user, project: project, local: local, root: atRoot, state: p.entry, trusted: rd.snap.Trusted(p.dir)}
		for _, m := range shared {
			state := approvals.of(m.Key)
			switch {
			case unsure && state != Rejected:
				state = Unknown
				rd.snap.claudePart = true
			case state == On && slices.Contains(p.off, m.Key):
				state = Off
			}
			rd.snap.Servers = append(rd.snap.Servers, Server{Source: Shared, Name: m.Key, Project: p.dir,
				Claude: &Entry{m.Value, file}, ClaudeState: state, CodexState: NotRead})
		}
	}
	return nil
}

// LocalSettingsRoot is the other folder whose .claude/settings.local.json Claude Code uses in dir: the root of its
// repository. "" when that is dir itself, or the home folder.
func LocalSettingsRoot(r roots.Roots, dir string) string {
	root := repositoryRoot(dir)
	if root == dir || root == "" || fsx.PathPresence(root) == fsx.Missing || textjs.JoinPath(root, ".claude") == r.Claude.Root {
		return ""
	}
	return root
}

// repositoryRoot is the root of the git repository dir is in, for a linked worktree the main checkout's; "" outside one.
func repositoryRoot(dir string) string {
	for at := filepath.Clean(dir); ; at = filepath.Dir(at) {
		git := filepath.Join(at, ".git")
		info, err := os.Stat(git)
		switch {
		case err == nil && info.IsDir():
			return at
		case err == nil && info.Mode().IsRegular() && info.Size() < 1<<16:
			data, _ := os.ReadFile(git)
			target := strings.TrimSpace(strings.TrimPrefix(string(data), "gitdir:"))
			if !filepath.IsAbs(target) {
				target = filepath.Join(at, target)
			}
			if main, _, ok := strings.Cut(filepath.Clean(target), "/.git/worktrees/"); ok {
				return main
			}
			return at
		case at == filepath.Dir(at):
			return ""
		}
	}
}

// approvals are the files that approve or reject a project's shared servers.
type approvals struct {
	user, project, local, root ojson.Value
	// state is the project's entry of ~/.claude.json, where older versions kept the answers.
	state   ojson.Value
	trusted bool
}

// of is On, Waiting or Rejected. A rejection in any file wins. The project's own files approve nothing before the
// person trusted the folder, so a cloned repository cannot approve its own servers.
func (a approvals) of(name string) State {
	has := func(file ojson.Value, key string) bool {
		list, _ := file.Member(key)
		return slices.Contains(stringsOf(list), name)
	}
	for _, file := range []ojson.Value{a.user, a.project, a.local, a.root, a.state} {
		if has(file, "disabledMcpjsonServers") {
			return Rejected
		}
	}
	honoured := []ojson.Value{a.user}
	if a.trusted {
		honoured = []ojson.Value{a.root, a.local, a.project, a.user} // nearest first
	}
	all, decided := false, false
	for _, file := range honoured {
		if has(file, "enabledMcpjsonServers") {
			return On
		}
		value, _ := file.Member("enableAllProjectMcpServers")
		if on, isBool := value.BoolValue(); isBool && !decided {
			all, decided = on, true
		}
	}
	old, _ := a.state.Member("enableAllProjectMcpServers")
	if on, _ := old.BoolValue(); all || on || has(a.state, "enabledMcpjsonServers") {
		return On
	}
	return Waiting
}

func stringsOf(list ojson.Value) []string {
	items, _ := list.ArrayValue()
	var out []string
	for _, item := range items {
		if s, ok := item.StringValue(); ok {
			out = append(out, s)
		}
	}
	return out
}
