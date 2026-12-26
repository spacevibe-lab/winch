package mutate

import (
	"context"
	"path/filepath"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/hashes"
	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/mcp"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/toml"
	"winch.spacevibe.dev/core/internal/usage"
)

// MCP server writes (PD9, MS1, MS2; docs/internals/mcp.md): ~/.claude.json and Codex's config.toml, never a project's
// .mcp.json. Every write reads the server again under the lock, by its id. An op records what changed but never a
// value of the definition: Undo takes a removed definition from the saved copy of the file.

const (
	opMCP = "mcp-edited"

	mcpAdded   = "added"
	mcpRemoved = "removed"
	mcpOff     = "off" // Claude Code: the server's name was added to a project's disabledMcpServers
	mcpOn      = "on"
	mcpSwitch  = "switch" // Codex: enabled was written
)

const mcpChangedMessage = "This MCP server has already changed. Refresh the list."

// MCPCopyParams is the params of mcp.copy.
type MCPCopyParams struct {
	ID string    `json:"id"`
	To usage.CLI `json:"to"`
}

// MCPRemoveParams is the params of mcp.remove.
type MCPRemoveParams struct {
	ID     string            `json:"id"`
	Agents []usage.CLI       `json:"agents"`
	Expect *MCPRemovalExpect `json:"expect,omitempty"`
}

// MCPRemovalExpect is what the person was shown before a removal: the agents that keep the server. The files change outside
// Winch, so a removal that would leave it with others, or with none, is refused (409) instead of done unasked.
type MCPRemovalExpect struct {
	StillHave []string `json:"stillHave"`
}

// MCPEnabledParams is the params of mcp.setEnabled. Project is needed for Claude Code and refused for Codex.
type MCPEnabledParams struct {
	ID      string    `json:"id"`
	Agent   usage.CLI `json:"agent"`
	Project string    `json:"project,omitempty"`
	Enabled *bool     `json:"enabled"`
}

// MCPCopy is mcp.copy.
func (s *Service) MCPCopy(ctx context.Context, p MCPCopyParams) (EntryResult, error) {
	return s.mcpWrite(ctx, []usage.CLI{p.To}, func(tx *Tx) (Entry, error) { return tx.copyMCP(ctx, p.ID, p.To) })
}

// MCPRemove is mcp.remove.
func (s *Service) MCPRemove(ctx context.Context, p MCPRemoveParams) (EntryResult, error) {
	return s.mcpWrite(ctx, p.Agents, func(tx *Tx) (Entry, error) { return tx.removeMCP(ctx, p.ID, dedupe(p.Agents), p.Expect) })
}

// MCPSetEnabled is mcp.setEnabled.
func (s *Service) MCPSetEnabled(ctx context.Context, p MCPEnabledParams) (EntryResult, error) {
	return s.mcpWrite(ctx, []usage.CLI{p.Agent}, func(tx *Tx) (Entry, error) {
		if p.Enabled == nil {
			return Entry{}, coreerr.New("enabled is required.")
		}
		return tx.switchMCP(ctx, p.ID, p.Agent, p.Project, *p.Enabled)
	})
}

func (s *Service) mcpWrite(ctx context.Context, agents []usage.CLI, write func(tx *Tx) (Entry, error)) (EntryResult, error) {
	if err := ctx.Err(); err != nil {
		return EntryResult{}, err
	}
	if err := requireCLIs(agents); err != nil {
		return EntryResult{}, err
	}
	for _, agent := range agents {
		if agent != usage.Claude && agent != usage.Codex {
			return EntryResult{}, coreerr.New("An agent must be claude or codex.")
		}
	}
	entry, err := lockedContext(ctx, s.roots, func(tx *Tx) (Entry, error) {
		if err := tx.PrepareMutation(); err != nil {
			return Entry{}, err
		}
		return write(tx)
	})
	return EntryResult{Entry: entry.Ref()}, err
}

func (tx *Tx) findMCP(ctx context.Context, id string) (mcp.Server, mcp.Snapshot, error) {
	snap, err := mcp.Read(ctx, tx.r, nil)
	if err != nil {
		return mcp.Server{}, snap, err
	}
	server, ok := snap.Find(id)
	if !ok {
		return mcp.Server{}, snap, fail(mcpChangedMessage, coreerr.StatusConflict)
	}
	return server, snap, nil
}

func (tx *Tx) copyMCP(ctx context.Context, id string, to usage.CLI) (Entry, error) {
	server, snap, err := tx.findMCP(ctx, id)
	if err != nil {
		return Entry{}, err
	}
	source, target, understood := server.Claude, server.Codex, snap.CodexKnown
	if to == usage.Claude {
		source, target, understood = server.Codex, server.Claude, snap.ClaudeKnown
	}
	if server.Source != mcp.User || source == nil {
		return Entry{}, fail("This MCP server cannot be copied.", coreerr.StatusForbidden)
	}
	if target != nil {
		return Entry{}, fail(label(to)+" already has an MCP server named "+server.Name+".", coreerr.StatusConflict)
	}
	if !understood {
		return Entry{}, fail("Winch could not read all MCP servers of "+label(to)+", so nothing was copied.", coreerr.StatusConflict)
	}
	if !slices.Contains(snap.Agents, to) || (to == usage.Claude && !pathExists(tx.r.ClaudeState)) {
		return Entry{}, fail(label(to)+" has not been started on this Mac yet.", coreerr.StatusConflict)
	}
	converted := mcp.Convert(to.Other(), server.Name, source.Raw)
	if converted.Refused != "" {
		return Entry{}, fail(converted.Refused+", so it was not copied.", coreerr.StatusConflict)
	}
	path := []string{"mcpServers", server.Name}
	var edit *Op
	wrote := ""
	as := func(edit Op) []Op { return []Op{mcpOp(to, mcpAdded, path, edit, member("wrote", ojson.String(wrote)))} }
	text := "Copied the MCP server " + server.Name + " to " + label(to)
	tx.named(text)
	if to == usage.Claude {
		wrote = valueHash(converted.JSON)
		edit, err = tx.applyJSONAs(tx.r.ClaudeState, nil, func(doc *ojson.Document) (*ojson.Document, error) {
			if _, there := doc.Get(steps(path)...); there {
				return nil, fail(mcpChangedMessage, coreerr.StatusConflict)
			}
			return mcpLayout(doc.Set(steps(path), converted.JSON))
		}, as)
	} else {
		path[0] = "mcp_servers"
		edit, err = tx.applyTOML(func(data []byte) ([]byte, error) {
			next, err := toml.AppendTables(data, converted.Tables)
			if err != nil {
				return nil, err
			}
			table, err := toml.ExtractTable(next, path)
			wrote = hashes.SHA256Hex(table)
			return next, err
		}, as)
	}
	if err != nil {
		return Entry{}, err
	}
	if edit == nil {
		return Entry{}, fail(mcpChangedMessage, coreerr.StatusConflict)
	}
	return tx.RecordMutation(text, as(*edit))
}

// check refuses a removal that would leave the server with other agents than the person was shown.
func (e *MCPRemovalExpect) check(server mcp.Server, agents []usage.CLI) error {
	if e == nil {
		return nil
	}
	kept := []string{}
	if server.Claude != nil && !slices.Contains(agents, usage.Claude) {
		kept = append(kept, string(usage.Claude))
	}
	if server.Codex != nil && !slices.Contains(agents, usage.Codex) {
		kept = append(kept, string(usage.Codex))
	}
	if !sameSet(e.StillHave, kept) {
		return fail(server.Name+" changed since the list was read, so nothing was removed. Look at it again first.", coreerr.StatusConflict)
	}
	return nil
}

func (tx *Tx) removeMCP(ctx context.Context, id string, agents []usage.CLI, expect *MCPRemovalExpect) (Entry, error) {
	server, _, err := tx.findMCP(ctx, id)
	if err != nil {
		return Entry{}, err
	}
	if server.Source != mcp.User && server.Source != mcp.Local {
		return Entry{}, fail("Winch does not remove the MCP servers of a plugin or a shared project file.", coreerr.StatusForbidden)
	}
	if err := expect.check(server, agents); err != nil {
		return Entry{}, err
	}
	text := "Removed the MCP server " + server.Name + " from " + labels(agents)
	tx.named(text)
	var ops []Op
	for _, agent := range agents {
		entry := server.Claude
		if agent == usage.Codex {
			entry = server.Codex
		}
		if entry == nil {
			return Entry{}, tx.afterRollback(ops, fail(mcpChangedMessage, coreerr.StatusConflict))
		}
		path := []string{"mcpServers", server.Name}
		as := func(edit Op) []Op { return []Op{mcpOp(agent, mcpRemoved, path, edit)} }
		var edit *Op
		if agent == usage.Claude {
			if server.Source == mcp.Local {
				path = append([]string{"projects", server.Project}, path...)
			}
			edit, err = tx.applyJSONAs(tx.r.ClaudeState, nil, func(doc *ojson.Document) (*ojson.Document, error) {
				// This edit may have waited seconds for Claude Code's own lock, and Codex's file can have changed meanwhile.
				if expect != nil {
					server, _, err := tx.findMCP(ctx, id)
					if err != nil {
						return nil, err
					}
					if err := expect.check(server, agents); err != nil {
						return nil, err
					}
				}
				next, err := mcpLayout(doc.Remove(steps(path)))
				if err != nil {
					return nil, err
				}
				if _, twice := next.Get(steps(path)...); twice {
					return nil, fail("~/.claude.json has two MCP servers named "+server.Name+". Take one out by hand first.", coreerr.StatusConflict)
				}
				return next, nil
			}, as)
		} else {
			path[0] = "mcp_servers"
			edit, err = tx.applyTOML(func(data []byte) ([]byte, error) {
				next, _, err := toml.RemoveTable(data, path)
				return next, err
			}, as)
		}
		if err == nil && edit == nil {
			err = fail(mcpChangedMessage, coreerr.StatusConflict)
		}
		if err != nil {
			return Entry{}, tx.afterRollback(ops, err)
		}
		ops = append(ops, as(*edit)...)
	}
	return tx.RecordMutation(text, ops)
}

func (tx *Tx) switchMCP(ctx context.Context, id string, agent usage.CLI, project string, enabled bool) (Entry, error) {
	server, snap, err := tx.findMCP(ctx, id)
	if err != nil {
		return Entry{}, err
	}
	word := "Turned off"
	if enabled {
		word = "Turned on"
	}
	if agent == usage.Codex {
		if project != "" {
			return Entry{}, coreerr.New("Codex turns an MCP server on or off everywhere, not in one project.")
		}
		if server.Codex == nil || (server.CodexState == mcp.On) == enabled {
			return Entry{}, fail(mcpChangedMessage, coreerr.StatusConflict)
		}
		had := ojson.Null()
		if v, ok := server.Codex.Raw.Member("enabled"); ok {
			if _, isBool := v.BoolValue(); !isBool {
				return Entry{}, fail("Winch cannot read whether Codex has this MCP server turned on. Nothing was changed.", coreerr.StatusConflict)
			}
			had = v
		}
		path := []string{"mcp_servers", server.Name}
		as := func(edit Op) []Op {
			return []Op{mcpOp(agent, mcpSwitch, path, edit, member("had", had), member("now", ojson.Bool(enabled)))}
		}
		text := word + " the MCP server " + server.Name + " in Codex"
		tx.named(text)
		edit, err := tx.applyTOML(func(data []byte) ([]byte, error) { return toml.SetBool(data, path, "enabled", enabled) }, as)
		if err != nil {
			return Entry{}, err
		}
		if edit == nil {
			return Entry{}, fail(mcpChangedMessage, coreerr.StatusConflict)
		}
		return tx.RecordMutation(text, as(*edit))
	}

	if server.Claude == nil || server.Source == mcp.Shared || (server.Source == mcp.Local && server.Project != project) {
		return Entry{}, fail("Winch cannot turn this MCP server on or off there.", coreerr.StatusForbidden)
	}
	if !slices.Contains(snap.Projects, project) {
		return Entry{}, fail("Claude Code does not know that project.", coreerr.StatusNotFound)
	}
	off := server.ClaudeState == mcp.Off || slices.Contains(server.OffIn, project)
	if off != enabled {
		return Entry{}, fail(mcpChangedMessage, coreerr.StatusConflict)
	}
	change := mcpOff
	if enabled {
		change = mcpOn
	}
	path := []string{"projects", project, "disabledMcpServers"}
	as := func(edit Op) []Op {
		return []Op{mcpOp(agent, change, path, edit, member("token", ojson.String(server.Token())))}
	}
	text := word + " the MCP server " + server.Name + " in " + filepath.Base(project)
	tx.named(text)
	edit, err := tx.applyJSONAs(tx.r.ClaudeState, nil, func(doc *ojson.Document) (*ojson.Document, error) {
		return listed(doc, path, server.Token(), !enabled)
	}, as)
	if err != nil {
		return Entry{}, err
	}
	if edit == nil {
		return Entry{}, fail(mcpChangedMessage, coreerr.StatusConflict)
	}
	return tx.RecordMutation(text, as(*edit))
}

// listed puts the token in the list at path, or takes every copy of it out.
func listed(doc *ojson.Document, path []string, token string, in bool) (*ojson.Document, error) {
	at := steps(path)
	value, _ := doc.Get(at...)
	items, isList := value.ArrayValue()
	if in {
		for _, item := range items {
			if s, ok := item.StringValue(); ok && s == token {
				return doc, nil
			}
		}
		return mcpLayout(doc.Append(ojson.String(token), at))
	}
	if !isList {
		return doc, nil
	}
	for i, item := range slices.Backward(items) {
		if s, ok := item.StringValue(); ok && s == token {
			var err error
			if doc, err = mcpLayout(doc.Remove(append(slices.Clone(at), ojson.Index(i)))); err != nil {
				return nil, err
			}
		}
	}
	return doc, nil
}

func steps(path []string) []ojson.Step {
	out := make([]ojson.Step, len(path))
	for i, key := range path {
		out[i] = ojson.Key(key)
	}
	return out
}

func mcpLayout(doc *ojson.Document, err error) (*ojson.Document, error) {
	if err != nil {
		return nil, fail("The MCP servers in ~/.claude.json have an unexpected layout. Nothing was changed.", coreerr.StatusConflict)
	}
	return doc, nil
}

// applyTOML edits Codex's config.toml. Whatever the editor cannot do safely is refused with one sentence.
func (tx *Tx) applyTOML(change func(data []byte) ([]byte, error), as func(edit Op) []Op) (*Op, error) {
	return tx.applyAs(inventory.CodexConfig(tx.r), nil, func(text *string) (*string, error) {
		next, err := change([]byte(deref(text)))
		if err != nil {
			return nil, fail("Winch cannot change this MCP server in Codex's config.toml safely, because of the way the file is written. Nothing was changed.", coreerr.StatusConflict)
		}
		if text == nil && len(next) == 0 {
			return nil, nil // no file, and nothing to put in one
		}
		out := string(next)
		return &out, nil
	}, as)
}

func valueHash(v ojson.Value) string {
	text, err := ojson.Pretty(v)
	if err != nil {
		return ""
	}
	return hashes.SHA256Hex([]byte(text))
}

func mcpOp(agent usage.CLI, change string, path []string, restore Op, more ...ojson.Member) Op {
	keys := make([]ojson.Value, len(path))
	for i, key := range path {
		keys[i] = ojson.String(key)
	}
	members := []ojson.Member{
		member("type", ojson.String(opMCP)), member("agent", ojson.String(string(agent))), member("change", ojson.String(change)),
		member("path", ojson.Array(keys...)),
	}
	members = append(members, more...)
	return Op{ojson.Object(append(members, member("restore", restore.JSON))...)}
}

// undoMCP puts the file back byte for byte while it still holds what the edit wrote. Claude Code rewrites ~/.claude.json
// all the time, so after that only this one change is reversed, and only when the server is still as the edit left it. Undo of
// a copy never takes the last copy: Remove asks about that one first (AT3).
func (tx *Tx) undoMCP(op Op) (putBack, error) {
	restore, ok := op.restoreOp()
	if !ok {
		return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
	}
	pathValue, _ := op.JSON.Member("path")
	items, _ := pathValue.ArrayValue()
	var path []string
	for _, item := range items {
		key, _ := item.StringValue()
		path = append(path, key)
	}
	agent, _ := op.str("agent")
	change, _ := op.str("change")
	backup, _ := restore.str("backup")
	if !mcpPath(agent, change, path) {
		return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
	}
	edited, err := opField(restore, "file")
	if err != nil {
		return nil, err
	}
	var back putBack
	var last error
	// Asked once the lock is held, because the other agent's file can change during the wait for it.
	notLast := func() error {
		if change == mcpAdded {
			last = tx.refuseLastMCP(agent, path[1])
		}
		return last
	}
	err = tx.withFileLock(edited, func() error {
		if err := notLast(); err != nil {
			return err
		}
		back, err = tx.undoFileEditLocked(restore, edited)
		return err
	})
	if err == nil || last != nil || statusOf(err) != coreerr.StatusConflict || tx.stateBusy {
		return back, err
	}
	savedCopy := func() ([]byte, error) {
		data, err := readRegular(backup, -1)
		if err != nil {
			return nil, fail("The saved copy of the MCP server is gone, so it was left alone.", coreerr.StatusConflict)
		}
		return data, nil
	}
	file := tx.r.ClaudeState
	if agent == string(usage.Codex) {
		file = inventory.CodexConfig(tx.r)
	}
	return tx.reversible(func() (*Op, error) {
		if agent == string(usage.Codex) {
			if err := notLast(); err != nil {
				return nil, err
			}
			return tx.applyTOMLUndo(op, change, path, savedCopy)
		}
		return tx.ApplyJSON(file, nil, func(doc *ojson.Document) (*ojson.Document, error) {
			if err := notLast(); err != nil {
				return nil, err
			}
			return undoMCPJSON(doc, op, change, path, savedCopy)
		})
	})
}

// refuseLastMCP refuses when the agent has the server and the other one does not. A file that cannot be read may hold it or
// not, so it counts as the worse case: Undo has no limit on the size of a file, the read of the servers has one.
func (tx *Tx) refuseLastMCP(agent, name string) error {
	snap, err := mcp.Read(context.Background(), tx.r, nil)
	if err != nil {
		return err
	}
	server, _ := snap.Find(mcp.Server{Source: mcp.User, Name: name}.ID())
	cli := usage.CLI(agent)
	own, ownRead, other, otherRead := server.Claude, snap.ClaudeKnown, server.Codex, snap.CodexKnown
	if cli == usage.Codex {
		own, ownRead, other, otherRead = other, otherRead, own, ownRead
	}
	if other != nil || (own == nil && ownRead) {
		return nil
	}
	const instead = " To take it out all the same, use Remove on the MCP servers page."
	unread := func(cli usage.CLI, next string) error {
		return fail("Winch could not read whether "+label(cli)+" still has "+name+", so Undo could take its last copy."+next, coreerr.StatusConflict)
	}
	switch {
	case own == nil: // the page has no row to remove it from
		return unread(cli, " Undo again when its file can be read.")
	case !otherRead:
		return unread(cli.Other(), instead)
	}
	return fail("Only "+label(cli)+" has "+name+" now, so Undo would take its last copy."+instead, coreerr.StatusConflict)
}

// mcpPath: a journal is a file anyone can edit, so Undo edits only the places these writes touch.
func mcpPath(agent, change string, path []string) bool {
	if agent == string(usage.Codex) {
		return len(path) == 2 && path[0] == "mcp_servers" && (change == mcpAdded || change == mcpRemoved || change == mcpSwitch)
	}
	switch change {
	case mcpAdded:
		return len(path) == 2 && path[0] == "mcpServers"
	case mcpRemoved:
		return (len(path) == 2 && path[0] == "mcpServers") || (len(path) == 4 && path[0] == "projects" && path[2] == "mcpServers")
	case mcpOn, mcpOff:
		return len(path) == 3 && path[0] == "projects" && path[2] == "disabledMcpServers"
	}
	return false
}

func undoMCPJSON(doc *ojson.Document, op Op, change string, path []string, savedCopy func() ([]byte, error)) (*ojson.Document, error) {
	at := steps(path)
	now, there := doc.Get(at...)
	switch change {
	case mcpAdded:
		if !there {
			return doc, nil
		}
		if wrote, _ := op.str("wrote"); wrote != valueHash(now) {
			return nil, mcpSinceError()
		}
		return mcpLayout(doc.Remove(at))
	case mcpRemoved:
		if there {
			return nil, mcpBackError()
		}
		data, err := savedCopy()
		if err != nil {
			return nil, err
		}
		old, err := ParseObject(strings.ToValidUTF8(string(data), ""), "The saved copy")
		if err != nil {
			return nil, err
		}
		value, ok := old.Get(at...)
		if !ok {
			return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
		}
		return mcpLayout(doc.Set(at, value))
	}
	token, ok := op.str("token")
	if !ok {
		return nil, fail(unknownEntryMessage, coreerr.StatusBadRequest)
	}
	return listed(doc, path, token, change == mcpOn)
}

func (tx *Tx) applyTOMLUndo(op Op, change string, path []string, savedCopy func() ([]byte, error)) (*Op, error) {
	var refusal error
	edit, err := tx.applyTOML(func(data []byte) ([]byte, error) {
		table, tableErr := toml.ExtractTable(data, path)
		switch change {
		case mcpAdded:
			if tableErr == toml.ErrTableMissing {
				return data, nil
			}
			if wrote, _ := op.str("wrote"); tableErr == nil && wrote != hashes.SHA256Hex(table) {
				refusal = mcpSinceError()
				return nil, refusal
			}
			next, _, err := toml.RemoveTable(data, path)
			return next, err
		case mcpRemoved:
			if tableErr == nil {
				refusal = mcpBackError()
				return nil, refusal
			}
			old, err := savedCopy()
			if err != nil {
				refusal = err
				return nil, err
			}
			raw, err := toml.ExtractTable(old, path)
			if err != nil {
				return nil, err
			}
			return toml.AppendRaw(data, path, raw)
		}
		nowValue, _ := op.JSON.Member("now")
		wrote, _ := nowValue.BoolValue()
		if current, ok := toml.Read(strings.TrimPrefix(string(data), "\ufeff")).Value(path, "enabled"); !ok || current.Kind != toml.KindBool || current.Bool != wrote {
			refusal = mcpSinceError()
			return nil, refusal
		}
		had, _ := op.JSON.Member("had")
		if on, isBool := had.BoolValue(); isBool {
			return toml.SetBool(data, path, "enabled", on)
		}
		return toml.RemoveKey(data, path, "enabled")
	}, nil)
	if err != nil && refusal != nil {
		return nil, refusal
	}
	return edit, err
}

func mcpSinceError() error {
	return fail("The MCP server changed since this edit, so it was left alone.", coreerr.StatusConflict)
}

func mcpBackError() error {
	return fail("This MCP server is already back. Undo the later change first.", coreerr.StatusConflict)
}

// restoreOp is the file edit inside a hook or MCP op.
func (o Op) restoreOp() (Op, bool) {
	restore, ok := o.JSON.Member("restore")
	if !ok || restore.Kind() != ojson.KindObject {
		return Op{}, false
	}
	r := Op{restore}
	return r, r.Type() == "file-edited"
}

// checkMCP is containment.checkOp for an MCP op.
func (c *containment) checkMCP(op Op) error {
	restore, ok := op.restoreOp()
	if !ok {
		return fail(unknownEntryMessage, coreerr.StatusBadRequest)
	}
	file, _ := restore.str("file")
	want := c.r.ClaudeState
	if agent, _ := op.str("agent"); agent == string(usage.Codex) {
		want = inventory.CodexConfig(c.r)
	}
	if roots.ResolvedPath(file) != roots.ResolvedPath(want) {
		return fail(outsideManagedMessage, coreerr.StatusBadRequest)
	}
	return c.checkOp(restore)
}
