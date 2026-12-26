package inventory

import (
	"cmp"
	"context"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/textjs"
)

// Besides its own two hook files, Codex runs the hooks of the projects it trusts and of its plugins. Both are read-only in
// Winch, like Claude Code's. The rules are those of codex-rs: config/src/loader (projects, trust, worktrees),
// core-plugins/src/loader.rs and core-plugin-common/src/installed.rs (plugins).

// codexProjectHooks are the hooks in the .codex folder of each project config.toml marks as trusted. Codex ignores those of
// any other project, so they are not listed. A .codex below the trusted folder is not looked for.
func codexProjectHooks(ctx context.Context, root string, config codexConfig, problems *[]string, otherTypes *int) (out []Hook, err error) {
	global := fsx.RealPath(root)
	seen := map[string]struct{}{}
	for _, path := range trustedCodexProjects(config) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if len(seen) >= MaxProjects {
			break
		}
		if fsx.PathPresence(textjs.JoinPath(path, ".codex")) == fsx.Missing {
			continue
		}
		// In a linked worktree Codex takes the hooks of the main checkout.
		project := mainCheckout(path)
		dir := textjs.JoinPath(project, ".codex")
		real := fsx.RealPath(dir)
		if _, dup := seen[real]; dup || real == global {
			continue
		}
		seen[real] = struct{}{}
		if fsx.PathPresence(dir) == fsx.Unknown || isUnreadableFolder(dir) {
			*problems = append(*problems, dir+" cannot be read, so its hooks cannot be shown.")
			continue
		}
		file := textjs.JoinPath(dir, "hooks.json")
		content, status := readJSON(file)
		var fromFile []Hook
		if status == jsonValue {
			fromFile = codexHookFile(content, nil, file, &project, problems, otherTypes)
		} else if reason := unusableReason(status); reason != "" {
			*problems = append(*problems, file+" "+reason+", so its hooks cannot be shown.")
		}
		own := readCodexConfig(dir)
		inline, _ := codexInlineHooks(own, &project, problems, otherTypes)
		found := append(fromFile, inline...)
		codexHooksOff(found, config, own)
		out = append(out, found...)
	}
	return out, nil
}

// trustedCodexProjects are the folders of config.toml's projects table with trust_level "trusted", in file order. Codex
// looks a folder up by its exact path, so a key spelled another way trusts nothing.
func trustedCodexProjects(config codexConfig) []string {
	var out []string
	for _, project := range tableMembers(config, "projects") {
		level, _ := project.Value.Member("trust_level")
		if text, ok := level.StringValue(); ok && text == "trusted" && strings.HasPrefix(project.Key, "/") && textjs.Normalize(project.Key) == project.Key {
			out = append(out, project.Key)
		}
	}
	return out
}

// tableMembers are the keys of one top-level table of config.toml, none when it is not there.
func tableMembers(config codexConfig, name string) []ojson.Member {
	doc, _ := tableOfTOML(config.doc, name)
	table, _ := doc.Member(name)
	members, _ := table.ObjectValue()
	return members
}

// mainCheckout is the folder of the main checkout that stands for path when path is in a linked git worktree, and path itself
// for any other folder. The .git of a linked worktree is a file that names a folder in the main checkout's .git, and that
// folder names the file back; without that a .git file could point at the hooks of any project.
func mainCheckout(path string) string {
	top := path
	for fsx.PathPresence(textjs.JoinPath(top, ".git")) == fsx.Missing {
		if top == "/" {
			return path
		}
		top = filepath.Dir(top)
	}
	pointer := textjs.JoinPath(top, ".git")
	text, ok := readText(pointer, itemFileBytes)
	if !ok {
		return path
	}
	target, ok := strings.CutPrefix(trimSpace(text), "gitdir:")
	if !ok {
		return path
	}
	target = under(top, trimSpace(target))
	main, _, linked := strings.Cut(target, "/.git/worktrees/")
	back, ok := readText(textjs.JoinPath(target, "gitdir"), itemFileBytes)
	if !linked || main == "" || !ok || fsx.RealPath(under(target, trimSpace(back))) != fsx.RealPath(pointer) {
		return path
	}
	return filepath.Join(main, strings.TrimPrefix(path, top))
}

// under is path, from base when it is relative.
func under(base, path string) string {
	if filepath.IsAbs(path) {
		return filepath.Clean(path)
	}
	return filepath.Join(base, path)
}

// codexHookFile are the hooks of a project's or a plugin's hook file as Codex loads them. Such a file is often written for
// Claude Code: Codex passes over events it does not have, and refuses the whole file for what it cannot place. A file it
// refuses gives no hooks and a problem line.
func codexHookFile(found ojson.Value, owner *string, file string, project *string, problems *[]string, otherTypes *int) []Hook {
	if reason := codexRefuses(found); reason != "" {
		*problems = append(*problems, file+" is ignored by Codex because "+reason+", so its hooks are not shown.")
		return nil
	}
	all, _ := found.Member("hooks")
	var known []ojson.Member
	for _, event := range Events()[string(Codex)] {
		if groups, ok := all.Member(event); ok {
			known = append(known, ojson.Member{Key: event, Value: groups})
		}
	}
	found = ojson.Object(ojson.Member{Key: "hooks", Value: ojson.Object(known...)})
	return parseHooks(found, Codex, owner, file, project, problems, otherTypes)
}

// codexRefuses says why Codex refuses a hooks file, "" when nothing here says so. It checks the fields Winch reads; the whole
// shape is HooksFile, MatcherGroup and HookHandlerConfig in codex-rs.
func codexRefuses(found ojson.Value) string {
	const shape = "one of its hooks is not written the way Codex reads it"
	members, ok := found.ObjectValue()
	if !ok {
		return "it is not an object"
	}
	for _, m := range members {
		if m.Key != "hooks" && m.Key != "description" {
			return "it has a key other than \"hooks\" and \"description\""
		}
	}
	hooks, _ := found.Member("hooks")
	for _, event := range Events()[string(Codex)] {
		value, there := hooks.Member(event)
		if !there {
			continue
		}
		groups, ok := value.ArrayValue()
		if !ok {
			return shape
		}
		for _, group := range groups {
			if matcher, there := group.PresentMember("matcher"); there {
				if _, ok := matcher.StringValue(); !ok {
					return shape
				}
			}
			handlers, there := group.Member("hooks")
			list, ok := handlers.ArrayValue()
			if there && !ok {
				return shape
			}
			for _, handler := range list {
				kind, _ := handler.Member("type")
				text, _ := kind.StringValue()
				if !slices.Contains([]string{"command", "mcp_tool", "prompt", "agent"}, text) {
					return "it has a hook of a type Codex does not know"
				}
				if text != "command" {
					continue
				}
				command, _ := handler.Member("command")
				if _, ok := command.StringValue(); !ok {
					return shape
				}
				if timeout, there := handler.PresentMember("timeout"); there {
					number, _ := timeout.NumberText()
					if _, err := strconv.ParseUint(number, 10, 64); err != nil {
						return shape
					}
				}
			}
		}
	}
	return ""
}

// codexPluginHooks are the hooks of the installed plugins config.toml enables. complete is false when some of a plugin's
// hooks could not be read; a problem line says so. A plugin Codex gets from its service without an entry in config.toml is
// not found.
func codexPluginHooks(root string, config codexConfig, problems *[]string, otherTypes *int) (out []Hook, complete bool) {
	complete = true
	for _, feature := range tableMembers(config, "features") {
		if on, ok := feature.Value.BoolValue(); ok && feature.Key == "plugins" && !on {
			return nil, true
		}
	}
	entries := tableMembers(config, "plugins")
	slices.SortStableFunc(entries, func(a, b ojson.Member) int { return strings.Compare(a.Key, b.Key) })
	for _, entry := range entries {
		at := strings.LastIndex(entry.Key, "@")
		if at < 0 || !pluginName.MatchString(entry.Key[:at]) || !marketplaceName.MatchString(entry.Key[at+1:]) {
			continue // not a plugin, or a name that would leave the plugins folder
		}
		if _, isTable := entry.Value.ObjectValue(); !isTable {
			continue
		}
		if enabled, ok := entry.Value.Member("enabled"); ok {
			if on, isBool := enabled.BoolValue(); !isBool || !on {
				continue
			}
		}
		name := entry.Key[:at]
		base := textjs.JoinPath(root, "plugins", "cache", entry.Key[at+1:], name)
		if isUnreadableFolder(base) {
			*problems = append(*problems, base+" cannot be read, so the hooks of the plugin "+name+" are not shown.")
			complete = false
			continue
		}
		version := activePluginVersion(listFolders(base))
		if version == "" {
			continue
		}
		// source is what Codex calls the file in [hooks.state], "" when that is not known.
		add := func(found ojson.Value, file, source string) {
			hooks := readOnlyHooks(codexHookFile(found, &name, file, nil, problems, otherTypes))
			for i := range hooks {
				hooks[i].place.source = source
			}
			out = append(out, hooks...)
		}
		unusable := func(file string, status jsonStatus) {
			if reason := unusableReason(status); reason != "" {
				*problems = append(*problems, file+" "+reason+", so the hooks of the plugin "+name+" are not shown.")
				complete = false
			}
		}
		dir := textjs.JoinPath(base, version)
		manifest, agentFormat, manifestFile, status := codexPluginManifest(dir)
		if status != jsonValue {
			unusable(manifestFile, status)
			continue
		}
		files, inline := manifestHooks(manifest)
		if len(files) == 0 && len(inline) == 0 && !agentFormat {
			files = []string{defaultPluginHooks}
		}
		for _, hooks := range inline {
			add(hooks, manifestFile, "")
		}
		for _, rel := range files {
			file := textjs.JoinPath(dir, rel)
			found, status := readJSON(file)
			if status == jsonValue {
				add(found, file, entry.Key+":"+rel)
			}
			unusable(file, status)
		}
	}
	return out, complete
}

var (
	pluginName      = regexp.MustCompile(`^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$`)
	marketplaceName = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)
	pluginVersion   = regexp.MustCompile(`^[A-Za-z0-9._+-]+$`)
	semver          = regexp.MustCompile(`^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$`)
)

// listFolders are the names of the real folders in a folder, links left out.
func listFolders(dir string) []string {
	entries, _ := os.ReadDir(dir)
	var out []string
	for _, e := range entries {
		if e.IsDir() {
			out = append(out, e.Name())
		}
	}
	return out
}

// activePluginVersion is the installed version Codex loads: "local", else the highest. "" when there is none.
func activePluginVersion(versions []string) string {
	versions = slices.DeleteFunc(slices.Clone(versions), func(v string) bool { return v == "." || v == ".." || !pluginVersion.MatchString(v) })
	if len(versions) == 0 {
		return ""
	}
	if slices.Contains(versions, "local") {
		return "local"
	}
	return slices.MaxFunc(versions, compareVersions)
}

// compareVersions orders two semantic versions, and anything else as text.
func compareVersions(a, b string) int {
	x, y := semver.FindStringSubmatch(a), semver.FindStringSubmatch(b)
	if x == nil || y == nil {
		return strings.Compare(a, b)
	}
	for i := 1; i <= 3; i++ {
		if c := compareNumbers(x[i], y[i]); c != 0 {
			return c
		}
	}
	switch {
	case x[4] == y[4]:
		return strings.Compare(a, b)
	case x[4] == "":
		return 1 // a release comes after its previews
	case y[4] == "":
		return -1
	}
	return slices.CompareFunc(strings.Split(x[4], "."), strings.Split(y[4], "."), func(p, q string) int {
		_, pErr := strconv.ParseUint(p, 10, 64)
		_, qErr := strconv.ParseUint(q, 10, 64)
		switch {
		case pErr == nil && qErr == nil:
			return compareNumbers(p, q)
		case pErr == nil:
			return -1 // a number comes before a word
		case qErr == nil:
			return 1
		}
		return strings.Compare(p, q)
	})
}

func compareNumbers(a, b string) int {
	a, b = strings.TrimLeft(a, "0"), strings.TrimLeft(b, "0")
	return cmp.Or(cmp.Compare(len(a), len(b)), strings.Compare(a, b))
}

// defaultPluginHooks is where Codex looks when the manifest names no hooks it can use.
const defaultPluginHooks = "hooks/hooks.json"

// The $schema of a plugin.json at the top of a plugin (the Agent Plugins format): how every version starts, and the one Codex
// loads.
const (
	agentPluginSchemas = "https://agent-plugins.org/schemas/"
	agentPluginSchema  = agentPluginSchemas + "1.0.0/plugin.schema.json"
)

// codexPluginManifest is the first manifest Codex finds in a plugin, as the object that holds its "hooks". agentFormat says that
// it is an Agent Plugins manifest, which has hooks only where it names them for Codex. The status is jsonMissing when there is none: Codex does not load such a plugin.
func codexPluginManifest(dir string) (manifest ojson.Value, agentFormat bool, file string, status jsonStatus) {
	file = textjs.JoinPath(dir, "plugin.json")
	if found, status := readJSON(file); status == jsonValue {
		schema, _ := found.Member("$schema")
		if text, ok := schema.StringValue(); ok && strings.HasPrefix(text, agentPluginSchemas) {
			if text != agentPluginSchema {
				return ojson.Value{}, true, file, jsonMissing
			}
			extensions, _ := found.Member("extensions")
			openai, _ := extensions.Member("com.openai")
			return openai, true, file, jsonValue
		}
	}
	for _, folder := range []string{".codex-plugin", ".claude-plugin", ".cursor-plugin"} {
		file = textjs.JoinPath(dir, folder, "plugin.json")
		if manifest, status = readJSON(file); status != jsonMissing {
			return manifest, false, file, status
		}
	}
	return ojson.Value{}, false, file, jsonMissing
}

// manifestHooks are the hooks a manifest names: files inside the plugin, or hooks written in the manifest itself. Paths Codex
// ignores are left out.
func manifestHooks(manifest ojson.Value) (files []string, inline []ojson.Value) {
	named, _ := manifest.Member("hooks")
	list, isList := named.ArrayValue()
	if !isList {
		list = []ojson.Value{named}
	}
	paths := 0
	for _, value := range list {
		if path, ok := value.StringValue(); ok {
			paths++
			rel, inside := strings.CutPrefix(path, "./")
			if inside && rel != "" && rel[0] != '/' && !slices.Contains(strings.Split(rel, "/"), "..") && !slices.Contains(files, rel) {
				files = append(files, rel)
			}
		} else if codexRefuses(value) == "" {
			inline = append(inline, value)
		}
	}
	if paths != len(list) && len(inline) != len(list) {
		return nil, nil // Codex takes a list of one sort only
	}
	return files, inline
}
