package redact

import (
	"regexp"
	"strings"
)

// A masked value can hold more than a credential: a command substitution, or, where nobody quoted it, the operator that ends
// the word and what runs next. What stands there is not shown, because it may be part of the credential, but a command must
// never look as if it were not there, so a sign of it follows the mark: •••$(…), •••`…`, •••;….

// elided stands for text that was hidden with a credential and may run.
const elided = "…"

const operators = ";|&<>()"

var (
	codeSign      = regexp.MustCompile(Mark + `(?:[$<>]\(` + elided + `|` + "`" + elided + `|[;|&<>()]+` + elided + `)`)
	joinedStreams = regexp.MustCompile(`\d*>&\d`)
	// innerShell is a program that runs a quoted argument as a command, so operators count inside quotes too.
	innerShell = regexp.MustCompile(`(?:^|[\s/;|&("'])(?:(?:ba|z|da|k|fi)?sh\s+(?:-\S+\s+)*-[a-z]*c|eval|ssh|xargs|watch)\s`)
)

// HidesCode says that Command hid something in this text that may run, not only a credential.
func HidesCode(masked string) bool { return codeSign.MatchString(masked) }

// signOf is what has to follow the mark that replaces text[from:to]. quote is the quote around the value when its rule says
// so, 0 when the value brings its own quotes or has none.
func signOf(text string, from, to int, quote byte) string {
	// A redirect of one stream into another, as in 2>&1, runs nothing.
	v := joinedStreams.ReplaceAllStringFunc(text[from:to], func(m string) string { return strings.Repeat(" ", len(m)) })
	own := quote == 0 && strings.ContainsAny(v, `"'`)
	single := quote == '\'' || own && v[0] == '\''
	operator := -1
	for i := 0; i < len(v); i++ {
		rest := v[i:]
		switch {
		case v[i] == '`' && (!single || strings.Contains(rest[1:], "`")):
			return "`" + elided + "`"
		case strings.HasPrefix(rest, "$(") && (!single || strings.Contains(rest, ")")):
			// The value of an unquoted word ends at white space, and the text behind it shows.
			if !strings.Contains(rest, ")") {
				return "$(" + elided
			}
			return "$(" + elided + ")"
		case quote == 0 && !own && operator < 0 && strings.IndexByte(operators, v[i]) >= 0 && (i == 0 || v[i-1] != '\\'):
			operator = i
		}
	}
	if operator < 0 || !runsAt(text, from) {
		return ""
	}
	rest := strings.TrimLeft(v[operator:], operators)
	sign := v[operator : len(v)-len(rest)]
	if rest != "" {
		sign += elided
	}
	return sign
}

// runsAt says whether a shell reads an operator at this place as one: outside quotes, or inside those of an inner shell.
func runsAt(text string, at int) bool {
	var quote byte
	for i := 0; i < at; i++ {
		switch c := text[i]; {
		case c == '\\' && quote != '\'':
			i++
		case quote == 0 && (c == '"' || c == '\''):
			quote = c
		case c == quote:
			quote = 0
		}
	}
	return quote == 0 || innerShell.MatchString(text[:at])
}
