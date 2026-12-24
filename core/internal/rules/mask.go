package rules

import (
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/redact"
)

// Credentials in rules never leave the core (S-R3). The masking is a wire projection: Service masks what it returns, and
// Store, the grid and every write keep the raw text. A write that names a rule accepts the masked text and resolves it
// back on the document it just read (resolveRule).

// maskRule is the rule text the shell is given. Only the specifier of Tool(specifier) is masked, between the untouched
// "Tool(" and ")", so no pattern can swallow the closing parenthesis; a final ":*" stays, because it says the rule is a
// prefix. A string that is not a rule, or whose tool name is itself a token, is masked whole. A text without a
// credential is returned byte for byte.
func maskRule(raw string) string {
	parsed, ok := ParseRule(raw)
	if !ok || redact.Command(parsed.Tool) != parsed.Tool {
		return redact.Command(raw)
	}
	if parsed.Specifier == nil {
		return raw
	}
	open, end := strings.IndexByte(raw, '('), strings.LastIndexByte(raw, ')')
	specifier, prefix := strings.CutSuffix(raw[open+1:end], ":*")
	masked := maskSpecifier(specifier)
	if prefix {
		masked += ":*"
	}
	return raw[:open+1] + masked + raw[end:]
}

// wildcard stands for a "*" while redact runs, which leaves a value that starts with "$" alone. The NUL cannot be in a
// rule read from a valid settings file by accident, and a specifier that has one is not treated specially.
const wildcard = "$\x00"

// maskSpecifier is redact.Command for a pattern: a "*" that is the whole value hides nothing and stays. Inside quotes it
// has to end the quoted text, because a header's value there can have several words.
func maskSpecifier(specifier string) string {
	if strings.Contains(specifier, "\x00") || strings.Contains(specifier, `\"`) || strings.Contains(specifier, `\'`) {
		return redact.Command(specifier)
	}
	var b strings.Builder
	var quote byte
	for i := 0; i < len(specifier); i++ {
		c := specifier[i]
		switch {
		case quote != 0 && c == quote:
			quote = 0
		case quote == 0 && (c == '"' || c == '\''):
			quote = c
		}
		if c == '*' && i > 0 && strings.IndexByte(" =:", specifier[i-1]) >= 0 {
			last := i+1 == len(specifier)
			if quote == 0 && (last || specifier[i+1] == ' ') || quote != 0 && !last && specifier[i+1] == quote {
				b.WriteString(wildcard)
				continue
			}
		}
		b.WriteByte(c)
	}
	return strings.ReplaceAll(redact.Command(b.String()), wildcard, "*")
}

// masked is the rule item as the shell sees it. Wide stays as computed from the raw text.
func (r Rule) masked() Rule {
	text := maskRule(r.Rule)
	if text == r.Rule {
		return r
	}
	r.ID = string(r.Scope) + ":" + string(r.Verdict) + ":" + text
	r.Rule, r.Tool, r.Specifier = text, nil, nil
	if parsed, ok := ParseRule(text); ok {
		tool := parsed.Tool
		r.Tool, r.Specifier = &tool, parsed.Specifier
	}
	return r
}

func maskedRules(rules []Rule) []Rule {
	out := make([]Rule, len(rules))
	for i, r := range rules {
		out[i] = r.masked()
	}
	return out
}

func maskedPairs(pairs []VerdictRule) []VerdictRule {
	out := make([]VerdictRule, len(pairs))
	for i, p := range pairs {
		out[i] = VerdictRule{Verdict: p.Verdict, Rule: maskRule(p.Rule)}
	}
	return out
}

// resolveRule is the raw text of the rule a caller names under verdict in the document just read: the one raw rule that
// is that text or is shown as it. None is 409 "already changed"; several are 409, also when one of them literally holds
// the mark, because the shell shows them as one.
func resolveRule(rule string, verdict Verdict, doc *ojson.Document, file string) (string, error) {
	permissions, present, err := permissionsOf(doc.Root(), file)
	if err != nil {
		return "", err
	}
	list := rulesOf(permissions, present, verdict)
	var found []string
	for _, raw := range list {
		if (raw == rule || maskRule(raw) == rule) && !slices.Contains(found, raw) {
			found = append(found, raw)
		}
	}
	switch len(found) {
	case 0:
		return "", coreerr.NewStatus(ruleChangedMessage, coreerr.StatusConflict)
	case 1:
		return found[0], nil
	}
	return "", coreerr.NewStatus(hiddenValueMessage, coreerr.StatusConflict)
}
