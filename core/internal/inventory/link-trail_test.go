package inventory

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"winch.spacevibe.dev/core/internal/roots"
)

func TestTrails(t *testing.T) {
	root := roots.ResolvedPath(t.TempDir())
	at := func(rel string) string { return filepath.Join(root, rel) }
	for _, dir := range []string{"real/foo", "a", "b", "d/foo"} {
		if err := os.MkdirAll(at(dir), 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(at("real/foo/SKILL.md"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	file := at("real/foo/SKILL.md")
	for link, target := range map[string]string{
		"a/foo":          at("real/foo"),
		"b/foo":          "../a/foo",             // relative, through another link
		"c":              at("a"),                // a folder that is a link
		"e":              root + "/a/foo/../foo", // steps out of a folder it needs
		"a/loop":         at("a/loop"),
		"d/foo/SKILL.md": "../../a/foo/SKILL.md", // a real folder whose file is a link
	} {
		if err := os.Symlink(target, at(link)); err != nil {
			t.Fatal(err)
		}
	}
	for path, want := range map[string][]string{
		"real/foo": nil,
		"a/foo":    {at("a/foo"), file},
		"b/foo":    {at("b/foo"), at("b"), at("a/foo"), file},
		"c/foo":    {at("a/foo"), file}, // the same link by another spelling
		"d/foo":    {at("d/foo"), at("d/foo/SKILL.md"), at("d"), at("a/foo"), file},
		"e":        {at("e"), at("a/foo"), at("real/foo"), file},
	} {
		if got := new(trails).item(at(path), at(path+"/SKILL.md")); !slices.Equal(got, want) {
			t.Errorf("%s: %q, want %q", path, got, want)
		}
	}
	if got := new(trails).folder(at("c")); !slices.Equal(got, []string{at("c"), at("a")}) {
		t.Errorf("folder: %q", got)
	}
	if got := new(trails).folder(at("a")); got != nil {
		t.Errorf("a folder with no link: %q", got)
	}
	new(trails).item(at("a/loop"), at("a/loop")) // a loop of links ends
}
