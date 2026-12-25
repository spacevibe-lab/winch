// Splice edits of a config.toml: only the edited lines change. The reader is forgiving, so every
// edit refuses what it could not fully read, and re-reads its own result before returning it.

package toml

import (
	"bytes"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode/utf8"
)

var (
	// ErrUnsupportedShape: the table exists in a form a splice cannot edit safely.
	ErrUnsupportedShape = errors.New("toml: unsupported shape for an edit")
	ErrTableExists      = errors.New("toml: table already exists")
	ErrTableMissing     = errors.New("toml: table not found")
)

var bom = []byte("\xef\xbb\xbf")

// statement is one header or one key = value, with its place in the text.
type statement struct {
	header bool
	array  bool     // [[...]], or an entry under one
	table  []string // the header path, or the table the entry sits in
	key    []string // nil for a header
	value  *Value
	// start and end bound the whole lines, newline included.
	start, end       int
	valStart, valEnd int
}

func (s statement) full() []string { return slices.Concat(s.table, s.key) }

func (s statement) String() string {
	if s.header {
		return fmt.Sprintf("%t %q", s.array, s.table)
	}
	value := ""
	if s.value != nil {
		value = fmt.Sprintf("%#v", *s.value)
	}
	return fmt.Sprintf("%t %q %q %s", s.array, s.table, s.key, value)
}

type source struct {
	bom  []byte
	body []byte
	eol  string
	list []statement
}

// scan follows parser.run, keeping offsets.
func scan(data []byte) (source, error) {
	var src source
	src.body = data
	if bytes.HasPrefix(data, bom) {
		src.bom, src.body = bom, data[len(bom):]
	}
	body := src.body
	crlf := bytes.Count(body, []byte("\r\n"))
	src.eol = "\n"
	if crlf > bytes.Count(body, []byte("\n"))-crlf {
		src.eol = "\r\n"
	}
	// The reader takes a lone CR for a blank, which would put two statements on one line.
	if !utf8.Valid(body) || bytes.Count(body, []byte("\r")) != crlf {
		return src, ErrUnsupportedShape
	}

	p := &parser{b: body}
	p.indexLines()
	table, inArray := []string{}, false
	for {
		p.skipTrivia()
		if p.i >= len(body) {
			break
		}
		s := statement{start: bytes.LastIndexByte(body[:p.i], '\n') + 1}
		if body[p.i] == '[' {
			header, ok := p.parseHeader()
			if !ok {
				return src, ErrUnsupportedShape
			}
			table, inArray = header.Path, header.IsArray
			s.header = true
		} else {
			key, ok := p.parseKeyPath()
			p.skipSpaces()
			if !ok || p.i >= len(body) || body[p.i] != '=' {
				return src, ErrUnsupportedShape
			}
			p.i++
			p.skipSpaces()
			s.key, s.valStart = key, p.i
			v, ok := p.parseValue()
			if !ok {
				return src, ErrUnsupportedShape
			}
			s.value, s.valEnd = &v, p.i
			p.skipRestOfLine()
		}
		if p.skipped > 0 {
			return src, ErrUnsupportedShape
		}
		s.table, s.array = table, inArray
		s.end = len(body)
		if n := bytes.IndexByte(body[p.i:], '\n'); n >= 0 {
			s.end = p.i + n + 1
		}
		src.list = append(src.list, s)
	}
	return src, nil
}

func within(path, root []string) bool {
	return len(path) >= len(root) && slices.Equal(path[:len(root)], root)
}

func pathID(path []string) string { return fmt.Sprintf("%q", path) }

// check refuses every definition of path, or of a part of it, that a block splice cannot edit.
// exists reports a header at or under path.
func check(list []statement, path []string) (exists bool, err error) {
	if len(path) == 0 {
		return false, ErrUnsupportedShape
	}
	for _, s := range list {
		if s.header {
			if s.array && within(path, s.table) {
				return false, ErrUnsupportedShape
			}
			exists = exists || within(s.table, path)
			continue
		}
		if within(s.table, path) {
			continue
		}
		// An entry outside the block: a dotted key into path, or a value at it or above it.
		if full := s.full(); within(full, path) || within(path, full) {
			return false, ErrUnsupportedShape
		}
	}
	return exists, duplicates(list, path)
}

type definition uint8

const (
	defValue  definition = iota + 1 // key = value
	defHeader                       // [t]
	defArray                        // [[t]]
	defDotted                       // a table made by a dotted key
)

// duplicates refuses a name defined twice at or under path.
func duplicates(list []statement, path []string) error {
	type named struct {
		path []string
		kind definition
	}
	defined := map[string]named{}
	define := func(name []string, kind definition) bool {
		id := pathID(name)
		old, ok := defined[id]
		defined[id] = named{name, kind}
		return !ok || old.kind == kind && (kind == defArray || kind == defDotted)
	}
	// parents reports that no prefix of name, path or deeper, is a plain value.
	parents := func(name []string) bool {
		for n := len(path); n < len(name); n++ {
			if defined[pathID(name[:n])].kind == defValue {
				return false
			}
		}
		return true
	}
	for _, s := range list {
		name := s.full()
		if !within(name, path) {
			continue
		}
		ok := parents(name)
		switch {
		case s.header && s.array:
			// A new array element starts with none of the previous one's names.
			for id, d := range defined {
				if len(d.path) > len(name) && within(d.path, name) {
					delete(defined, id)
				}
			}
			ok = ok && define(name, defArray)
		case s.header:
			ok = ok && define(name, defHeader)
		default:
			for n := len(s.table) + 1; n < len(name); n++ {
				if n >= len(path) {
					ok = ok && define(name[:n], defDotted)
				}
			}
			// A value cannot take the name of a table that a deeper one already made.
			for _, d := range defined {
				ok = ok && !(len(d.path) > len(name) && within(d.path, name))
			}
			ok = ok && define(name, defValue)
		}
		if !ok {
			return ErrUnsupportedShape
		}
	}
	return nil
}

// verified returns the edited file only when it reads as exactly the wanted statements.
func (src source) verified(body []byte, want []statement) ([]byte, error) {
	p := &parser{b: body}
	p.indexLines()
	doc := p.run()
	var entries, tables []string
	for _, s := range want {
		if s.header {
			tables = append(tables, s.String())
		} else {
			entries = append(entries, s.String())
		}
	}
	var gotEntries, gotTables []string
	for _, e := range doc.Entries {
		gotEntries = append(gotEntries, statement{array: e.InArrayTable, table: e.Table, key: e.KeyPath, value: e.Value}.String())
	}
	for _, t := range doc.Tables {
		gotTables = append(gotTables, statement{header: true, array: t.IsArray, table: t.Path}.String())
	}
	if doc.SkippedLines != 0 || !slices.Equal(entries, gotEntries) || !slices.Equal(tables, gotTables) {
		return nil, ErrUnsupportedShape
	}
	return slices.Concat(src.bom, body), nil
}

func isBlank(line []byte) bool { return len(bytes.Trim(line, " \t\r\n")) == 0 }

// firstLine and lastLine keep the newline.
func firstLine(b []byte) []byte {
	if n := bytes.IndexByte(b, '\n'); n >= 0 {
		return b[:n+1]
	}
	return b
}

func lastLine(b []byte) []byte {
	if len(b) == 0 {
		return b
	}
	return b[bytes.LastIndexByte(b[:len(b)-1], '\n')+1:]
}

// appendBlock puts text at the end of body, after one blank line.
func appendBlock(body, text []byte, eol string) []byte {
	out := slices.Clone(body)
	if len(out) > 0 {
		if out[len(out)-1] != '\n' {
			out = append(out, eol...)
		}
		if !isBlank(lastLine(out)) && !isBlank(firstLine(text)) {
			out = append(out, eol...)
		}
	}
	return append(out, text...)
}

type span struct{ start, end int }

// blocks returns the text ranges of the tables at and under path. Ranges that only blank lines
// separate are one range.
func (src source) blocks(path []string) []span {
	var out []span
	inside := false
	for _, s := range src.list {
		if s.header {
			inside = within(s.table, path)
			if inside {
				if n := len(out); n > 0 && isBlank(src.body[out[n-1].end:s.start]) {
					out[n-1].end = s.end
				} else {
					out = append(out, span{s.start, s.end})
				}
			}
		} else if inside {
			out[len(out)-1].end = s.end
		}
	}
	return out
}

// find scans data and checks the shape of an existing table.
func find(data []byte, path []string) (source, error) {
	src, err := scan(data)
	if err != nil {
		return src, err
	}
	exists, err := check(src.list, path)
	if err == nil && !exists {
		err = ErrTableMissing
	}
	return src, err
}

func (src source) text(spans []span) []byte {
	var out []byte
	for _, b := range spans {
		if len(out) > 0 {
			out = appendBlock(out, src.body[b.start:b.end], src.eol)
		} else {
			out = slices.Clone(src.body[b.start:b.end])
		}
	}
	return out
}

// ExtractTable returns the text of [path] and of every table under it.
func ExtractTable(data []byte, path []string) ([]byte, error) {
	src, err := find(data, path)
	if err != nil {
		return nil, err
	}
	return src.text(src.blocks(path)), nil
}

// RemoveTable removes what ExtractTable returns, and one blank line when the removal would
// leave two, or one at the end of the file.
func RemoveTable(data []byte, path []string) (out []byte, removed []byte, err error) {
	src, err := find(data, path)
	if err != nil {
		return nil, nil, err
	}
	spans := src.blocks(path)
	body := slices.Clone(src.body)
	for _, b := range slices.Backward(spans) {
		before, after := body[:b.start], body[b.end:]
		blankBefore := len(before) > 0 && isBlank(lastLine(before))
		switch {
		case len(after) > 0 && isBlank(firstLine(after)) && (len(before) == 0 || blankBefore):
			after = after[len(firstLine(after)):]
		case len(after) == 0 && blankBefore:
			before = before[:len(before)-len(lastLine(before))]
		}
		body = slices.Concat(before, after)
	}
	want := slices.DeleteFunc(slices.Clone(src.list), func(s statement) bool { return within(s.table, path) })
	if out, err = src.verified(body, want); err != nil {
		return nil, nil, err
	}
	return out, src.text(spans), nil
}

// AppendRaw puts back, at the end of the file, text that RemoveTable returned for path.
func AppendRaw(data []byte, path []string, raw []byte) ([]byte, error) {
	src, err := scan(data)
	if err != nil {
		return nil, err
	}
	exists, err := check(src.list, path)
	if err != nil {
		return nil, err
	}
	if exists {
		return nil, ErrTableExists
	}
	added, err := scan(raw)
	if err != nil || added.bom != nil || len(added.list) == 0 || !added.list[0].header {
		return nil, ErrUnsupportedShape
	}
	for _, s := range added.list {
		if !within(s.table, path) {
			return nil, ErrUnsupportedShape
		}
	}
	if _, err := check(added.list, path); err != nil {
		return nil, err
	}
	return src.verified(appendBlock(src.body, raw, src.eol), slices.Concat(src.list, added.list))
}

// AppendTables adds new tables at the end of the file.
func AppendTables(data []byte, tables []NewTable) ([]byte, error) {
	src, err := scan(data)
	if err != nil {
		return nil, err
	}
	want := slices.Clone(src.list)
	body := slices.Clone(src.body)
	for _, t := range tables {
		exists, err := check(src.list, t.Path)
		if err != nil {
			return nil, err
		}
		if exists || slices.ContainsFunc(want, func(s statement) bool { return s.header && slices.Equal(s.table, t.Path) }) {
			return nil, ErrTableExists
		}
		text, added, err := encodeTable(t, src.eol)
		if err != nil {
			return nil, err
		}
		want = append(want, added...)
		body = appendBlock(body, text, src.eol)
	}
	for _, t := range tables {
		if err := duplicates(want, t.Path); err != nil {
			return nil, err
		}
	}
	return src.verified(body, want)
}

// keyIn finds key in the table at path: the index of its header (-1 when only subtables make the
// table) and of its entry (-1 when absent). A key that is a table of its own is refused.
func (src source) keyIn(path []string, key string) (header, entry int, err error) {
	header, entry = -1, -1
	name := append(slices.Clone(path), key)
	for i, s := range src.list {
		switch {
		case s.header:
			if within(s.table, name) {
				return 0, 0, ErrUnsupportedShape
			}
			if slices.Equal(s.table, path) {
				header = i
			}
		case slices.Equal(s.table, path) && s.key[0] == key:
			if len(s.key) > 1 {
				return 0, 0, ErrUnsupportedShape
			}
			entry = i
		}
	}
	return header, entry, nil
}

// SetBool sets key of the table at path. A present value is replaced where it stands; an absent
// key goes on the line after the header. A table that only its subtables make gets its own header
// before the first of them.
func SetBool(data []byte, path []string, key string, value bool) ([]byte, error) {
	src, err := find(data, path)
	if err != nil {
		return nil, err
	}
	header, entry, err := src.keyIn(path, key)
	if err != nil {
		return nil, err
	}
	if !utf8.ValidString(key) {
		return nil, ErrUnsupportedShape
	}
	want := slices.Clone(src.list)
	set := statement{table: path, key: []string{key}, value: &Value{Kind: KindBool, Bool: value}}
	line := encodeKey(key) + " = " + fmt.Sprint(value)
	body := src.body
	switch {
	case entry >= 0:
		s := src.list[entry]
		if s.value.Kind == KindTable {
			return nil, ErrUnsupportedShape
		}
		want[entry].value = set.value
		body = slices.Concat(body[:s.valStart], []byte(fmt.Sprint(value)), body[s.valEnd:])
	case header >= 0:
		at := src.list[header].end
		if body[at-1] == '\n' {
			line += src.eol
		} else {
			line = src.eol + line
		}
		want = slices.Insert(want, header+1, set)
		body = slices.Concat(body[:at], []byte(line), body[at:])
	default:
		first := slices.IndexFunc(src.list, func(s statement) bool { return s.header && within(s.table, path) })
		at := src.list[first].start
		floor := 0
		if first > 0 {
			floor = src.list[first-1].end
		}
		// The comments attached to the subtable stay with it.
		for at > floor && bytes.HasPrefix(bytes.TrimLeft(lastLine(body[:at]), " \t"), []byte("#")) {
			at -= len(lastLine(body[:at]))
		}
		text := encodeHeader(path) + src.eol + line + src.eol + src.eol
		want = slices.Insert(want, first, statement{header: true, table: path}, set)
		body = slices.Concat(body[:at], []byte(text), body[at:])
	}
	return src.verified(body, want)
}

// RemoveKey removes the lines of key in the table at path. An absent key changes nothing.
func RemoveKey(data []byte, path []string, key string) ([]byte, error) {
	src, err := find(data, path)
	if err != nil {
		return nil, err
	}
	_, entry, err := src.keyIn(path, key)
	if err != nil {
		return nil, err
	}
	if entry < 0 {
		return slices.Clone(data), nil
	}
	s := src.list[entry]
	before := src.body[:s.start]
	// The last line of a file without a final newline takes the newline before it along.
	if s.end == len(src.body) && !bytes.HasSuffix(src.body, []byte("\n")) {
		before = []byte(strings.TrimSuffix(strings.TrimSuffix(string(before), "\n"), "\r"))
	}
	body := slices.Concat(before, src.body[s.end:])
	return src.verified(body, slices.Delete(slices.Clone(src.list), entry, entry+1))
}
