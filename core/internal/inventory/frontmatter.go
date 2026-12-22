package inventory

import (
	"bytes"
	"strings"
	"unicode"
	"unicode/utf8"

	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/textjs"
)

// ParseFrontmatter reads the "---" header of a SKILL.md or an agent .md file. Flat "key: value" lines only,
// values as text, ">" and "|" block scalars joined (folded with a space, literal with newlines), and a plain or quoted
// value that goes on over indented lines folded with a space. It is not a
// YAML parser: lists and nested maps are not understood and their lines are ignored. The result is empty when
// the text has no header; with a repeated key the last one wins. Ported from Frontmatter.swift.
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
		marker := trimSpace(raw)
		if isBlockMarker(marker) {
			var block []string
			for index+1 < len(lines) && (lines[index+1] == "" || startsWithSpace(lines[index+1])) {
				index++
				block = append(block, trimSpace(lines[index]))
			}
			sep := "\n"
			if strings.HasPrefix(marker, ">") {
				sep = " "
			}
			out[key] = trimSpace(strings.Join(block, sep))
		} else {
			value, used := continued(marker, lines[index+1:])
			index += used
			out[key] = Unquote(value)
		}
	}
	return out
}

// trimSpace trims Unicode White_Space, which is Foundation's whitespacesAndNewlines.
func trimSpace(s string) string { return strings.TrimFunc(s, unicode.IsSpace) }

// Unquote reads a YAML-ish scalar: "double" (JSON escapes), 'single' (” is a quote), or plain text.
func Unquote(value string) string {
	t := trimSpace(value)
	if strings.HasPrefix(t, `"`) {
		if doc, err := ojson.ParseString(t); err == nil {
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

// dropEnds is dropFirst().dropLast() by code point.
func dropEnds(s string) string {
	_, first := utf8.DecodeRuneInString(s)
	s = s[first:]
	_, last := utf8.DecodeLastRuneInString(s)
	return s[:len(s)-last]
}

// headerLines are the lines between the opening "---" and the first line that starts with "---", or false
// without a header. Works on bytes, as the Swift port does.
func headerLines(text string) ([]string, bool) {
	b := []byte(text)
	var start int
	switch {
	case bytes.HasPrefix(b, []byte("---\n")):
		start = 4
	case bytes.HasPrefix(b, []byte("---\r\n")):
		start = 5
	default:
		return nil, false
	}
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

// keyValue is ^([A-Za-z][\w-]*):\s*(.*)$ with an ASCII \w and a Unicode \s.
func keyValue(line string) (key, value string, ok bool) {
	if line == "" || !isASCIILetter(line[0]) {
		return "", "", false
	}
	end := 1
	for end < len(line) && isKeyByte(line[end]) {
		end++
	}
	if end >= len(line) || line[end] != ':' {
		return "", "", false
	}
	return line[:end], strings.TrimLeftFunc(line[end+1:], unicode.IsSpace), true
}

func isASCIILetter(b byte) bool { return b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z' }

func isKeyByte(b byte) bool { return isASCIILetter(b) || b >= '0' && b <= '9' || b == '_' || b == '-' }

// continued is the value with the indented lines that go on from it (or start it, when its key's line has none), folded
// with a space, and how many lines that took. A quoted value goes on to its closing quote, or not at all when there is
// none. A plain one stops at a comment, and is only its first line when a "key: value" follows, which YAML refuses.
func continued(value string, next []string) (string, int) {
	used := 0
	if value == "" {
		if len(next) == 0 || !startsWithSpace(next[0]) {
			return "", 0
		}
		value, used = trimSpace(next[0]), 1
		if value == "" || value[0] == '#' || value == "-" || strings.HasPrefix(value, "- ") || !isQuote(value[0]) && looksLikeKey(value) {
			return "", 0
		}
	}
	switch {
	case value[0] == '>' || value[0] == '|':
		return value, used
	case isQuote(value[0]):
		return continuedQuote(value, next, used)
	}
	parts, first := []string{value}, used
	for i := used; i < len(next); i++ {
		text := trimSpace(next[i])
		if text == "" {
			continue
		}
		if !startsWithSpace(next[i]) || text[0] == '#' {
			break
		}
		if looksLikeKey(text) {
			return value, first
		}
		parts, used = append(parts, text), i+1
	}
	return strings.Join(parts, " "), used
}

// continuedQuote is continued for a quoted value. In double quotes a line may end with a backslash, which joins the next
// line without a space; that line may start with an escaped space.
func continuedQuote(value string, next []string, used int) (string, int) {
	quote := value[:1]
	var out strings.Builder
	out.WriteString(quote)
	quotes := 0 // single quotes so far: a doubled one is text, so an odd count at the end of a line closes the value
	line, sep := value[1:], ""
	for i := used; ; i++ {
		if line != "" {
			slashes := len(line) - len(strings.TrimRight(line, `\`))
			joins := quote == `"` && slashes%2 == 1
			if joins {
				line = line[:len(line)-1]
			}
			out.WriteString(sep + line)
			sep = " "
			if joins {
				sep = ""
			}
			body, ends := strings.CutSuffix(line, quote)
			quotes += strings.Count(line, "'")
			if quote == "'" && ends && quotes%2 == 1 || quote == `"` && ends && (len(body)-len(strings.TrimRight(body, `\`)))%2 == 0 {
				return out.String(), i
			}
		}
		if i == len(next) || next[i] != "" && !startsWithSpace(next[i]) {
			return value, used // it never closes, so only its own line is its text
		}
		line = trimSpace(next[i])
		if quote == `"` && strings.HasPrefix(line, `\ `) {
			line = line[1:]
		}
	}
}

func isQuote(b byte) bool { return b == '"' || b == '\'' }

func looksLikeKey(text string) bool {
	return strings.HasSuffix(text, ":") || strings.Contains(text, ": ")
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
