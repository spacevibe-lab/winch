package inventory

import (
	"math"
	"path/filepath"
	"strconv"
	"strings"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/hashes"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/textjs"
	"winch.spacevibe.dev/core/internal/toml"
)

// Codex loads the hooks of both hooks.json and the [hooks] tables of config.toml (codex-rs/hooks/src/engine/discovery.rs).
// Winch writes only MCP servers into config.toml, so the hooks found there are not removable.

// codexConfig is a config.toml of Codex: the global one or a project's.
type codexConfig struct {
	file, text string
	doc        toml.Document
	// reason finishes the sentence about a file that is there but was not read; "" when it is missing or was read.
	reason string
}

func readCodexConfig(root string) codexConfig {
	c := codexConfig{file: filepath.Join(root, "config.toml")}
	data, ok := readData(c.file, maxJSONBytes+1)
	switch {
	case !ok && fsx.PathPresence(c.file) != fsx.Missing:
		c.reason = "cannot be read"
	case len(data) > maxJSONBytes:
		c.reason = "is too large to read"
	case ok:
		c.text = strings.TrimPrefix(textjs.Repair(string(data)), "\ufeff")
		c.doc = toml.Read(c.text)
	}
	return c
}

// codexInlineHooks are the hooks of a config.toml. project is nil for the global one. complete is false when some could not be
// read; a problem line says so.
func codexInlineHooks(c codexConfig, project *string, problems *[]string, otherTypes *int) (hooks []Hook, complete bool) {
	if c.reason != "" {
		*problems = append(*problems, c.file+" "+c.reason+", so the hooks in it cannot be shown.")
		return nil, false
	}
	config, complete := tableOfTOML(c.doc, "hooks")
	// A line the reader skipped can be the header of a hook.
	complete = complete && (c.doc.SkippedLines == 0 || !strings.Contains(c.text, "hooks"))
	if !complete {
		*problems = append(*problems, c.file+" could not be understood completely, so some hooks in it may not be shown.")
	}
	if project != nil {
		return readOnlyHooks(codexHookFile(config, nil, c.file, project, problems, otherTypes)), complete
	}
	return readOnlyHooks(parseHooks(config, Codex, nil, c.file, nil, problems, otherTypes)), complete
}

// readOnlyHooks are hooks of a file Winch never writes. The same hook can stand in another file too, and an id names one of
// them, so the file is part of the id.
func readOnlyHooks(hooks []Hook) []Hook {
	for i := range hooks {
		hooks[i].Removable = false
		hooks[i].ID = string(Codex) + ":hook:" + hashes.Sha(hooks[i].ID+"|"+hooks[i].File)
	}
	return hooks
}

// tomlNode is a table, an array of tables, or a value.
type tomlNode struct {
	keys   []string
	fields map[string]*tomlNode
	items  []*tomlNode
	value  *ojson.Value
}

// child is the node at key, made when it is not there. In an array of tables that is a key of its last table.
func (n *tomlNode) child(key string) *tomlNode {
	if len(n.items) > 0 {
		n = n.items[len(n.items)-1]
	}
	next, ok := n.fields[key]
	if !ok {
		if n.fields == nil {
			n.fields = map[string]*tomlNode{}
		}
		next = &tomlNode{}
		n.fields[key] = next
		n.keys = append(n.keys, key)
	}
	return next
}

func (n *tomlNode) at(path []string) *tomlNode {
	for _, key := range path {
		n = n.child(key)
	}
	return n
}

func (n *tomlNode) json() ojson.Value {
	switch {
	case n.value != nil:
		return *n.value
	case n.items != nil:
		items := make([]ojson.Value, len(n.items))
		for i, item := range n.items {
			items[i] = item.json()
		}
		return ojson.Array(items...)
	}
	members := make([]ojson.Member, len(n.keys))
	for i, key := range n.keys {
		members[i] = ojson.Member{Key: key, Value: n.fields[key].json()}
	}
	return ojson.Object(members...)
}

// tableOfTOML is {"<name>": …} as a JSON file would hold it, whichever way the tables are written. complete is false when a
// value under it could not be read.
func tableOfTOML(doc toml.Document, name string) (config ojson.Value, complete bool) {
	root := &tomlNode{}
	complete = true
	inTable := func(path []string) bool { return len(path) > 0 && path[0] == name }
	header := 0
	table := root
	// headersUntil adds every header before a line, also one that nothing stands under: [[hooks.Stop]] before
	// [[hooks.Stop.hooks]], or [plugins."a@b"] alone.
	headersUntil := func(line int) {
		for ; header < len(doc.Tables) && doc.Tables[header].Line < line; header++ {
			h := doc.Tables[header]
			if !inTable(h.Path) {
				continue
			}
			table = root.at(h.Path)
			if h.IsArray {
				table.items = append(table.items, &tomlNode{})
			}
		}
	}
	for _, e := range doc.Entries {
		headersUntil(e.Line)
		switch {
		case inTable(e.Table):
		case len(e.Table) == 0 && inTable(e.KeyPath):
			table = root
		default:
			continue
		}
		if e.Value == nil {
			complete = false
			continue
		}
		value := jsonOfTOML(*e.Value)
		table.at(e.KeyPath).value = &value
	}
	headersUntil(math.MaxInt)
	return root.json(), complete
}

func jsonOfTOML(v toml.Value) ojson.Value {
	switch v.Kind {
	case toml.KindBool:
		return ojson.Bool(v.Bool)
	case toml.KindInteger:
		return ojson.Number(strconv.FormatInt(v.Int, 10))
	case toml.KindFloat:
		if math.IsInf(v.Float, 0) || math.IsNaN(v.Float) { // JSON has no such number
			return ojson.Null()
		}
		return ojson.Number(strconv.FormatFloat(v.Float, 'f', -1, 64))
	case toml.KindArray:
		items := make([]ojson.Value, len(v.Items))
		for i, item := range v.Items {
			items[i] = jsonOfTOML(item)
		}
		return ojson.Array(items...)
	case toml.KindTable:
		members := make([]ojson.Member, len(v.Pairs))
		for i, pair := range v.Pairs {
			members[i] = ojson.Member{Key: pair.Key, Value: jsonOfTOML(pair.Value)}
		}
		return ojson.Object(members...)
	}
	return ojson.String(v.Str)
}
