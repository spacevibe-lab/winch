package inventory

import (
	"strconv"
	"strings"
	"unicode"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/ojson"
)

// A hook that stands in a file but that its agent does not run. Claude Code turns all of them off at once
// (disableAllHooks); Codex all at once ([features] hooks = false), one by one, or until the person has reviewed one with
// /hooks ([hooks.state] of the global config.toml). Hooks of managed settings are not read, so nothing here is about them.

// OffWhy is why an agent does not run a hook.
type OffWhy string

const (
	OffAll       OffWhy = "all"       // every hook of the agent is off
	OffHook      OffWhy = "hook"      // this one is off
	OffUntrusted OffWhy = "untrusted" // Codex waits for a review
)

// HookOff says that an agent does not run a hook. File is the settings file that says so; for a hook that waits for a
// review it is the file where Codex would keep that review.
type HookOff struct {
	Why  OffWhy `json:"why"`
	File string `json:"file"`
	// RunsIn are the known projects whose own settings turn hooks on again, so that the hook runs there.
	RunsIn []string `json:"runsIn,omitempty"`
}

// hookPlace is where a hook stands in its file, as Codex counts: the group in the event and the handler in the group, those
// that are not listed included. source is what Codex calls the file when that is not its path: a plugin's.
type hookPlace struct {
	source         string
	group, handler int
}

// Claude Code.

// disablesHooks is the disableAllHooks of one settings file; nil when it does not say.
func disablesHooks(settings ojson.Value) *bool {
	v, _ := settings.Member("disableAllHooks")
	if on, ok := v.BoolValue(); ok {
		return &on
	}
	return nil
}

// claudeHooksOff collects disableAllHooks of the global settings and of the projects. Claude Code takes the value of the
// nearest file that has one: settings.local.json, settings.json of the project, then the global file.
type claudeHooksOff struct {
	global *HookOff
	runsIn []string
}

// project is what turns the hooks of one project off, nil when they run. files are its settings from the nearest on, by path.
func (c *claudeHooksOff) project(path string, files []settingsFile) *HookOff {
	for _, f := range files {
		if f.unread {
			return nil
		}
		off := disablesHooks(f.settings)
		switch {
		case off == nil:
			continue
		case *off:
			return &HookOff{Why: OffAll, File: f.path}
		}
		if c.global != nil {
			c.runsIn = append(c.runsIn, path)
		}
		return nil
	}
	if c.global == nil {
		return nil
	}
	return &HookOff{Why: OffAll, File: c.global.File}
}

type settingsFile struct {
	path     string
	settings ojson.Value
	unread   bool // it is there but could not be read, so it may turn hooks on or off
}

// Codex.

// codexHooksOff marks the hooks Codex does not run. nearest are the config.toml files whose [features] count, from the
// project's own on; global is the one that holds [hooks.state]. In doubt a hook is not marked.
func codexHooksOff(hooks []Hook, global codexConfig, nearest ...codexConfig) {
	var all *HookOff
	for _, config := range append(nearest, global) {
		if on := codexHooksFeature(config); on != nil {
			if !*on {
				all = &HookOff{Why: OffAll, File: config.file}
			}
			break
		}
		if config.reason != "" || config.doc.SkippedLines > 0 {
			break // it may say so in what was not read
		}
	}
	table, complete := tableOfTOML(global.doc, "hooks")
	inHooks, _ := table.Member("hooks")
	state, _ := inHooks.Member("state")
	complete = complete && global.reason == "" && global.doc.SkippedLines == 0
	for i := range hooks {
		if hooks[i].off = all; all != nil {
			continue
		}
		keys := codexStateKeys(hooks[i])
		var trusted bool
		for _, key := range keys {
			entry, _ := state.Member(key)
			enabled, _ := entry.Member("enabled")
			if on, ok := enabled.BoolValue(); ok && !on {
				hooks[i].off = &HookOff{Why: OffHook, File: global.file}
			}
			hash, _ := entry.Member("trusted_hash")
			if text, ok := hash.StringValue(); ok && text != "" {
				trusted = true
			}
		}
		// A hook that was edited since its review waits for another one. Codex sees that by its hash; that is not checked here,
		// because a hash made another way than the installed Codex makes it would call a hook that runs off.
		if hooks[i].off == nil && !trusted && complete && len(keys) > 0 {
			hooks[i].off = &HookOff{Why: OffUntrusted, File: global.file}
		}
	}
}

// codexHooksFeature is [features] hooks of one config.toml, codex_hooks in older ones; nil when it does not say.
func codexHooksFeature(config codexConfig) *bool {
	var on *bool
	for _, feature := range tableMembers(config, "features") {
		if value, ok := feature.Value.BoolValue(); ok && (feature.Key == "hooks" || feature.Key == "codex_hooks" && on == nil) {
			on = &value
		}
	}
	return on
}

// codexStateKeys are the names Codex may keep the state of a hook under: file, event, group and handler, as in
// "/Users/me/.codex/hooks.json:pre_tool_use:0:0". The file can be spelled with its links followed. None when the name Codex
// gives the source is not known.
func codexStateKeys(h Hook) []string {
	if h.place == nil {
		return nil
	}
	sources := []string{h.place.source}
	if h.place.source == "" {
		if h.Owner != "user" {
			return nil
		}
		sources = []string{h.File, fsx.RealPath(h.File)}
	}
	var out []string
	for _, source := range sources {
		out = append(out, source+":"+snakeCase(h.Event)+":"+strconv.Itoa(h.place.group)+":"+strconv.Itoa(h.place.handler))
	}
	return out
}

// snakeCase is PreToolUse as pre_tool_use.
func snakeCase(name string) string {
	var b strings.Builder
	for i, r := range name {
		if unicode.IsUpper(r) && i > 0 {
			b.WriteByte('_')
		}
		b.WriteRune(unicode.ToLower(r))
	}
	return b.String()
}
