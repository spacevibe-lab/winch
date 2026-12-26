// Package detect finds which of the ten agents Winch is built for (MC4) are on this Mac, by looking only: it stats
// paths and follows links, opens no file and starts no process (S-R4, MC-R3).
//
// It tells the two pieces of evidence of MC8 apart. A program means the agent can run. A folder alone can be left over
// from an agent that was removed, or belong to one installed where Winch does not look, so it is never reported as the
// agent being here.
package detect

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/cliregistry"
	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/roots"
)

// State is what was found of an agent.
type State string

const (
	// Program: its program is on this Mac.
	Program State = "program"
	// FolderOnly: its settings are there and no program was found.
	FolderOnly State = "folderOnly"
	// CommandOnly: a command of its name was found but no settings, and an unrelated tool has a command of that name.
	CommandOnly State = "commandOnly"
	// Absent: nothing was found.
	Absent State = "absent"
)

// Agent is what was found of one agent. Paths are absolute; an empty one was not found and is left out.
type Agent struct {
	ID      cliregistry.ID `json:"id"`
	Name    string         `json:"name"`
	State   State          `json:"state"`
	Program string         `json:"program,omitempty"`
	Folder  string         `json:"folder,omitempty"`
}

// known is how one agent is recognised. Sources, read 2026-12-25: the `bin` of each npm package, the install scripts
// and the vendors' docs (spec 2026-11-19-multi-cli, "How each agent is recognised").
type known struct {
	id   cliregistry.ID
	name string
	// program is the file name of its command.
	program string
	// folder is its settings folder, under the home folder unless absolute.
	folder string
	// marker is a path inside folder that only this agent writes, for a folder other products use too.
	marker string
	// sharedName: an unrelated tool has a command of the same name, so without the folder the program proves nothing.
	sharedName bool
	// notIn are path elements of another product that a link of this name can lead to.
	notIn []string
}

func list(r roots.Roots) []known {
	return []known{
		{id: cliregistry.Claude, name: "Claude Code", program: "claude", folder: r.Claude.Root},
		{id: cliregistry.Codex, name: "Codex", program: "codex", folder: r.Codex.Root},
		{id: "copilot", name: "Copilot CLI", program: "copilot", folder: ".copilot", sharedName: true}, // AWS Copilot
		{id: "opencode", name: "OpenCode", program: "opencode", folder: ".config/opencode"},
		{id: "qwen", name: "Qwen Code", program: "qwen", folder: ".qwen"},
		{id: "droid", name: "Droid", program: "droid", folder: ".factory"},
		// The Cursor editor uses ~/.cursor as well. Since 2026-11-30 an update can turn the command into a link to Grok Build.
		{id: "cursor", name: "Cursor CLI", program: "cursor-agent", folder: ".cursor", marker: "cli-config.json", notIn: []string{".grok", "agent-host"}},
		{id: "goose", name: "Goose", program: "goose", folder: ".config/goose", sharedName: true}, // the goose migration tool
		{id: "cline", name: "Cline CLI", program: "cline", folder: ".cline"},
		{id: "antigravity", name: "Antigravity CLI", program: "agy", folder: ".gemini/antigravity-cli"},
	}
}

// Result is what `clis.registry` adds to the registry: every agent, in the fixed order, and a sentence for each folder
// that could not be looked into, where an agent that reads as having no program may be.
type Result struct {
	Found    []Agent  `json:"found"`
	Problems []string `json:"foundProblems"`
}

// Read looks for every agent. A settings folder that cannot be looked at counts as there.
func Read(cfg config.Config, r roots.Roots) Result {
	s := search{within: r.Home, test: cfg.Test, denied: map[string]bool{}, problems: []string{}}
	dirs := s.programDirs(cfg, r)
	out := []Agent{}
	for _, k := range list(r) {
		a := Agent{ID: k.id, Name: k.name, State: Absent}
		folder := k.folder
		if !filepath.IsAbs(folder) {
			folder = filepath.Join(r.Home, folder)
		}
		// Claude Code's and Codex's folders have passed the guard of roots.Resolve.
		if (filepath.IsAbs(k.folder) || s.allowed(folder)) && fsx.PathPresence(filepath.Join(folder, k.marker)) != fsx.Missing {
			a.Folder, a.State = folder, FolderOnly
		}
		if a.Program = s.program(dirs, k); a.Program != "" {
			a.State = Program
			if k.sharedName && a.Folder == "" {
				a.State = CommandOnly
			}
		}
		out = append(out, a)
	}
	return Result{Found: out, Problems: s.problems}
}

type search struct {
	within   string // the home folder
	test     bool
	denied   map[string]bool
	problems []string
}

// allowed keeps a test inside its own home, links followed (S-R1): a test must not see what the machine it runs on has
// installed, nor look into the real home.
func (s *search) allowed(path string) bool {
	if !s.test {
		return true
	}
	rel, err := filepath.Rel(roots.ResolvedPath(s.within), roots.ResolvedPath(path))
	return err == nil && filepath.IsLocal(rel)
}

func (s *search) refused(dir string) {
	if !s.denied[dir] {
		s.denied[dir] = true
		s.problems = append(s.problems, fmt.Sprintf("Could not look for agents in %s.", dir))
	}
}

func (s *search) program(dirs []string, k known) string {
	for _, dir := range dirs {
		path := filepath.Join(dir, k.program)
		if !s.allowed(path) {
			continue
		}
		if fsx.PathPresence(path) == fsx.Unknown {
			s.refused(dir)
			continue
		}
		info, err := os.Stat(path) // follows links, so a link left behind by an uninstall is not a program
		if err != nil || !info.Mode().IsRegular() || info.Mode().Perm()&0o111 == 0 {
			continue
		}
		if len(k.notIn) > 0 {
			real, err := filepath.EvalSymlinks(path)
			if err != nil || slices.ContainsFunc(strings.Split(real, string(filepath.Separator)), func(e string) bool { return slices.Contains(k.notIn, e) }) {
				continue
			}
		}
		return path
	}
	return ""
}

// programDirs is PATH and then the folders the installers and package managers use. An app opened from the Dock gets
// only the system's short PATH, so PATH alone would miss almost every agent.
func (s *search) programDirs(cfg config.Config, r roots.Roots) []string {
	dirs := filepath.SplitList(cfg.Path)
	for _, dir := range []string{
		".local/bin", ".claude/local", ".opencode/bin", ".npm-global/bin", ".bun/bin", ".volta/bin", ".asdf/shims",
		".local/share/mise/shims", "Library/pnpm", "Library/pnpm/bin", ".yarn/bin", ".nix-profile/bin", "bin",
	} {
		dirs = append(dirs, filepath.Join(r.Home, dir))
	}
	// Node version managers keep the global packages of each Node version apart.
	for _, versions := range []struct{ dir, bin string }{
		{".nvm/versions/node", "bin"},
		{".local/share/fnm/node-versions", "installation/bin"},
		{"Library/Application Support/fnm/node-versions", "installation/bin"},
	} {
		dir := filepath.Join(r.Home, versions.dir)
		if !s.allowed(dir) {
			continue
		}
		entries, err := os.ReadDir(dir)
		if err != nil && fsx.PathPresence(dir) != fsx.Missing { // most Macs have none of these
			s.refused(dir)
		}
		for _, e := range entries {
			dirs = append(dirs, filepath.Join(dir, e.Name(), versions.bin))
		}
	}
	dirs = append(dirs, "/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/run/current-system/sw/bin")
	return slices.DeleteFunc(dirs, func(dir string) bool {
		return !filepath.IsAbs(dir) || !s.allowed(dir)
	})
}
