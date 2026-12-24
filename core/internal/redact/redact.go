// Package redact masks recognisable credentials in the command lines the core reports (failed commands, running-tool
// targets, hook commands). It is best effort: a credential of a shape not listed here still shows.
//
// Apply it only at the wire projection. Hashes, keys and every write path keep the raw text, because writes re-read
// hooks and match them by their command text.
package redact

import (
	"regexp"
	"strings"
)

// Mark replaces a masked value.
const Mark = "•••"

// rule is a pattern with three groups: the text kept before the value, the value, and the text kept after it.
type rule struct{ re *regexp.Regexp }

// A value is quoted (the quotes go with it) or a run that stops at white space and quotes.
const value = `"[^"]*"|'[^']*'|[^\s"'` + "`" + `]+`

// secretName ends a header, member, parameter or variable name that holds a credential. A bare "key" is not one.
const secretName = `(?:(?:api|access|secret|auth|client|signing|routing|subscription|functions)[_-]?key|token|secret|password|passwd|credentials?)`

// headerName also takes the names that mean a credential only in a header. "Authorization" has a rule of its own.
const headerName = `(?:[a-z0-9_-]*(?:` + secretName + `|key|auth|signature|cookie|session-id))`

// scheme is kept in front of a header's value.
const scheme = `(?:(?:bearer|basic|token)\s+)?`

// Text up to the closing quote: a backslash belongs to it, unless it escapes that quote.
const (
	inDouble = `(?:\\[^"]|[^"\\\s])(?:\\[^"]|[^"\\])*`
	inSingle = `[^'\s][^']*`
)

const (
	headerFlag = `(?:^|\s)(?:-[a-z]*H|--header)[=\s\\]*?`
	memberName = `(?:` + secretName + `|private[_-]?key|(?:x-[a-z0-9-]*|\b)auth)`
	urlPath    = `[a-z0-9/_@%.~-]+`
)

var rules = []rule{
	// A quoted Authorization header, to its closing quote: some schemes take several parts (Token token="value").
	{regexp.MustCompile(`(?i)(` + headerFlag + `\\?"(?:proxy-)?authorization:\s*(?:[a-z][a-z0-9._-]*\s+)?)(` + inDouble + `)()`)},
	{regexp.MustCompile(`(?i)(` + headerFlag + `'(?:proxy-)?authorization:\s*(?:[a-z][a-z0-9._-]*\s+)?)(` + inSingle + `)()`)},
	// Authorization: <scheme> <value>, also as a JSON or shell assignment.
	{regexp.MustCompile(`(?i)(\bauthorization["']?\s*[:=]\s*["']?(?:[a-z][a-z0-9._-]*\s+)?)([^\s"'` + "`" + `]+)()`)},
	// A bare Bearer <value>.
	{regexp.MustCompile(`(\b[Bb]earer\s+)([A-Za-z0-9._~+/=-]{6,})()`)},
	// --token x, --password=x and the like; a value that starts with - is the next flag.
	{regexp.MustCompile(`(?i)((?:^|\s)--(?:token|password|passwd|secret|api-key|apikey|access-token|auth)(?:=|\s+))("[^"]*"|'[^']*'|[^\s"'` + "`" + `-][^\s"'` + "`" + `]*)()`)},
	// curl -u user:pass and --user user:pass; the user name stays.
	{regexp.MustCompile(`(\bcurl\b[^|;&\n]*?\s(?:-u|--user)(?:=|\s+)["']?[^\s"':]*:)([^\s"']+)()`)},
	// NAME=value where the environment-style NAME holds a secret word.
	{regexp.MustCompile(`((?:^|[^A-Za-z0-9_])[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)[A-Z0-9_]*=)(` + value + `)()`)},
	// scheme://user:password@host
	{regexp.MustCompile(userinfo)},
	// curl -H "X-API-Key: value", --header and joined short flags (-sSH); then the same without quotes.
	{regexp.MustCompile(`(?i)(` + headerFlag + `\\?"` + headerName + `:\s*` + scheme + `)(` + inDouble + `)()`)},
	{regexp.MustCompile(`(?i)(` + headerFlag + `'` + headerName + `:\s*` + scheme + `)(` + inSingle + `)()`)},
	{regexp.MustCompile(`(?i)(` + headerFlag + headerName + `:)([^\s"'` + "`" + `]+)()`)},
	// X-API-Key:value as an argument of its own, as HTTPie takes it.
	{regexp.MustCompile(`(?i)((?:^|[\s"'])x-` + headerName + `:\s*` + scheme + `)([^\s"'` + "`" + `]+)()`)},
	// "api_key": "value", also with the quotes escaped inside a double-quoted argument.
	{regexp.MustCompile(`(?i)("[a-z0-9_.-]*` + memberName + `\\?"\s*:\s*\\?"` + scheme + `)(` + inDouble + `)()`)},
	{regexp.MustCompile(`(?i)('[a-z0-9_.-]*` + memberName + `'\s*:\s*')(` + inSingle + `)()`)},
	// api_key=value in any case: a query parameter, a form field, a setting or a flag such as --client-secret=value.
	{regexp.MustCompile(`(?i)(` + secretName + `=)("[^"]*"|'[^']*'|[^\s"'` + "`" + `&=][^\s"'` + "`" + `&]*)()`)},
	// --client-secret value; a value that starts with - is the next flag.
	{regexp.MustCompile(`(?i)((?:^|\s)--[a-z0-9-]*-` + secretName + `\s+)("[^"]*"|'[^']*'|[^\s"'` + "`" + `-][^\s"'` + "`" + `]*)()`)},
	// Names that mean a credential only in a query string.
	{regexp.MustCompile(`(?i)([?&](?:key|sig|signature|auth)=)([^\s"'` + "`" + `&]+)()`)},
	// Webhook addresses, where the path is the credential.
	{regexp.MustCompile(`(?i)(\bhooks\.slack(?:-gov)?\.com/(?:services|workflows|triggers)/)(` + urlPath + `)()`)},
	{regexp.MustCompile(`(?i)(\bdiscord(?:app)?\.com/api/(?:v\d+/)?webhooks/[^\s/"']+/)(` + urlPath + `)()`)},
	{regexp.MustCompile(`(?i)(\bapi\.telegram\.org/(?:file/)?bot)(\d+:[a-z0-9_-]+)()`)},
	{regexp.MustCompile(`(?i)(\bwebhook\.office\.com/webhookb2/)(` + urlPath + `)()`)},
	{regexp.MustCompile(`(?i)(\bhooks\.zapier\.com/hooks/catch/)(` + urlPath + `)()`)},
	{regexp.MustCompile(`(?i)(\bmaker\.ifttt\.com/trigger/[^\s"']+/with/key/)(` + urlPath + `)()`)},
	// Token prefixes, so a pasted key is masked wherever it sits.
	{regexp.MustCompile(`()(\bsk-[A-Za-z0-9_-]{16,}|\bgh[oprsu]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bxox[a-z]-[A-Za-z0-9-]{10,}|\bxapp-[A-Za-z0-9-]{10,}|\bglpat-[A-Za-z0-9_-]{16,}|\bnpm_[A-Za-z0-9]{36}\b|\b[rs]k_(?:live|test)_[A-Za-z0-9]{10,}|\bAIza[A-Za-z0-9_-]{35}|\bAKIA[0-9A-Z]{16}\b|\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,})()`)},
}

const userinfo = `(\b[A-Za-z][A-Za-z0-9+.-]*://[^\s/@:"']+:)([^\s/"']+)(@)`

var userinfoRule = rule{regexp.MustCompile(userinfo)}

// Command masks the credentials in a command line or a line of error output.
func Command(text string) string {
	for _, r := range rules {
		text = r.apply(text)
	}
	return text
}

// Userinfo masks only the password of scheme://user:password@host, for a setting value that is not a command.
func Userinfo(text string) string { return userinfoRule.apply(text) }

func (r rule) apply(text string) string {
	if text == "" {
		return text
	}
	matches := r.re.FindAllStringSubmatchIndex(text, -1)
	if matches == nil {
		return text
	}
	var b strings.Builder
	last := 0
	for _, m := range matches {
		v := text[m[4]:m[5]]
		// A shell variable reference holds no secret, nor does a value that is only the wildcard of a permission rule, and
		// a mark is already masked.
		if v == "*" || strings.HasPrefix(v, "$") || strings.HasPrefix(v, Mark) {
			continue
		}
		b.WriteString(text[last:m[4]])
		b.WriteString(Mark)
		last = m[5]
	}
	b.WriteString(text[last:])
	return b.String()
}
