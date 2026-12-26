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
// credential, hiddenCode follows the mark, and hidesCode says so. It goes by the shell's operators and substitutions, and in
// doubt it is there, also for a password that only holds such a character. A value without one that another part of the
// command runs, as in TOKEN="evil now" sh -c '$TOKEN', shows as the mark alone.
func ShownCommand(text string) (shown string, hidesCode bool) {
	m := maskCommand(text)
	quoted := quotedData(text)
	var b strings.Builder
	last := 0
	for _, k := range m.marks {
		end := k.at + len(Mark)
		b.WriteString(m.text[last:end])
		last = end
		runs := programName.MatchString(text[:k.hidden.from])
		if operators := operatorsAtEnd(text, k.hidden); operators != "" && !runs {
			b.WriteString(operators)
		} else if runs || mayRun(text, k.hidden, quoted) {
			b.WriteString(hiddenCode)
			hidesCode = true
		}
	}
	return b.String() + m.text[last:], hidesCode
}

// operatorsAtEnd are the operators a value ends with, as in TOKEN=x; ./run, when nothing else in it could run. They belong to
// the shell and not to the credential only where nothing before them quotes, escapes or comments.
func operatorsAtEnd(text string, part span) string {
	value := text[part.from:part.to]
	bare := strings.TrimRight(value, ";|&)")
	if strings.ContainsAny(text[:part.to], "'\"\\`#\n") || strings.ContainsAny(bare, ";|&<>()") {
		return ""
	}
	return value[len(bare):]
}

// sender is a program that only sends its arguments; plain is a command without what makes quotes hard to follow.
var (
	sender        = regexp.MustCompile(`^\s*(?:curl|wget|https?)\s`)
	notPlain      = regexp.MustCompile("[\n`|]|\\$[({']|[<>]\\(")
	joinedStreams = regexp.MustCompile(`^>&\d`)
	// programName is a variable whose value is a program to run, which is masked for the PASS in its name.
	programName = regexp.MustCompile(`(?:ASKPASS|_COMMAND|_CMD|_PROGRAM|_HELPER)=["']?$`)
)

// quotedData says for each byte whether it is surely only text: escaped or in quotes, in a plain command of a sender. Any other
// program may run what it is given (sh -c, ssh, perl -e, a variable that holds a command), so for those it is nil.
func quotedData(text string) []bool {
	if !sender.MatchString(text) || notPlain.MatchString(text) {
		return nil
	}
	out := make([]bool, len(text))
	var quote byte
	for i := 0; i < len(text); i++ {
		c := text[i]
		out[i] = quote != 0
		switch {
		case c == '\\' && quote != '\'':
			if i++; i < len(text) {
				out[i] = true
			}
		case quote == 0 && (c == '"' || c == '\''):
			quote = c
		case c == quote:
			quote = 0
		case quote == 0 && (c == ';' || c == '&' && !(i > 0 && joinedStreams.MatchString(text[i-1:min(i+2, len(text))]))):
			return nil // another command follows
		}
	}
	return out
}

// mayRun says whether a shell may run something in this part of a command.
func mayRun(text string, part span, quoted []bool) bool {
	for i := part.from; i < part.to; i++ {
		if quoted != nil && quoted[i] {
			continue
		}
		switch text[i] {
		case '`':
			return true
		case '$':
			if strings.HasPrefix(text[i:], "$(") {
				return true
			}
		case ';', '|', '&', '<', '>', ')', '\n':
			if joinedStreams.MatchString(text[i:min(i+3, len(text))]) { // 2>&1 runs nothing
				i += 2
				continue
			}
			return true
		}
	}
	return false
}
