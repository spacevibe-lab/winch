package inventory

import (
	"bytes"
	"fmt"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/textjs"
)

// ParseFrontmatter reads the "---" header of a SKILL.md or an agent .md file. Flat "key: value" lines only,
// values as text: plain, quoted, or a ">" or "|" block, going on over indented lines as YAML reads them. It is not a
// YAML parser: lists and nested maps are not understood and their lines are ignored. The result is empty when
// the text has no header; with a repeated key the last one wins. Ported from Frontmatter.swift, which read one line of a
// plain or quoted value, kept comments and gave two spaces for an empty line in a ">" block.
//
// Difference to Swift, which counts grapheme clusters where it drops the first and last character of a
// malformed quoted value: this drops one code point.
func ParseFrontmatter(text string) map[string]string {
	out := map[string]string{}
	lines, ok := headerLines(text)
	if !ok {
		return out
	}
	for index := 0; index < len(lines); index++ {
		key, raw, ok := keyValue(lines[index])
		if !ok {
			continue
		}
		value, used := fieldValue(raw, lines[index+1:])
		out[key] = value
		index += used
	}
	return out
}

// trimSpace trims Unicode White_Space, which is Foundation's whitespacesAndNewlines.
func trimSpace(s string) string { return strings.TrimFunc(s, unicode.IsSpace) }

// Unquote reads a YAML-ish scalar: "double" (JSON and YAML escapes), 'single' (” is a quote), or plain text.
func Unquote(value string) string {
	t := trimSpace(value)
	if strings.HasPrefix(t, `"`) {
		if doc, err := ojson.ParseString(jsonEscapes(t)); err == nil {
			if s, ok := doc.Root().StringValue(); ok {
				return s
			}
		}
		return dropEnds(t)
	}
	if strings.HasPrefix(t, "'") && strings.HasSuffix(t, "'") && utf8.RuneCountInString(t) >= 2 {
		return strings.ReplaceAll(dropEnds(t), "''", "'")
	}
	return t
}

// yamlEscapes are the characters YAML escapes with a letter or a sign that JSON does not know.
var yamlEscapes = map[byte]rune{'0': 0, 'a': 7, 'v': 0xb, 'e': 0x1b, ' ': ' ', '\t': '\t', 'N': 0x85, '_': 0xa0, 'L': 0x2028, 'P': 0x2029}

// jsonEscapes spells a double-quoted YAML value as a JSON string: YAML has more escapes, and takes tabs and line breaks as
// they are. An escape neither knows stays, so the JSON reader refuses the value.
func jsonEscapes(text string) string {
	var out strings.Builder
	write := func(r rune) {
		if r > 0xffff {
			out.WriteRune(r)
		} else {
			fmt.Fprintf(&out, `\u%04x`, r)
		}
	}
	for i := 0; i < len(text); i++ {
		if text[i] < ' ' {
			write(rune(text[i]))
			continue
		}
		if text[i] != '\\' || i+1 == len(text) {
			out.WriteByte(text[i])
			continue
		}
		i++
		if r, ok := yamlEscapes[text[i]]; ok {
			write(r)
			continue
		}
		if digits := map[byte]int{'x': 2, 'U': 8}[text[i]]; digits > 0 && i+digits < len(text) {
			if code, err := strconv.ParseUint(text[i+1:i+1+digits], 16, 32); err == nil && code <= unicode.MaxRune {
				write(rune(code))
				i += digits
				continue
			}
		}
		out.WriteString(text[i-1 : i+1])
	}
	return out.String()
}

// dropEnds is dropFirst().dropLast() by code point.
func dropEnds(s string) string {
	_, first := utf8.DecodeRuneInString(s)
	s = s[first:]
	_, last := utf8.DecodeLastRuneInString(s)
	return s[:len(s)-last]
}

// headerLines are the lines between the opening "---", which may have spaces after it as Claude Code takes them, and the first line that starts with "---", or false
// without a header. Works on bytes, as the Swift port does.
func headerLines(text string) ([]string, bool) {
	b := []byte(strings.TrimPrefix(text, "\ufeff"))
	first, _, found := bytes.Cut(b, []byte{'\n'})
	if !found || !bytes.HasPrefix(first, []byte("---")) || len(bytes.Trim(first[3:], " \t\r")) > 0 {
		return nil, false
	}
	start := len(first) + 1
	fence := []byte("\n---")
	end, found := start, false
	for end+len(fence) <= len(b) {
		if b[end] == '\n' && bytes.Equal(b[end:end+len(fence)], fence) {
			found = true
			break
		}
		end++
	}
	if !found {
		return nil, false
	}
	if end > start && b[end-1] == '\r' {
		end--
	}
	if end < start {
		end = start
	}
	var lines []string
	for _, line := range bytes.Split(b[start:end], []byte{'\n'}) {
		line = bytes.TrimSuffix(line, []byte{'\r'})
		lines = append(lines, textjs.Repair(string(line)))
	}
	return lines, true
}

// keyValue is ^([A-Za-z][\w-]*)[ \t]*:\s*(.*)$ with an ASCII \w and a Unicode \s. The key may stand in quotes, as in YAML.
func keyValue(line string) (key, value string, ok bool) {
	if line != "" && isQuote(line[0]) {
		if end := strings.IndexByte(line[1:], line[0]); end > 0 {
			line = line[1:1+end] + line[end+2:]
		}
	}
	if line == "" || !isASCIILetter(line[0]) {
		return "", "", false
	}
	end := 1
	for end < len(line) && isKeyByte(line[end]) {
		end++
	}
	rest := strings.TrimLeft(line[end:], " \t")
	if !strings.HasPrefix(rest, ":") {
		return "", "", false
	}
	return line[:end], strings.TrimLeftFunc(rest[1:], unicode.IsSpace), true
}

func isASCIILetter(b byte) bool { return b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z' }

func isKeyByte(b byte) bool { return isASCIILetter(b) || b >= '0' && b <= '9' || b == '_' || b == '-' }

// fieldValue is the text of a field, from what stands on its key's line and the lines after it, and how many of those it
// took. A value may start on a later line, after empty lines and comments.
func fieldValue(first string, next []string) (string, int) {
	used := 0
	if withoutComment(first) == "" {
		for used < len(next) && withoutComment(next[used]) == "" {
			used++
		}
		if used == len(next) || !startsWithSpace(next[used]) {
			return "", 0
		}
		first = strings.TrimLeftFunc(next[used], unicode.IsSpace)
		used++
		if text := withoutComment(first); text == "-" || strings.HasPrefix(text, "- ") || !isQuote(text[0]) && looksLikeKey(text) {
			return "", 0 // a list or a map
		}
	}
	switch marker := withoutComment(first); {
	case isBlockMarker(marker):
		end := used
		for end < len(next) && (next[end] == "" || startsWithSpace(next[end])) {
			end++
		}
		block := make([]string, 0, end-used)
		for _, line := range next[used:end] {
			block = append(block, trimSpace(line))
		}
		if marker[0] == '>' {
			return trimSpace(folded(block)), end
		}
		return trimSpace(strings.Join(block, "\n")), end
	case isQuote(first[0]):
		return quoted(first, next, used)
	case first[0] == '>' || first[0] == '|':
		return trimSpace(first), used
	}
	return plain(first, next, used)
}

// plain is a value without quotes. It is only its first line when a "key: value" follows, which YAML refuses. A comment
// after it is left out, but only where YAML takes the value: else the "#" is text of someone who did not think of YAML.
func plain(first string, next []string, used int) (string, int) {
	lines, end := []string{trimSpace(first)}, used
	for i := used; i < len(next); i++ {
		line := trimSpace(next[i])
		if line != "" && (line[0] == '#' || !startsWithSpace(next[i])) {
			break
		}
		if looksLikeKey(withoutComment(line)) {
			return lines[0], used
		}
		lines = append(lines, line)
		if line != "" {
			end = i + 1
		}
	}
	lines = lines[:1+end-used]
	last := len(lines) - 1
	valid := !strings.ContainsRune("[]{}&*!%@`,", rune(first[0])) && !strings.HasPrefix(first, "- ") && !looksLikeKey(withoutComment(lines[0]))
	for _, line := range lines[:last] {
		valid = valid && withoutComment(line) == line
	}
	if valid {
		lines[last] = withoutComment(lines[last])
	}
	return folded(lines), end
}

// folded joins lines as YAML does: with a space, or with one line break for each empty line between them. Empty lines at the
// end are left out.
func folded(lines []string) string {
	var out strings.Builder
	empty := 0
	for _, line := range lines {
		if line == "" {
			empty++
			continue
		}
		if out.Len() > 0 {
			out.WriteString(foldBreak(empty))
		}
		out.WriteString(line)
		empty = 0
	}
	return out.String()
}

func foldBreak(empty int) string {
	if empty == 0 {
		return " "
	}
	return strings.Repeat("\n", empty)
}

// quoted is a quoted value, folded up to its closing quote. One that never closes is only its own line. In double quotes a
// line may end with a backslash, which joins the next line without a space. A quote with text after it is text too: YAML
// refuses it, but people write it, and then the last quote that ends a line closes the value.
func quoted(first string, next []string, used int) (string, int) {
	quote := first[0]
	out := []byte{quote}
	line, joined, empty, valid := first[1:], true, 0, true
	closed, closedAt := 0, 0
	for i := used; ; i++ {
		if i > used && line == "" {
			empty++
		} else {
			if !joined || empty > 0 {
				out = append(out, foldBreak(empty)...)
			}
			text, end, inner := quotedLine(line, quote, valid)
			out = append(out, text...)
			valid = valid && !inner
			if end == closes {
				if valid {
					return Unquote(string(append(out, quote))), i
				}
				closed, closedAt = len(out), i
				out = append(out, quote)
			}
			joined, empty = end == joins, 0
		}
		if i == len(next) || next[i] != "" && !startsWithSpace(next[i]) {
			if closed > 0 {
				return Unquote(string(append(out[:closed], quote))), closedAt
			}
			return Unquote(first), used
		}
		line = strings.TrimLeftFunc(next[i], unicode.IsSpace)
	}
}

type lineEnd int

const (
	goesOn lineEnd = iota
	closes         // the closing quote is on this line
	joins          // a backslash takes the line break away
)

// quotedLine is a line's part of a quoted value, without the spaces at its end unless one is escaped, how it ends, and
// whether it holds a quote with text after it. `valid` says that no line before it does: only then may a comment follow the
// closing quote, and are two single quotes always one that is text.
func quotedLine(line string, quote byte, valid bool) (text string, end lineEnd, inner bool) {
	kept := 0
	for i := 0; i < len(line); i++ {
		switch {
		case quote == '"' && line[i] == '\\':
			i++
			if i == len(line) {
				return line[:i-1], joins, inner
			}
			kept = i + 1
		case line[i] != quote:
		case quote == '\'' && strings.HasPrefix(line[i+1:], "'"):
			i++
			if (inner || !valid) && strings.TrimLeft(line[i+1:], " \t") == "" {
				return line[:i], closes, inner
			}
		default:
			rest := strings.TrimLeft(line[i+1:], " \t")
			if rest == "" || valid && !inner && rest[0] == '#' && len(rest) < len(line)-i-1 {
				return line[:i], closes, inner
			}
			inner = true
		}
	}
	return line[:kept] + strings.TrimRightFunc(line[kept:], unicode.IsSpace), goesOn, inner
}

// withoutComment is a plain line up to its comment: a "#" at its start or after a space.
func withoutComment(line string) string {
	line = trimSpace(line)
	for i := 0; i < len(line); i++ {
		if line[i] == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			return trimSpace(line[:i])
		}
	}
	return line
}

func isQuote(b byte) bool { return b == '"' || b == '\'' }

func looksLikeKey(text string) bool {
	return strings.HasSuffix(text, ":") || strings.Contains(text, ": ") || strings.Contains(text, ":\t")
}

// isBlockMarker: ">" or "|", optionally followed by one "+" or "-" and one indent digit, in either order.
func isBlockMarker(text string) bool {
	if text == "" || (text[0] != '>' && text[0] != '|') {
		return false
	}
	chomp, indent := 0, 0
	for _, r := range text[1:] {
		switch {
		case r == '+' || r == '-':
			chomp++
		case r >= '1' && r <= '9':
			indent++
		default:
			return false
		}
	}
	return chomp <= 1 && indent <= 1
}

func startsWithSpace(line string) bool {
	r, size := utf8.DecodeRuneInString(line)
	return size > 0 && unicode.IsSpace(r)
}
