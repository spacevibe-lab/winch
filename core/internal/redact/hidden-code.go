package redact

import (
	"regexp"
	"strings"
)

// masked is a text with the marks set so far, and what each of them stands for in the text as it was given.
type masked struct {
	text  string
	marks []mark
}

// mark is one Mark: at is its place in the masked text, hidden the bytes of the given text behind it.
type mark struct {
	at     int
	hidden span
}

// mask replaces these parts of the text, in order and apart from each other, with a mark each.
func (m *masked) mask(spans []span) {
	if len(spans) == 0 {
		return
	}
	var b strings.Builder
	var marks []mark
	last, next := 0, 0 // next is the first old mark not looked at yet
	shift := 0         // from a place in the text to the same place in the given one
	old := func(until int) {
		for ; next < len(m.marks) && m.marks[next].at < until; next++ {
			o := m.marks[next]
			marks = append(marks, mark{b.Len() + o.at - last, o.hidden})
			shift = o.hidden.to - (o.at + len(Mark))
		}
	}
	for _, s := range spans {
		old(s.from)
		hidden := span{s.from + shift, 0}
		if n := len(marks); n > 0 && next > 0 && s.from < m.marks[next-1].at+len(Mark) { // it starts inside an old mark
			hidden.from = marks[n-1].hidden.from
			marks = marks[:n-1]
		}
		for ; next < len(m.marks) && m.marks[next].at < s.to; next++ {
			shift = m.marks[next].hidden.to - (m.marks[next].at + len(Mark))
		}
		hidden.to = s.to + shift
		if next > 0 && s.to < m.marks[next-1].at+len(Mark) { // it ends inside one
			hidden.to = m.marks[next-1].hidden.to
		}
		b.WriteString(m.text[last:s.from])
		marks = append(marks, mark{b.Len(), hidden})
		b.WriteString(Mark)
		last = s.to
	}
	old(len(m.text) + 1)
	b.WriteString(m.text[last:])
	m.text, m.marks = b.String(), marks
}

// hiddenCode follows a mark that hid more than a credential: a substitution, or an operator and what runs behind it. It never
// shows a byte of what it stands for, because that may be part of the credential.
const hiddenCode = "⟨…⟩"

// ShownCommand is Command for a person who reads what a command does. Where something that may run was masked with a
// credential, hiddenCode follows the mark, and hidesCode says so. In doubt it is there: a credential that holds such a
// character looks the same as code when it stands in a script of an inner shell.
func ShownCommand(text string) (shown string, hidesCode bool) {
	m := maskCommand(text)
	var b strings.Builder
	last := 0
	for _, k := range m.marks {
		if !mayRun(text, k.hidden) {
			continue
		}
		end := k.at + len(Mark)
		b.WriteString(m.text[last:end])
		b.WriteString(hiddenCode)
		last = end
	}
	if last == 0 {
		return m.text, false
	}
	return b.String() + m.text[last:], true
}

// innerShell is a program that may run an argument or its input as a command, so that quotes around code do not stop it.
var innerShell = regexp.MustCompile(`(?:^|[\s/;|&("'` + "`" + `])(?:(?:ba|z|da|k|c|tc|fi|a|r|s|mo)?sh|eval|su|trap|xargs|watch|parallel|tmux|screen|env|script|flock|source|entr)(?:[\s"'<;|&)]|$)|\s-[A-Za-z]*c[\s"']`)

// mayRun says whether a shell may run something in this part of a command.
func mayRun(text string, part span) bool {
	before := text[:part.from]
	// Behind these the quotes counted here can be wrong: a comment or a heredoc may hold one, a substitution starts anew.
	unsure := innerShell.MatchString(text) || strings.Contains(text[:part.to], "$'") ||
		strings.ContainsAny(before, "\n`") || strings.Contains(before, "$(") || strings.Contains(before, "<<")
	var quote byte
	for i := 0; i < part.to; i++ {
		c, rest, active := text[i], text[i:], quote == 0
		switch {
		case c == '\\' && quote != '\'':
			i++
			if i >= part.to {
				return false
			}
			c, rest, active = text[i], text[i:], false
		case c == '"' && quote != '\'', c == '\'' && quote != '"':
			if quote == 0 {
				quote = c
			} else {
				quote = 0
			}
			continue
		case quote == '"':
			active = c == '`' || c == '$'
		}
		if i < part.from || !active && !unsure {
			continue
		}
		switch c {
		case '`':
			return true
		case '$':
			if strings.HasPrefix(rest, "$(") {
				return true
			}
		case ';', '|', '&', '<', '>', '\n':
			if joinedStreams.MatchString(rest) { // 2>&1 runs nothing
				i += 2
				continue
			}
			// An operator at the end hides nothing: what runs next stands behind the mark.
			if strings.Trim(text[i:part.to], ";|&<>\n\"'") != "" {
				return true
			}
		}
	}
	return false
}

var joinedStreams = regexp.MustCompile(`^>&\d`)
