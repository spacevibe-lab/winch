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

// codexInlineHooks are the hooks of config.toml. complete is false when some could not be read; a problem line says so.
func codexInlineHooks(root string, problems *[]string, otherTypes *int) (hooks []Hook, complete bool) {
	file := filepath.Join(root, "config.toml")
	data, ok := readData(file, maxJSONBytes+1)
	if !ok {
		if fsx.PathPresence(file) == fsx.Missing {
			return nil, true
		}
		*problems = append(*problems, file+" cannot be read, so the hooks in it cannot be shown.")
		return nil, false
	}
	if len(data) > maxJSONBytes {
		*problems = append(*problems, file+" is too large to read, so the hooks in it cannot be shown.")
		return nil, false
	}
	text := strings.TrimPrefix(textjs.Repair(string(data)), "\ufeff")
	doc := toml.Read(text)
	config, complete := tableOfTOML(doc, "hooks")
	// A line the reader skipped can be the header of a hook.
	complete = complete && (doc.SkippedLines == 0 || !strings.Contains(text, "hooks"))
	if !complete {
		*problems = append(*problems, file+" could not be understood completely, so some hooks in it may not be shown.")
	}
	hooks = parseHooks(config, Codex, nil, file, nil, problems, otherTypes)
	for i := range hooks {
		hooks[i].Removable = false
		// The same hook can stand in hooks.json too, and an id names one of them.
		hooks[i].ID = string(Codex) + ":hook:" + hashes.Sha(hooks[i].ID+"|"+file)
	}
	return hooks, complete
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

// tableOfTOML is {name: …} for one top-level table, as JSON would hold it, whichever way the tables are written.
// complete is false when a value under it could not be read.
func tableOfTOML(doc toml.Document, name string) (config ojson.Value, complete bool) {
	root := &tomlNode{}
	complete = true
	inTable := func(path []string) bool { return len(path) > 0 && path[0] == name }
	header := 0
	table := root
	for _, e := range doc.Entries {
		// Every header up to this entry, also one that nothing stands under: [[hooks.Stop]] before [[hooks.Stop.hooks]].
		for ; header < len(doc.Tables) && doc.Tables[header].Line < e.Line; header++ {
			h := doc.Tables[header]
			if !inTable(h.Path) {
				continue
			}
			table = root.at(h.Path)
			if h.IsArray {
				table.items = append(table.items, &tomlNode{})
			}
		}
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
