package inventory

import (
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf8"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/textjs"
	"winch.spacevibe.dev/core/internal/toml"
)

// Which files of an agents folder are subagents. Listing one its CLI ignores would say that CLI still has a subagent it
// cannot run, so the last copy that works would go without a question (AT3). The rules are those of
// https://code.claude.com/docs/en/sub-agents ("Subagent files Claude Code skips") and of Codex's codex-rs/agent-roles.

// agentReader is the CLI's name in a problem line.
func agentReader(cli CLI) string {
	if cli == Codex {
		return "Codex"
	}
	return "Claude Code"
}

// maxClaudeAgentName is the longest name, in characters, Claude Code takes.
const maxClaudeAgentName = 256

// codexRole is what config.toml says about a subagent file it names ([agents.<name>] with config_file). It fills in what
// the file leaves out.
type codexRole struct {
	name, description string
}

// agentExtension is the one extension the CLI reads subagents from.
func agentExtension(cli CLI) string {
	if cli == Codex {
		return ".toml"
	}
	return ".md"
}

// claudeAgent is the name and description of an agent .md, and whether Claude Code loads it. ignored says why not; it is
// empty for a file without a header, which Claude Code takes for documentation. A plugin's file loads without a name, under
// its file name, and is not held to the other rules, which are documented for user and project files. It also loads with a
// header YAML refuses, but then nothing in the header counts.
func claudeAgent(text, fileName string, plugin bool) (name, description, ignored string, ok bool) {
	fields := ParseFrontmatter(text)
	name, description = fields["name"], fields["description"]
	lines, header := headerLines(text)
	refused := header && yamlRefuses(lines)
	switch {
	case plugin && refused:
		return fileName, "", "", true
	case refused:
		return "", "", "its header is not valid YAML", false
	case plugin:
		return nonEmpty(name, fileName), description, "", true
	case name == "":
		if header {
			ignored = "it has no name"
		}
		return "", "", ignored, false
	case strings.HasPrefix(name, "-"), strings.Contains(name, ":"), utf8.RuneCountInString(name) > maxClaudeAgentName:
		return "", "", "its name starts with \"-\", holds a \":\" or is longer than 256 characters", false
	case description == "":
		return "", "", "it has no description", false
	}
	return name, description, "", true
}

// codexAgent is claudeAgent for a Codex .toml. role is what config.toml says about the file, nil when it does not name it.
func codexAgent(text string, role *codexRole) (name, description, ignored string, ok bool) {
	doc := toml.Read(text)
	field := func(key string) (value string, present bool) {
		if v, found := doc.Value(nil, key); found {
			value, present = v.AsString()
		}
		return trimSpace(value), present
	}
	name, _ = field("name")
	description, described := field("description")
	instructions, instructed := field("developer_instructions")
	if role != nil {
		name = nonEmpty(name, role.name)
		if !described {
			description = role.description
		}
	}
	switch {
	case name == "":
		return "", "", "it has no name", false
	case description == "":
		return "", "", "it has no description", false
	case instructions == "" && (instructed || role == nil):
		return "", "", "it has no developer_instructions", false
	}
	return name, description, "", true
}

// codexRoles are the subagent files config.toml names, by real path, whether a table, an inline table or dotted keys name
// them. A relative config_file starts at the Codex folder.
func codexRoles(root string) map[string]codexRole {
	data, ok := readData(filepath.Join(root, "config.toml"), maxTextBytes)
	if !ok {
		return nil
	}
	fields := map[string]map[string]string{}
	var add func(path []string, value toml.Value)
	add = func(path []string, value toml.Value) {
		if pairs, ok := value.AsTable(); ok {
			for _, pair := range pairs {
				add(append(slices.Clone(path), strings.Split(pair.Key, ".")...), pair.Value)
			}
			return
		}
		if text, ok := value.AsString(); ok && len(path) == 3 && path[0] == "agents" {
			if fields[path[1]] == nil {
				fields[path[1]] = map[string]string{}
			}
			fields[path[1]][path[2]] = text
		}
	}
	for _, e := range toml.Read(textjs.Repair(string(data))).Entries {
		if e.Value != nil && !e.InArrayTable {
			add(append(slices.Clone(e.Table), e.KeyPath...), *e.Value)
		}
	}
	out := map[string]codexRole{}
	for name, role := range fields {
		file := role["config_file"]
		if file == "" {
			continue
		}
		if !filepath.IsAbs(file) {
			file = filepath.Join(root, file)
		}
		out[fsx.RealPath(file)] = codexRole{name: name, description: trimSpace(role["description"])}
	}
	return out
}
