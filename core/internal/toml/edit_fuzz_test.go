package toml

import (
	"bytes"
	"testing"
)

// linesKept reports that out is data with whole lines removed; the last newline of out may be
// one that data had further up.
func linesKept(data, out []byte) bool {
	if bytes.HasPrefix(data, bom) != bytes.HasPrefix(out, bom) {
		return false
	}
	data, out = bytes.TrimPrefix(data, bom), bytes.TrimPrefix(out, bom)
	rest := bytes.SplitAfter(data, []byte("\n"))
	for _, line := range bytes.SplitAfter(out, []byte("\n")) {
		for len(rest) > 0 && !bytes.Equal(rest[0], line) && !bytes.Equal(bytes.TrimRight(rest[0], "\r\n"), line) {
			rest = rest[1:]
		}
		if len(rest) == 0 {
			return len(line) == 0
		}
		rest = rest[1:]
	}
	return true
}

// changed returns the part of data that the single splice to out replaced.
func changed(data, out []byte) (start, end int) {
	most := min(len(data), len(out))
	for start < most && data[start] == out[start] {
		start++
	}
	tail := 0
	for tail < most-start && data[len(data)-1-tail] == out[len(out)-1-tail] {
		tail++
	}
	return start, len(data) - tail
}

func FuzzEdit(f *testing.F) {
	for _, seed := range []string{
		"", "[a.b]\n", "[a.b]\non = false # c\n\n[x]\n", "\ufeff[a.b.env]\r\nX = 1\r\n", "[a]\nb = {}\n",
		"x = 1\n\n[a.b]\ns = \"\"\"\n[y]\n\"\"\"\n# c\n[[a.b.l]]\n[y]\n[a.b.e]", "a.b.c = 1\n", "[[a.b]]\n",
	} {
		f.Add([]byte(seed), "on")
	}
	f.Fuzz(func(t *testing.T, data []byte, key string) {
		original := bytes.Clone(data)
		if out, err := AppendTables(data, []NewTable{{Path: ab, Pairs: []NewPair{{key, key}}}}); err == nil {
			if !bytes.HasPrefix(out, data) {
				t.Fatalf("append changed %q into %q", data, out)
			}
		}
		if out, removed, err := RemoveTable(data, ab); err == nil {
			if !linesKept(data, out) {
				t.Fatalf("remove changed %q into %q", data, out)
			}
			if _, err := AppendRaw(out, ab, removed); err != nil {
				t.Fatalf("cannot put %q back into %q from %q: %v", removed, out, data, err)
			}
		}
		if out, err := SetBool(data, ab, key, true); err == nil {
			// An insert replaces nothing; a replacement stays within one value.
			start, end := changed(data, out)
			if start < end {
				src, err := scan(data)
				if err != nil {
					t.Fatal(err)
				}
				inValue := false
				for _, s := range src.list {
					from := len(src.bom) + s.valStart
					inValue = inValue || !s.header && start >= from && end <= len(src.bom)+s.valEnd
				}
				if !inValue {
					t.Fatalf("set changed %q outside a value: %q", data, out)
				}
			}
		}
		if out, err := RemoveKey(data, ab, key); err == nil && !linesKept(data, out) {
			t.Fatalf("remove key changed %q into %q", data, out)
		}
		if !bytes.Equal(data, original) {
			t.Fatal("the input was modified")
		}
	})
}
