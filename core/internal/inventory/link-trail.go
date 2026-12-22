package inventory

import (
	"os"
	"path/filepath"
	"strings"

	"winch.spacevibe.dev/core/internal/roots"
)

// maxLinkHops ends the walk of a loop of links, as the kernel does.
const maxLinkHops = 40

// trails works out what items and folders stand on when links are met. Removing a place breaks everything whose trail
// holds that place or something under it. Entries are spelled as on disk with their folder resolved, so two spellings of
// one place are one string. One value serves one read: it remembers the folders it listed.
type trails struct {
	names map[string]map[string]bool
}

// item is nil when neither the item nor its file (a skill's SKILL.md) is a link: it stands on its real path alone.
// Otherwise its own place comes first, then what the walk met, and last the file.
func (t *trails) item(path, file string) []string {
	path = filepath.Clean(path)
	inside, err := filepath.Rel(path, filepath.Clean(file))
	if err != nil {
		return nil
	}
	rest := append([]string{filepath.Base(path)}, strings.Split(inside, "/")...)
	if !anyLink(filepath.Dir(path), rest) {
		return nil
	}
	dir := roots.ResolvedPath(filepath.Dir(path))
	own := filepath.Join(dir, rest[0])
	out := []string{own}
	for _, place := range t.walk(dir, rest) {
		if place != own {
			out = append(out, place)
		}
	}
	return append(out, roots.ResolvedPath(file))
}

// folder is every link on the way to a folder, from the root, and last the folder itself; nil when there is none.
func (t *trails) folder(path string) []string {
	met := t.walk("/", strings.Split(filepath.Clean(path), "/"))
	if len(met) == 0 {
		return nil
	}
	return append(met, roots.ResolvedPath(path))
}

func anyLink(dir string, names []string) bool {
	for _, name := range names {
		dir = filepath.Join(dir, name)
		if _, err := os.Readlink(dir); err == nil {
			return true
		}
	}
	return false
}

// walk follows rest from dir and returns the places it needs: every link, and every folder a ".." steps back out of.
func (t *trails) walk(dir string, rest []string) []string {
	var met []string
	for hops := 0; len(rest) > 0 && hops < maxLinkHops; {
		name := rest[0]
		rest = rest[1:]
		switch name {
		case "", ".":
			continue
		case "..":
			met = append(met, roots.ResolvedPath(dir))
			dir = filepath.Dir(dir)
			continue
		}
		here := filepath.Join(dir, name)
		target, err := os.Readlink(here)
		if err != nil {
			dir = here
			continue
		}
		hops++
		met = append(met, t.place(dir, name))
		if filepath.IsAbs(target) {
			dir = "/"
		}
		rest = append(strings.Split(target, "/"), rest...)
	}
	return met
}

// place is dir/name with dir resolved and name as the folder stores it. A link's text can spell a name with another
// case or Unicode form, and the volume takes it for the same entry.
func (t *trails) place(dir, name string) string {
	dir = roots.ResolvedPath(dir)
	names, listed := t.names[dir]
	if !listed {
		names = map[string]bool{}
		entries, _ := os.ReadDir(dir)
		for _, entry := range entries {
			names[entry.Name()] = true
		}
		if t.names == nil {
			t.names = map[string]map[string]bool{}
		}
		t.names[dir] = names
	}
	here := filepath.Join(dir, name)
	if names[name] {
		return here
	}
	info, err := os.Lstat(here)
	if err != nil {
		return here
	}
	for stored := range names {
		if other, err := os.Lstat(filepath.Join(dir, stored)); err == nil && os.SameFile(info, other) {
			return filepath.Join(dir, stored)
		}
	}
	return here
}
