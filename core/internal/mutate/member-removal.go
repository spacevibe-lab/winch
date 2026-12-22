package mutate

import (
	"path/filepath"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/cliregistry"
	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/hashes"
	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/textjs"
	"winch.spacevibe.dev/core/internal/usage"
)

// What the per-CLI writes (per-cli.go, remove-many.go) share: which CLIs a call names, which members go when a member
// goes, who loses the item, and the removal itself. The rules are the readers map's (docs/internals/inventory.md
// #readers-map): removing a member takes what is at its place (a link, or the folder or file itself), and every member
// that stands on that place goes with it, because it would dangle.

// msgNotAKnownCLI is the 400 for a CLI id the write methods cannot write for.
const msgNotAKnownCLI = "That CLI is not one Winch can change."

// writableCLIs checks the CLI ids of a call: at least one, each a registry CLI Winch has folders for (Claude Code
// and Codex today), in the order given with repeats dropped.
func writableCLIs(ids []string) ([]usage.CLI, error) {
	if err := need(len(ids) > 0, "Pick at least one CLI."); err != nil {
		return nil, err
	}
	var out []usage.CLI
	for _, id := range ids {
		cli := usage.CLI(id)
		if _, ok := cliregistry.Lookup(cliregistry.ID(id)); !ok || (cli != inventory.Claude && cli != inventory.Codex) {
			return nil, coreerr.New(msgNotAKnownCLI)
		}
		if !slices.Contains(out, cli) {
			out = append(out, cli)
		}
	}
	return out, nil
}

// idLabels is labels for registry ids.
func idLabels(ids []string) string {
	clis := make([]usage.CLI, len(ids))
	for i, id := range ids {
		clis[i] = usage.CLI(id)
	}
	return labels(clis)
}

func isLinkMember(item inventory.Item) bool { return item.Owner == "link" }

// place is where the member itself is, with its folder resolved: one entry reached by two spellings has one place.
func place(item inventory.Item) string {
	if len(item.Trail) == 0 {
		return item.RealPath
	}
	return item.Trail[0]
}

func within(path, folder string) bool { return path == folder || strings.HasPrefix(path, folder+"/") }

// standsOn is true when what has this trail (or, without one, this real path) breaks once gone is removed: it is there,
// under it, or reached through a link that is.
func standsOn(trail []string, realPath string, gone inventory.Item) bool {
	if len(trail) == 0 {
		return within(realPath, place(gone))
	}
	return slices.ContainsFunc(trail, func(p string) bool { return within(p, place(gone)) })
}

// readersOf are the registry ids that read any of the members, in registry order.
func readersOf(m inventory.Members, members []inventory.Item) []string {
	seen := map[string]bool{}
	for _, item := range members {
		for _, id := range m.Readers(item.Folder) {
			seen[id] = true
		}
	}
	var out []string
	for _, c := range cliregistry.All() {
		if seen[string(c.ID)] {
			out = append(out, string(c.ID))
		}
	}
	return out
}

// readBy are the members of the row that the CLI reads.
func readBy(m inventory.Members, row []inventory.Item, cli string) []inventory.Item {
	var out []inventory.Item
	for _, item := range row {
		if slices.Contains(m.Readers(item.Folder), cli) {
			out = append(out, item)
		}
	}
	return out
}

// expandRemoval is chosen plus every member of all that stands on one that goes and would dangle, in the order of all.
func expandRemoval(all, chosen []inventory.Item) []inventory.Item {
	take := map[string]bool{}
	for next := chosen; len(next) > 0; {
		gone := next[0]
		next = next[1:]
		take[gone.ID] = true
		for _, item := range all {
			if !take[item.ID] && standsOn(item.Trail, item.RealPath, gone) {
				take[item.ID] = true
				next = append(slices.Clone(next), item)
			}
		}
	}
	var out []inventory.Item
	for _, item := range all {
		if take[item.ID] {
			out = append(out, item)
		}
	}
	return out
}

// requireNoFolderOn refuses a removal that would take a whole skills or agents folder (or a hook file) along: one that
// is inside a member that goes, or is reached through it.
func requireNoFolderOn(m inventory.Members, going []inventory.Item) error {
	for _, gone := range going {
		for _, f := range m.Folders {
			if standsOn(f.Trail, f.RealPath, gone) {
				return fail(f.Path+" is reached through "+hashes.Bare(gone.Name)+", so removing it would take everything there too. Nothing was changed.", coreerr.StatusConflict)
			}
		}
	}
	return nil
}

// sharedFileRefusal is the 409 for a file read by more CLIs than the call names. It names every reader.
func sharedFileRefusal(name string, readers []string, ask string) error {
	return fail(name+" is one file that "+idLabels(readers)+" read, so "+ask+" Nothing was changed.", coreerr.StatusConflict)
}

// lostAndKept says, for every registry CLI that reads the row, whether it loses the item once gone (ids) is removed or
// still has it, in registry order. A hidden CLI counts like any other (spec "Show in Settings › CLIs").
func lostAndKept(m inventory.Members, row []inventory.Item, gone map[string]bool) (lost, kept []string) {
	for _, c := range cliregistry.All() {
		read := readBy(m, row, string(c.ID))
		if len(read) == 0 {
			continue
		}
		if slices.IndexFunc(read, func(item inventory.Item) bool { return !gone[item.ID] }) < 0 {
			lost = append(lost, string(c.ID))
		} else {
			kept = append(kept, string(c.ID))
		}
	}
	return lost, kept
}

// requireMemberRemovable is requireRemovable for a member that goes with another one: a plugin copy of the same item is
// never taken away by a per-CLI write.
func requireMemberRemovable(item inventory.Item) error {
	if item.Removable {
		return nil
	}
	if item.Scope == inventory.ScopeProject {
		return requireRemovable(false, item.Scope)
	}
	return fail(label(item.CLI)+" also reads "+hashes.Bare(item.Name)+" from a plugin, so Winch cannot take it away. Remove the plugin instead.", coreerr.StatusForbidden)
}

// memberBase is the CLI folder the member sits directly in: the CLI's own skills or agents folder, or for a Codex skill
// also the shared ~/.agents/skills. The path must be a direct child of that folder lexically, and its parent must be
// that folder once links are followed, so a link in the middle of the path cannot send the removal anywhere else. The
// member itself may be a link (it is unlinked, never followed).
func (tx *Tx) memberBase(item inventory.Item) error {
	cli := tx.cliRoots(item.CLI)
	bases := []string{cli.Agents}
	if item.Kind == inventory.KindSkill {
		bases = []string{cli.Skills}
		if item.CLI == inventory.Codex && tx.r.AgentsSkills != "" {
			bases = append(bases, tx.r.AgentsSkills)
		}
	}
	path := textjs.Normalize(item.Path)
	for _, base := range bases {
		if base == "" {
			continue
		}
		if filepath.Dir(path) == textjs.Normalize(base) && strings.HasPrefix(path, textjs.Normalize(base)+"/") &&
			roots.ResolvedPath(filepath.Dir(path)) == roots.ResolvedPath(base) {
			return nil
		}
	}
	return fail("Refusing a path outside the CLI folder.", coreerr.StatusForbidden)
}

// removeMembers removes the members, every check first: each path must pass memberBase. Then every place goes once, the
// links first (unlinked, their text kept), then the files and folders (to the trash). Other spellings of a place
// go along. A failed step puts back what this call already removed.
func (tx *Tx) removeMembers(members []inventory.Item) ([]Op, error) {
	for _, item := range members {
		if err := tx.memberBase(item); err != nil {
			return nil, err
		}
	}
	var links, files []string
	done := map[string]bool{}
	for _, item := range members {
		at := place(item)
		if done[at] {
			continue
		}
		done[at] = true
		// The spelling that is the place itself, when there is one, so the journal names the real folder.
		pick := item.Path
		for _, other := range members {
			if place(other) == at && textjs.Normalize(other.Path) == at {
				pick = other.Path
				break
			}
		}
		if isLinkMember(item) {
			links = append(links, pick)
		} else {
			files = append(files, pick)
		}
	}
	var ops []Op
	for _, path := range append(links, files...) {
		op, err := removePath(tx.r, path)
		if err != nil {
			return nil, tx.afterRollback(ops, err)
		}
		ops = append(ops, op)
	}
	return ops, nil
}
