package inventory

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"winch.spacevibe.dev/core/internal/goldentest"
)

func TestFrontmatter(t *testing.T) {
	cases := []struct {
		name string // Swift: FrontmatterTests.swift "<name>"
		text string
		want map[string]string
	}{
		{"plain, double-quoted and single-quoted values",
			"---\nname: ponytail\ndescription: \"Say \\\"hi\\\" \\u00e9\"\ntitle: 'it''s fine'\nmodel: sonnet\n---\nbody",
			map[string]string{"name": "ponytail", "description": "Say \"hi\" é", "title": "it's fine", "model": "sonnet"}},
		{"a folded > block joins its lines with spaces, and keeps an empty line as a line break (Swift gave two spaces)",
			"---\nname: keep\ndescription: >\n  folded\n  text\n\n  more\nnext: x\n---\nbody",
			map[string]string{"name": "keep", "description": "folded text\nmore", "next": "x"}},
		{"a literal | block keeps newlines; strip and keep markers are accepted",
			"---\na: |\n  one\n  two\nb: >-\n  x\n  y\nc: |+\n  z\n---\n",
			map[string]string{"a": "one\ntwo", "b": "x y", "c": "z"}},
		{"CRLF files read the same",
			"---\r\nname: x\r\ndescription: >\r\n  a\r\n  b\r\n---\r\nbody",
			map[string]string{"name": "x", "description": "a b"}},
		{"indented lines, lists and keys that do not start with a letter are ignored",
			"---\nname: a\ntools:\n  - Read\n  - Edit\n1bad: x\n  nested: y\nlast: z\n---\n",
			map[string]string{"name": "a", "tools": "", "last": "z"}},
		{"a colon inside the value is kept; the last duplicate key wins; keys may hold dashes",
			"---\nargument-hint: <a: b>\nname: first\nname: second\nurl: http://x/y\n---\n",
			map[string]string{"argument-hint": "<a: b>", "name": "second", "url": "http://x/y"}},
		{"a malformed double-quoted value drops its first and last character, like the Node reader",
			"---\nname: \"abc\" trailing\n---\n",
			map[string]string{"name": "abc\" trailin"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) { // Swift: FrontmatterTests.swift "<name>"
			if got := ParseFrontmatter(c.text); !reflect.DeepEqual(got, c.want) {
				t.Errorf("got %q\nwant %q", got, c.want)
			}
		})
	}
}

// A value may go on over indented lines, as YAML allows; a cut description would also be cut in a copy (SA1).
func TestFrontmatterContinuedValues(t *testing.T) {
	for _, c := range []struct{ name, header, want string }{
		{"plain", "d: Reviews code for security\n  and also for style\n  and speed", "Reviews code for security and also for style and speed"},
		{"double-quoted", "d: \"First line\n  second \\\"line\\\"\"", "First line second \"line\""},
		{"single-quoted, with a colon", "d: 'Use when: asked\n  it''s: late'", "Use when: asked it's: late"},
		{"a block marker with an indent", "d: >2-\n  a\n  b", "a b"},
		{"a literal marker with the indent last", "d: |-2\n  a\n  b", "a\nb"},
		{"an indented key is not part of the value", "d: one\n  model: opus", "one"},
		{"a dash inside a started value is text, as in YAML", "d: Reviews for\n  - security\n  - style", "Reviews for - security - style"},
		{"a list is not a value", "d:\n  - Read", ""},
		{"a map is not a value", "d:\n  short: x", ""},
		{"starts on the next line", "d:\n  Reviews code for security and\n  says what to fix first.", "Reviews code for security and says what to fix first."},
		{"starts on the next line, quoted", "d:\n  \"Use when: asked\n  twice\"", "Use when: asked twice"},
		{"wrapped with backslashes, as PyYAML writes it", "d: \"Use it \\u2014 checks style\\\n  \\ and says \\\"fix\\\".\"", "Use it \u2014 checks style and says \"fix\"."},
		{"an empty line is a line break", "d: one\n\n  two\n  three\n\n\n  four\n", "one\ntwo three\n\nfour"},
		{"an empty line in double quotes", "d: \"one\n\n  two\"", "one\ntwo"},
		{"an empty line in single quotes", "d: 'one\n\n  two'", "one\ntwo"},
		{"an empty line in a folded block", "d: >-\n  one\n\n\n  two", "one\n\ntwo"},
		{"an indented key drops what came before it", "d: one\n  two\n  Context: x", "one"},
		{"a comment is not part of the value", "d: one\n  # note", "one"},
		{"a quote that never closes keeps its line", "d: \"one\n  two\nnext: x", "on"},
		{"a comment after a plain value", "d: one # note: x", "one"},
		{"a comment after the last line", "d: one\n  two\t# note: x\n\n  # more", "one two"},
		{"a # before more text, which YAML refuses", "d: one # two\n  three #4\n  five", "one # two three #4 five"},
		{"a # after a second colon, which YAML refuses", "d: Example: \"fix issue #12 now\", then stop", "Example: \"fix issue #12 now\", then stop"},
		{"a # after a second colon and on a later line", "d: Use when: asked\n  for #12", "Use when: asked for #12"},
		{"a # after a sign YAML refuses at the start", "d: [WIP] fix #12", "[WIP] fix #12"},
		{"a # after a dash, which YAML refuses", "d: - fix #12", "- fix #12"},
		{"a # after a > that is no marker", "d: >100 stars # yes", ">100 stars # yes"},
		{"a # after quotes inside quotes", "d: \"Fix \"foo\" #12 and \"bar\"\"", "Fix \"foo\" #12 and \"bar\""},
		{"a # inside a word is text", "d: C#, F# and issue#12", "C#, F# and issue#12"},
		{"a comment after a quoted value", "d: \"one # two\" # note", "one # two"},
		{"a comment after a quoted value on a later line", "d: 'one\n  # two' # note", "one # two"},
		{"a comment after a block marker", "d: >- # note\n  one\n  # two", "one # two"},
		{"only a comment, then the value", "d: # note\n  one\n  two", "one two"},
		{"starts after an empty line and a comment", "d:\n\n  # note\n  one\n  two", "one two"},
		{"a block marker on its own line", "d:\n  >-\n  one\n  two", "one two"},
		{"a literal marker on its own line", "d:\n  |\n  one\n  two", "one\ntwo"},
		{"a map whose key ends with a tab", "d:\n  short:\tx", ""},
		{"an indented key that ends with a tab", "d: one\n  model:\topus", "one"},
		{"an indented key that ends its line", "d: one\n  tools:", "one"},
		{"a list that starts with an empty item", "d:\n  -\n  - Read", ""},
		{"doubled single quotes at the end of a line", "d: 'Use for ''code''\n  and docs'", "Use for 'code' and docs"},
		{"escaped quotes at the end of a line", "d: \"Say \\\"hi\\\"\n  now\"", "Say \"hi\" now"},
		{"an escaped backslash at the end of a line", "d: \"Path C:\\\\\n  now\"", "Path C:\\ now"},
		{"an escaped space at the end of a line", "d: \"one\\ \n  two\"", "one  two"},
		{"quotes on lines of their own", "d: \"\n  one\n  \"", " one "},
		{"the escapes of YAML", "d: \"caf\\xe9 \\U0001F680 a\\_b \\x22q\\x22 \\e\"", "caf\u00e9 \U0001F680 a\u00a0b \"q\" \x1b"},
		{"a tab in double quotes", "d: \"one\ttwo \\xe9\"", "one\ttwo \u00e9"},
		{"an escape YAML does not have", "d: \"one \\q two\"", "one \\q two"},
		{"careless quotes at the end of a line", "d: 'Use 'foo'\n  and don't\n  stop'\n  # more", "Use 'foo' and don't stop"},
		{"careless quotes that end the value", "d: 'Use\n  'foo' or 'bar''", "Use 'foo' or 'bar'"},
		{"careless double quotes at the end of a line", "d: \"Use \"foo\"\n  and stop\"", "Use \"foo\" and stop"},
		{"quotes inside quotes, which YAML refuses", "d: \"Use when \"foo\" is\n  asked\"", "Use when \"foo\" is asked"},
	} {
		if got := ParseFrontmatter("---\n" + c.header + "\n---\n")["d"]; got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

// The lines a value does not take are still read.
func TestFrontmatterKeepsTheNextKey(t *testing.T) {
	for _, value := range []string{"\"one", "'one", "\"one\n  two", "one # note\n  two", "\n\n", "\n# note", "# note", "\"one\"\n", ">-", "\n  >-\n  one\n", "\n  - one"} {
		if got := ParseFrontmatter("---\nd: " + value + "\nname: x\n---\n")["name"]; got != "x" {
			t.Errorf("after %q the name is %q", value, got)
		}
	}
}

// Swift: FrontmatterTests.swift "no header, an unterminated header or an empty header give no fields"
func TestFrontmatterMissing(t *testing.T) {
	for _, text := range []string{"# just markdown\n", "---\nname: x\n", "---\n---\n", "\n---\nname: x\n---\n", ""} {
		if got := ParseFrontmatter(text); len(got) != 0 {
			t.Errorf("%q gave %q, want no fields", text, got)
		}
	}
}

// Swift: FrontmatterTests.swift "the fixture skills and agents read"
func TestFrontmatterFixture(t *testing.T) {
	dir, err := goldentest.FixturesDir()
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(dir, "home/.claude/skills/ponytail/SKILL.md"))
	if err != nil {
		t.Fatal(err)
	}
	fm := ParseFrontmatter(string(data))
	if fm["name"] != "ponytail" || fm["description"] != "Pick the laziest solution that works" {
		t.Errorf("fm = %q", fm)
	}
}

// Extra (G2.1): invalid UTF-8 in a header line reads as U+FFFD, as Swift's String(decoding:) gives; a
// single-quote value needs two characters; unusual spaces trim like Foundation's whitespacesAndNewlines.
func TestFrontmatterEdges(t *testing.T) {
	if got := ParseFrontmatter("---\nname: a\xe2\x82b\n---\n")["name"]; got != "a\uFFFDb" {
		t.Errorf("name = %q", got)
	}
	if got := ParseFrontmatter("---\nname: '\n---\n")["name"]; got != "'" {
		t.Errorf("a lone quote = %q", got)
	}
	if got := ParseFrontmatter("---\nname: \u00a0\u3000x\u2028\n---\n")["name"]; got != "x" {
		t.Errorf("unicode spaces = %q", got)
	}
	if got := ParseFrontmatter("---\nd: >x\n  y\n---\n"); got["d"] != ">x" {
		t.Errorf(">x is not a block marker, got %q", got)
	}
}

// A header may be as large as the read cap, so a long value must not take quadratic time: it takes about 10 ms, and about
// 800 ms when every line is joined to all before it. Only the fastest of a few runs counts, for a busy machine.
func TestFrontmatterLongValue(t *testing.T) {
	lines := strings.Repeat("  a\n", maxTextBytes/8)
	for _, open := range []string{"d: a\n", "d: \"a\n", "d: 'a\n", "d: >\n"} {
		fastest := time.Hour
		for run := 0; run < 5 && fastest > 200*time.Millisecond; run++ {
			start := time.Now()
			ParseFrontmatter("---\n" + open + lines + "next: x\n---\n")
			fastest = min(fastest, time.Since(start))
		}
		if fastest > 200*time.Millisecond {
			t.Errorf("%q took %s", open, fastest)
		}
	}
}
