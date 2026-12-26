package inventory

import (
	"slices"
	"time"

	"winch.spacevibe.dev/core/internal/cliregistry"
	"winch.spacevibe.dev/core/internal/usage"
)

// GlobalScope is the countsByScope key of user-level configuration.
const GlobalScope = "global"

// RowFlags are the chips a matrix row sets: One (present in one CLI only), NeverRan and Dead. They are the
// filter counts over that row's members, each count above zero.
type RowFlags struct {
	One      bool `json:"one"`
	NeverRan bool `json:"neverRan"`
	Dead     bool `json:"dead"`
}

// LoadoutRows is the loadout.rows result: one inventory read with the usage state attached (the two-CLI cells
// and the cliCells keyed by registry id), the filter counts of every scope, and the flags of every row key.
// Grouping rows by key, sorting and labels stay in the shell. Problems are the raw sentences; the shell shortens the home folder in them.
type LoadoutRows struct {
	// Usage is "scanning" until a scan has finished in this process, then "ready".
	Usage         string                  `json:"usage"`
	Items         []Item                  `json:"items"`
	Hooks         []Hook                  `json:"hooks"`
	Problems      []string                `json:"problems"`
	Events        map[string][]string     `json:"events"`
	Roots         map[string]string       `json:"roots"`
	CountsByScope map[string]FilterCounts `json:"countsByScope"`
	RowFlags      map[string]RowFlags     `json:"rowFlags"`
	// Folders is the readers map: every folder a row lives in and every installed CLI's own global folders, with the
	// CLIs that read each one, sorted by path. Each item and hook names its entry by Folder (readers-map.go).
	Folders []Folder `json:"folders"`
	// ExtraItems and ExtraProblems are what the v5 fields leave out until RB-X1 (plan AR1): today the Codex skills of
	// ~/.agents/skills and the lines about that folder. Items, cells, CountsByScope, RowFlags and Problems are exactly
	// what they were without that folder; cliCells count the extra items. Never null.
	ExtraItems    []Item   `json:"extraItems"`
	ExtraProblems []string `json:"extraProblems"`
	// Unreadable says, by registry id, for which kinds some of the CLI's folders or files could not be read. A CLI that
	// has an item may then hold another copy no row lists. One without it has the cliCell unknown when a folder or hook file
	// could not be read, and missing when only single files could not. Omitted when empty.
	Unreadable map[string][]Kind `json:"unreadable,omitempty"`
}

// BuildLoadoutRows is LoadoutData.build and the per-row flags of LoadoutRows.build, from one raw snapshot and
// one usage state, with the cliCells of the CLI registry and the readers map on every row. Pure apart from file
// mtimes and the real paths of folders and items.
func BuildLoadoutRows(raw Snapshot, in usage.Input, now time.Time) LoadoutRows {
	return buildLoadoutRows(raw, in, now, nil, cliregistry.All())
}

// buildLoadoutRows is BuildLoadoutRows with the first-seen times of the store (ms by item id; see attachUsage)
// and the registry whose CLIs get a cliCell.
func buildLoadoutRows(raw Snapshot, in usage.Input, now time.Time, firstSeen map[string]float64, registry []cliregistry.CLI) LoadoutRows {
	attached := attachUsage(raw, &in, now, firstSeen, registry)
	readers := readersMap(raw.folders, attached.Items, attached.shared, attached.Hooks, registry)
	attached.Items, attached.Hooks = readers.items, readers.hooks
	for i := range attached.Hooks {
		attached.Hooks[i].Off = attached.Hooks[i].off
	}
	extraProblems := slices.Clone(raw.sharedProblems)
	if extraProblems == nil {
		extraProblems = []string{}
	}

	scopes := []string{GlobalScope}
	var projects []string
	for _, item := range attached.Items {
		if item.Project != nil {
			projects = append(projects, *item.Project)
		}
	}
	for _, hook := range attached.Hooks {
		if hook.Project != nil {
			projects = append(projects, *hook.Project)
		}
	}
	slices.Sort(projects)
	scopes = append(scopes, slices.Compact(projects)...)

	counts := make(map[string]FilterCounts, len(scopes))
	for _, scope := range scopes {
		var project *string
		if scope != GlobalScope {
			project = &scope
		}
		var items []Item
		for _, item := range attached.Items {
			if sameProject(item.Project, project) {
				items = append(items, item)
			}
		}
		var hooks []Hook
		for _, hook := range attached.Hooks {
			if sameProject(hook.Project, project) {
				hooks = append(hooks, hook)
			}
		}
		counts[scope] = FilterCountsOf(items, hooks)
	}

	byKey := map[string][]FilterRow{}
	for _, item := range attached.Items {
		byKey[item.Key()] = append(byKey[item.Key()], ItemFilterRow(item))
	}
	for _, hook := range attached.Hooks {
		byKey[hook.Key()] = append(byKey[hook.Key()], HookFilterRow(hook))
	}
	flags := make(map[string]RowFlags, len(byKey))
	for key, rows := range byKey {
		c := FilterCountsOfRows(rows)
		flags[key] = RowFlags{One: c.Only.Claude+c.Only.Codex > 0, NeverRan: c.NeverRan > 0, Dead: c.Dead > 0}
	}

	return LoadoutRows{
		Usage: in.State, Items: attached.Items, Hooks: attached.Hooks, Problems: attached.Problems,
		Events: attached.Events, Roots: attached.Roots, CountsByScope: counts, RowFlags: flags, Folders: readers.folders,
		ExtraItems: readers.extra, ExtraProblems: extraProblems, Unreadable: raw.unreadable.and(raw.unreadFiles).wire(),
	}
}

func sameProject(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}
