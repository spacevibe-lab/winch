package toml

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

// NewPair is one key of a new table. Value is a string, bool, int64 or []string.
type NewPair struct {
	Key   string
	Value any
}

// NewTable is a [Path] table to append.
type NewTable struct {
	Path  []string
	Pairs []NewPair
}

// encodeTable returns the text of t and the statements it must read back as.
func encodeTable(t NewTable, eol string) ([]byte, []statement, error) {
	if slices.ContainsFunc(t.Path, func(s string) bool { return !utf8.ValidString(s) }) {
		return nil, nil, ErrUnsupportedShape
	}
	text := encodeHeader(t.Path) + eol
	list := []statement{{header: true, table: t.Path}}
	for _, pair := range t.Pairs {
		encoded, value, ok := encodeValue(pair.Value)
		if !ok || !utf8.ValidString(pair.Key) {
			return nil, nil, ErrUnsupportedShape
		}
		text += encodeKey(pair.Key) + " = " + encoded + eol
		list = append(list, statement{table: t.Path, key: []string{pair.Key}, value: &value})
	}
	return []byte(text), list, nil
}

func encodeHeader(path []string) string {
	parts := make([]string, len(path))
	for i, part := range path {
		parts[i] = encodeKey(part)
	}
	return "[" + strings.Join(parts, ".") + "]"
}

func encodeKey(key string) string {
	for i := range len(key) {
		if !isBare(key[i]) {
			return encodeString(key)
		}
	}
	if key == "" {
		return `""`
	}
	return key
}

func encodeString(s string) string {
	var out strings.Builder
	out.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"', '\\':
			out.WriteByte('\\')
			out.WriteRune(r)
		case '\b':
			out.WriteString(`\b`)
		case '\t':
			out.WriteString(`\t`)
		case '\n':
			out.WriteString(`\n`)
		case '\f':
			out.WriteString(`\f`)
		case '\r':
			out.WriteString(`\r`)
		default:
			if r < 0x20 || r == 0x7f {
				fmt.Fprintf(&out, `\u%04X`, r)
			} else {
				out.WriteRune(r)
			}
		}
	}
	out.WriteByte('"')
	return out.String()
}

// encodeValue returns the text of v and the Value the reader gives for it.
func encodeValue(v any) (string, Value, bool) {
	switch v := v.(type) {
	case string:
		return encodeString(v), Value{Kind: KindString, Str: v}, utf8.ValidString(v)
	case bool:
		return strconv.FormatBool(v), Value{Kind: KindBool, Bool: v}, true
	case int64:
		return strconv.FormatInt(v, 10), Value{Kind: KindInteger, Int: v}, true
	case []string:
		parts := make([]string, len(v))
		items := []Value{}
		for i, s := range v {
			if !utf8.ValidString(s) {
				return "", Value{}, false
			}
			parts[i] = encodeString(s)
			items = append(items, Value{Kind: KindString, Str: s})
		}
		return "[" + strings.Join(parts, ", ") + "]", Value{Kind: KindArray, Items: items}, true
	}
	return "", Value{}, false
}
