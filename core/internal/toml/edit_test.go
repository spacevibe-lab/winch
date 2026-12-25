package toml

import (
	"bytes"
	"errors"
	"strings"
	"testing"
)

var ab = []string{"a", "b"}

type edit func([]byte) ([]byte, error)

func appendOne(pairs ...NewPair) edit {
	return func(d []byte) ([]byte, error) { return AppendTables(d, []NewTable{{Path: ab, Pairs: pairs}}) }
}

func remove(d []byte) ([]byte, error) { out, _, err := RemoveTable(d, ab); return out, err }

func setOn(key string, v bool) edit {
	return func(d []byte) ([]byte, error) { return SetBool(d, ab, key, v) }
}

func removeKey(key string) edit {
	return func(d []byte) ([]byte, error) { return RemoveKey(d, ab, key) }
}

func TestEdits(t *testing.T) {
	cases := []struct {
		name string
		op   edit
		in   string
		want string
	}{
		{"append to empty", appendOne(NewPair{"k", "v"}), "", "[a.b]\nk = \"v\"\n"},
		{"append", appendOne(NewPair{"k", true}), "x = 1\n", "x = 1\n\n[a.b]\nk = true\n"},
		{"append after blank", appendOne(), "x = 1\n\n", "x = 1\n\n[a.b]\n"},
		{"append no final newline", appendOne(), "x = 1", "x = 1\n\n[a.b]\n"},
		{"append crlf", appendOne(NewPair{"n", int64(-3)}), "x = 1\r\n", "x = 1\r\n\r\n[a.b]\r\nn = -3\r\n"},
		{"append bom", appendOne(), "\ufeffx = 1\n", "\ufeffx = 1\n\n[a.b]\n"},
		{"append array", appendOne(NewPair{"args", []string{"-y", "p"}}, NewPair{"none", []string(nil)}), "",
			"[a.b]\nargs = [\"-y\", \"p\"]\nnone = []\n"},
		{"append escapes", appendOne(NewPair{"a key", "q\"\\\n\t\x01\x7fé"}, NewPair{"", ""}), "",
			"[a.b]\n\"a key\" = \"q\\\"\\\\\\n\\t\\u0001\\u007Fé\"\n\"\" = \"\"\n"},

		{"remove middle", remove, "[x]\nk = 1\n\n# about b\n[a.b]\nk = 1 # c\n\n# next\n[y]\n",
			"[x]\nk = 1\n\n# about b\n\n# next\n[y]\n"},
		{"remove collapses one blank", remove, "[x]\n\n[a.b]\nk = 1\n\n[y]\n", "[x]\n\n[y]\n"},
		{"remove only one of two blanks", remove, "[x]\n\n\n[a.b]\n\n\n[y]\n", "[x]\n\n\n\n[y]\n"},
		{"remove first", remove, "[a.b]\nk = 1\n\n[y]\n", "[y]\n"},
		{"remove last", remove, "[x]\n\n[a.b]\nk = 1\n", "[x]\n"},
		{"remove last without newline", remove, "[x]\n\n[a.b]\nk = 1", "[x]\n"},
		{"remove split subtables", remove, "[a.b]\nk = 1\n\n[x]\n\n[a.b.env]\nX = \"1\"\n\n[[a.b.l]]\n[[a.b.l]]\n\n[y]\n",
			"[x]\n\n[y]\n"},
		{"remove keeps comment between blocks", remove, "[a.b]\nk = 1\n# env\n[a.b.env]\nX = 1\n", "# env\n"},
		{"remove multiline values", remove,
			"[a.b]\ns = \"\"\"\n[y]\n\n\"\"\"\nl = [\n  1, # one\n\n  2,\n]\nenv.X = \"1\"\nt = { a = 1 }\n# tail\n[y]\n",
			"# tail\n[y]\n"},
		{"remove quoted header", remove, "  [ a . 'b' ] # c\nk = 1\n[\"a.b\"]\n[a.\"b.c\"]\n", "[\"a.b\"]\n[a.\"b.c\"]\n"},
		{"header text inside string", remove, "[x]\ns = '''\n[a.b]\n'''\n[a.b]\n", "[x]\ns = '''\n[a.b]\n'''\n"},
		{"remove crlf bom", remove, "\ufeff[a.b]\r\nk = 1\r\n\r\n[y]\r\n", "\ufeff[y]\r\n"},

		{"set replaces", setOn("on", false), "[a.b]\non   =  true   # why\nz = 1\n", "[a.b]\non   =  false   # why\nz = 1\n"},
		{"set replaces multiline", setOn("on", true), "[a.b]\n'on' = \"\"\"\nx\"\"\" # c\n", "[a.b]\n'on' = true # c\n"},
		{"set inserts after header", setOn("on", true), "[a.b] # h\nk = 1\n", "[a.b] # h\non = true\nk = 1\n"},
		{"set inserts at eof", setOn("on", true), "[a.b]", "[a.b]\non = true"},
		{"set inserts crlf", setOn("on", true), "[a.b]\r\n", "[a.b]\r\non = true\r\n"},
		{"set implicit parent", setOn("on", true), "[x]\n\n# env\n[a.b.env]\nX = 1\n",
			"[x]\n\n[a.b]\non = true\n\n# env\n[a.b.env]\nX = 1\n"},
		{"set beside dotted sibling", setOn("on", true), "a.c = 1\n[a.b]\nenv.X = 1\n", "a.c = 1\n[a.b]\non = true\nenv.X = 1\n"},

		{"remove key", removeKey("on"), "[a.b]\n# c\non = [\n1,\n] # d\n# e\nz = 1\n", "[a.b]\n# c\n# e\nz = 1\n"},
		{"remove key at eof", removeKey("on"), "[a.b]\r\non = 1", "[a.b]"},
		{"remove inline key", removeKey("env"), "[a.b]\nenv = { X = 1 }\n", "[a.b]\n"},
		{"remove absent key", removeKey("on"), "[a.b]\n", "[a.b]\n"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := c.op([]byte(c.in))
			if err != nil || string(got) != c.want {
				t.Fatalf("got %q, %v\nwant %q", got, err, c.want)
			}
		})
	}
}

func TestRefusals(t *testing.T) {
	all := []edit{appendOne(), remove, setOn("on", true), removeKey("on"),
		func(d []byte) ([]byte, error) { return ExtractTable(d, ab) },
		func(d []byte) ([]byte, error) { return AppendRaw(d, ab, []byte("[a.b]\n")) }}
	shapes := map[string]string{
		"inline in parent":      "[a]\nb = { k = 1 }\n",
		"inline ancestor":       "a = { b = { k = 1 } }\n",
		"scalar ancestor":       "a = 1\n",
		"dotted from root":      "a.b.command = \"x\"\n",
		"dotted from parent":    "[a]\nb.command = \"x\"\n",
		"dotted beside header":  "[a]\nb.c = 1\n[a.b.env]\n",
		"array at path":         "[[a.b]]\nk = 1\n",
		"array ancestor":        "[[a]]\n[a.b]\n",
		"duplicate header":      "[a.b]\n[a.b]\n",
		"duplicate key":         "[a.b]\nk = 1\nk = 2\n",
		"inline then subtable":  "[a.b]\nenv = {}\n[a.b.env]\n",
		"dotted then subtable":  "[a.b]\nenv.X = 1\n[a.b.env]\n",
		"value over a subtable": "[a.b.env.x]\n[a.b]\nenv = 1\n",
		"skipped line":          "[x]\n???\n",
		"unterminated string":   "s = \"\"\"\n[a.b]\n",
		"invalid utf-8":         "# \xff\n",
		"lone carriage return":  "x = 1\r y = 2\n",
	}
	for name, in := range shapes {
		for i, op := range all {
			got, err := op([]byte(in))
			if !errors.Is(err, ErrUnsupportedShape) || got != nil {
				t.Errorf("%s, op %d: got %q, %v", name, i, got, err)
			}
		}
	}

	cases := []struct {
		name string
		op   edit
		in   string
		want error
	}{
		{"append existing", appendOne(), "[a.b]\n", ErrTableExists},
		{"append over implicit", appendOne(), "[a.b.env]\n", ErrTableExists},
		{"append twice", func(d []byte) ([]byte, error) {
			return AppendTables(d, []NewTable{{Path: ab}, {Path: ab}})
		}, "", ErrTableExists},
		{"append duplicate key", appendOne(NewPair{"k", true}, NewPair{"k", true}), "", ErrUnsupportedShape},
		{"append key and subtable", func(d []byte) ([]byte, error) {
			return AppendTables(d, []NewTable{{Path: ab, Pairs: []NewPair{{"env", "x"}}}, {Path: []string{"a", "b", "env"}}})
		}, "", ErrUnsupportedShape},
		{"append bad type", appendOne(NewPair{"k", 1}), "", ErrUnsupportedShape},
		{"append bad string", appendOne(NewPair{"k", "\xff"}), "", ErrUnsupportedShape},
		{"append nothing at root", func(d []byte) ([]byte, error) { return AppendTables(d, []NewTable{{}}) }, "", ErrUnsupportedShape},
		{"raw twice", func(d []byte) ([]byte, error) { return AppendRaw(d, ab, []byte("[a.b]\n")) }, "[a.b.c]\n", ErrTableExists},
		{"raw of another table", func(d []byte) ([]byte, error) { return AppendRaw(d, ab, []byte("[x]\n")) }, "", ErrUnsupportedShape},
		{"raw with loose key", func(d []byte) ([]byte, error) { return AppendRaw(d, ab, []byte("k = 1\n[a.b]\n")) }, "", ErrUnsupportedShape},
		{"remove missing", remove, "[x]\n", ErrTableMissing},
		{"set missing", setOn("on", true), "[x]\n", ErrTableMissing},
		{"remove key missing table", removeKey("on"), "", ErrTableMissing},
		{"set over subtable", setOn("env", true), "[a.b]\n[a.b.env]\n", ErrUnsupportedShape},
		{"set over dotted", setOn("env", true), "[a.b]\nenv.X = 1\n", ErrUnsupportedShape},
		{"set over inline", setOn("env", true), "[a.b]\nenv = {}\n", ErrUnsupportedShape},
		{"remove key subtable", removeKey("env"), "[a.b.env]\n", ErrUnsupportedShape},
	}
	for _, c := range cases {
		if got, err := c.op([]byte(c.in)); !errors.Is(err, c.want) || got != nil {
			t.Errorf("%s: got %q, %v, want %v", c.name, got, err, c.want)
		}
	}
}

func TestRemoveThenAppendRaw(t *testing.T) {
	cases := []struct {
		name, in string
		exact    bool
	}{
		{"last", "x = 1\n\n# c\n\n[a.b]\nk = 1\n\n[a.b.env]\nX = \"1\"\n", true},
		{"last without newline", "x = 1\n\n[a.b]\nk = 1", true},
		{"last crlf bom", "\ufeffx = 1\r\n\r\n[a.b]\r\nk = 1\r\n", true},
		{"only", "[a.b]\nk = 1\n", true},
		{"split", "[a.b]\nk = 1\n[x]\n[a.b.env]\nX = 1\n[[a.b.l]]\nn = 1\n[[a.b.l]]\nn = 2\n", false},
	}
	for _, c := range cases {
		out, removed, err := RemoveTable([]byte(c.in), ab)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		extracted, err := ExtractTable([]byte(c.in), ab)
		if err != nil || !bytes.Equal(extracted, removed) {
			t.Errorf("%s: extracted %q removed %q", c.name, extracted, removed)
		}
		back, err := AppendRaw(out, ab, removed)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if c.exact && string(back) != c.in {
			t.Errorf("%s: got %q want %q", c.name, back, c.in)
		}
		before, after := Read(strings.TrimPrefix(c.in, "\ufeff")), Read(strings.TrimPrefix(string(back), "\ufeff"))
		if len(before.Entries) != len(after.Entries) || len(before.Tables) != len(after.Tables) || after.SkippedLines != 0 {
			t.Errorf("%s: %q is not %q", c.name, back, c.in)
		}
	}
}

func TestEncodedValuesReadBack(t *testing.T) {
	var all []rune
	for r := rune(0); r < 0x100; r++ {
		all = append(all, r)
	}
	s := string(all) + "\U0001F600\u2028"
	out, err := AppendTables(nil, []NewTable{{Path: []string{s, ""}, Pairs: []NewPair{{s, []string{s}}}}})
	if err != nil {
		t.Fatal(err)
	}
	doc := Read(string(out))
	if doc.SkippedLines != 0 || doc.Tables[0].Path[0] != s || doc.Entries[0].KeyPath[0] != s || doc.Entries[0].Value.Strings()[0] != s {
		t.Fatalf("did not read back: %q", out)
	}
}
