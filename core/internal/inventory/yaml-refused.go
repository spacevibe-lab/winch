package inventory

import (
	"regexp"
	"strings"
)

// Claude Code reads the header of a subagent as YAML and skips a file whose header YAML refuses. Before it gives up it puts
// quotes around every top-level value that holds a character special in YAML, so many headers a strict YAML reader refuses
// still load. yamlRefuses names only the faults that stay after that retry and that need no YAML reader to be sure of; the
// rules were compared with `claude plugin validate` of Claude Code 2.1.358. In doubt the answer is no, and the file is listed.

var (
	// yamlField is a top-level "key: value" the retry looks at.
	yamlField = regexp.MustCompile(`^([a-zA-Z_-]+):[ \t]+(.+)$`)
	// yamlSpecial is what makes the retry put quotes around a value.
	yamlSpecial = regexp.MustCompile("[{}\\[\\]*&#!|>%@`]|: ")
	// yamlWord starts a line of plain text: no list, comment, quote, flow collection or directive.
	yamlWord = regexp.MustCompile(`^[a-zA-Z]`)
	// nestedField is an indented "key: value" with nothing special in it.
	nestedField = regexp.MustCompile(`^ +[a-zA-Z_-]+: +[a-zA-Z0-9]`)
	// plainText is a value without quotes that ends on its line and stands for text.
	plainText = regexp.MustCompile(`^[a-zA-Z0-9]`)
)

// yamlRefuses says that a header is surely not YAML, also after Claude Code's retry. It reads top-level lines, and stops
// being sure at the first line it cannot place, because a quote or a bracket left open there changes what follows.
func yamlRefuses(lines []string) bool {
	for _, line := range lines {
		if strings.HasPrefix(line, "?") {
			return false // a key written the long way
		}
	}
	for i, line := range lines {
		if strings.TrimSpace(line) == "" || startsWithSpace(line) || line[0] == '#' {
			continue
		}
		field := yamlField.FindStringSubmatch(line)
		if field == nil {
			// Text that is no "key: value", where only a key can stand.
			if yamlWord.MatchString(line) && !strings.Contains(line, ":") {
				return true
			}
			if key, value, ok := keyValue(line); ok && key != "" && value == "" {
				continue // a list, a map or a text on the lines below
			}
			return false
		}
		value := strings.Trim(field[2], " \t")
		if value == "" {
			return false
		}
		switch {
		case strings.HasPrefix(value, "---"):
			return false // some readers take it for the start of a new document
		case yamlSpecial.MatchString(field[2]): // with the spaces at its end: "when: " holds a ": "
			if isQuote(value[0]) || strings.ContainsAny(value[:1], "[{|>&*!") {
				return false // it can go on over the next lines
			}
		case isQuote(value[0]):
			closed, rest := closingQuote(value)
			if !closed {
				// Nothing after it closes it, so the header ends inside the quotes.
				return !strings.Contains(strings.Join(lines[i+1:], "\n"), value[:1])
			}
			if rest != "" {
				return true // text after the closing quote
			}
		case plainText.MatchString(value) && strings.HasSuffix(value, ":"):
			return true // a key where a value stands
		case plainText.MatchString(value) && i+1 < len(lines) && nestedField.MatchString(lines[i+1]):
			return true // a "key: value" indented under a text
		}
	}
	return false
}

// closingQuote says whether a quoted value closes on its line, and what stands after that.
func closingQuote(value string) (closed bool, rest string) {
	quote := value[0]
	for i := 1; i < len(value); i++ {
		switch {
		case quote == '"' && value[i] == '\\':
			i++
		case value[i] != quote:
		case quote == '\'' && strings.HasPrefix(value[i+1:], "'"):
			i++
		default:
			return true, strings.TrimSpace(value[i+1:])
		}
	}
	return false, ""
}
