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

// Mark replaces a masked value. A sign follows it when something that may run was hidden with the value (signOf).
const Mark = "•••"

// rule is a pattern with three groups: the text kept before the value, the value, and the text kept after it. A value
// that matches keep, or does not match need, is not a credential and stays.
type rule struct {
	re, keep, need *regexp.Regexp
	// quote is the quote the value stands in, for a rule that finds the value inside one.
	quote byte
}

// quotedValue is a quoted value (the quotes go with it) and what is joined to it, as in 'a'b or "a"'b'. value is that or
// a run that stops at white space and quotes; a backslash carries it over a space.
const (
	quotedValue = `(?:` + quoted + `|"[^"]*")` + wordTail
	value       = quotedValue + `|(?:\\ |[^\s"'` + "`" + `])+`
)

// secretName ends a header, member, parameter or variable name that holds a credential. A bare "key" is not one.
const secretName = `(?:(?:api|access|secret|auth|client|signing|routing|subscription|functions|account)[_-]?key|token|secret|password|passwd|passphrase|credentials?)`

// headerName also takes the names that mean a credential only in a header. "Authorization" has a rule of its own.
const headerName = `(?:[a-z0-9_-]*(?:` + secretName + `|key|auth|signature|cookie|session-id))`

// scheme is kept in front of a header's value.
const scheme = `(?:(?:bearer|basic|token)\s+)?`

// Text up to the closing quote: a backslash belongs to it, unless it escapes that quote.
const (
	inDouble = `(?:\\[^"]|[^"\\\s])(?:\\[^"]|[^"\\])*`
	inSingle = `[^'\s][^']*`
)

// sqlString is a string in a SQL statement, also spelled inside a single-quoted shell argument.
const sqlString = `'\\''[^']+'\\''|'"'"'[^']+'"'"'|'[^'\s][^']*'`

const (
	headerFlag = `(?:(?:^|\s)(?:-[a-z]*H|--header)|\.extraheader)[=\s\\]*?`
	pairFlag   = `(?:^|\s)(?:-e|--env|--build-arg|-var|--set|--set-string|--from-literal)(?:=|\s+)`
	pairName   = `[a-z0-9_.-]*(?:` + secretName + `(?:(?-i:_[A-Z0-9_]+)|\d+)?|[_.-]key|[_.-]auth|pass|_pwd)`
	memberName = `(?:` + secretName + `|private[_-]?key|(?:\b|_)pass|(?:x-[a-z0-9-]*|\b)auth)`
	urlPath    = `[a-z0-9/_@%.~-]+`
)

var rules = []rule{
	// A quoted Authorization header, to its closing quote: some schemes take several parts (Token token="value").
	{re: regexp.MustCompile(`(?i)(` + headerFlag + `\\?"(?:proxy-)?authorization:\s*(?:[a-z][a-z0-9._-]*\s+)?)(` + inDouble + `)()`), quote: '"'},
	{re: regexp.MustCompile(`(?i)(` + headerFlag + `'(?:proxy-)?authorization:\s*(?:[a-z][a-z0-9._-]*\s+)?)(` + inSingle + `)()`), quote: '\''},
	// Authorization: <scheme> <value>, also as a JSON or shell assignment.
	{re: regexp.MustCompile(`(?i)(\bauthorization["']?\s*[:=]\s*["']?(?:[a-z][a-z0-9._-]*\s+)?)([^\s"'` + "`" + `]+)()`)},
	// A bare Bearer <value>.
	{re: regexp.MustCompile(`(\b[Bb]earer\s+)([A-Za-z0-9._~+/=-]{6,})()`), keep: longFlag},
	// --token x, --password=x and the like; a value that starts with - is the next flag. Some programs take the long name
	// after a single dash.
	{re: regexp.MustCompile(`(?i)((?:^|\s)(?:--(?:token|password|passwd|passphrase|pass|secret|api-key|apikey|access-token|auth|oauth2-bearer|bearer|authtoken|auth-?key|account-key|secret_key|secret-string|requirepass|masterauth|password[12])|-(?:token|password|passwd|passphrase|storepass|keypass|newPassword|oldPassword|adminPassword))(?:=|(?:\\?\s)+))(` + quotedValue + `|[^\s"'` + "`" + `-](?:\\ |[^\s"'` + "`" + `])*)()`)},
	// A whole NAME=value in quotes behind a flag that takes one: docker run -e "DB_PASSWORD=a b".
	{re: regexp.MustCompile(`(?i)(` + pairFlag + `"` + pairName + `=)(` + inDouble + `)()`), quote: '"'},
	{re: regexp.MustCompile(`(?i)(` + pairFlag + `'` + pairName + `=)(` + inSingle + `)()`), quote: '\''},
	// NAME=value where the environment-style NAME holds a secret word.
	{re: regexp.MustCompile(`((?:^|[^A-Za-z0-9_])[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|AUTH)[A-Z0-9_]*=)(` + value + `)()`)},
	// scheme://user:password@host
	{re: regexp.MustCompile(userinfo)},
	// https://token@host: a user name this long, with a digit, is a token.
	{re: regexp.MustCompile(`(\bhttps?://)([A-Za-z0-9_-]{20,})(@)`), need: digit},
	// SQL: IDENTIFIED BY 'x', PASSWORD 'x', PASSWORD = 'x', PASSWORD('x') and SQLCipher's PRAGMA key = 'x'.
	{re: regexp.MustCompile(`(?i)(\bidentified\s+(?:with\s+\S+\s+)?by\s+(?:password\s+)?)(` + quoted + `)()`)},
	{re: regexp.MustCompile(`(?i)((?:\b(?:alter|create)\s+(?:user|role|login|group|server|master\s+key|database)\s[^\n]*?\bpassword|\bpragma\s+(?:re)?key)\s*[\s=(]\s*|\bset\s+password\b[^\n=;"]*=\s*(?:(?:old_)?password\s*\(\s*)?|\bpassword\s*=\s*(?:old_)?password\s*\(\s*)(` + sqlString + `)()`)},
	// The short names, PWD only behind another word: PWD and OLDPWD are folders.
	{re: regexp.MustCompile(`((?:^|[^A-Za-z0-9_])(?:(?:[A-Z0-9_]*_)?[A-Z0-9]*PASS|[A-Z0-9_]*PASSPHRASE|[A-Z0-9_]+_PWD)=)(` + value + `)()`), keep: count},
	{re: regexp.MustCompile(`(?i)((?:\b|_)pass=)(` + quotedValue + `|[^\s"'` + "`" + `&=][^\s"'` + "`" + `&]*)()`), keep: count},
	{re: regexp.MustCompile(`(?i)([;?&]\s*pwd=)([^\s"'` + "`" + `&;/~.][^\s"'` + "`" + `&;]*)()`)},
	// curl -H "X-API-Key: value", --header and joined short flags (-sSH); then the same without quotes.
	{re: regexp.MustCompile(`(?i)(` + headerFlag + `\\?"` + headerName + `:\s*` + scheme + `)(` + inDouble + `)()`), quote: '"'},
	{re: regexp.MustCompile(`(?i)(` + headerFlag + `'` + headerName + `:\s*` + scheme + `)(` + inSingle + `)()`), quote: '\''},
	{re: regexp.MustCompile(`(?i)(` + headerFlag + headerName + `:)([^\s"'` + "`" + `]+)()`)},
	// X-API-Key:value as an argument of its own, as HTTPie takes it.
	{re: regexp.MustCompile(`(?i)((?:^|[\s"'])x-` + headerName + `:\s*` + scheme + `)([^\s"'` + "`" + `]+)()`)},
	// "api_key": "value", also with the quotes escaped inside a double-quoted argument.
	{re: regexp.MustCompile(`(?i)("[a-z0-9_.-]*` + memberName + `\\?"\s*:\s*\\?"` + scheme + `)(` + inDouble + `)()`), quote: '"'},
	{re: regexp.MustCompile(`(?i)('[a-z0-9_.-]*` + memberName + `'\s*:\s*')(` + inSingle + `)()`), quote: '\''},
	// api_key=value in any case: a query parameter, a form field, a setting or a flag such as --client-secret=value.
	{re: regexp.MustCompile(`(?i)(` + secretName + `=)(` + quotedValue + `|[^\s"'` + "`" + `&=][^\s"'` + "`" + `&]*)()`)},
	// --client-secret value; a value that starts with - is the next flag.
	{re: regexp.MustCompile(`(?i)((?:^|\s)--[a-z0-9-]*-` + secretName + `(?:\\?\s)+)(` + quotedValue + `|[^\s"'` + "`" + `-](?:\\ |[^\s"'` + "`" + `])*)()`)},
	// Names that mean a credential only in a query string.
	{re: regexp.MustCompile(`(?i)([?&](?:key|sig|signature|auth)=)([^\s"'` + "`" + `&]+)()`)},
	// Webhook addresses, where the path is the credential.
	{re: regexp.MustCompile(`(?i)(\bhooks\.slack(?:-gov)?\.com/(?:services|workflows|triggers)/)(` + urlPath + `)()`)},
	{re: regexp.MustCompile(`(?i)(\bdiscord(?:app)?\.com/api/(?:v\d+/)?webhooks/[^\s/"']+/)(` + urlPath + `)()`)},
	{re: regexp.MustCompile(`(?i)(\bapi\.telegram\.org/(?:file/)?bot)(\d+:[a-z0-9_-]+)()`)},
	{re: regexp.MustCompile(`(?i)(\bwebhook\.office\.com/webhookb2/)(` + urlPath + `)()`)},
	{re: regexp.MustCompile(`(?i)(\bhooks\.zapier\.com/hooks/catch/)(` + urlPath + `)()`)},
	{re: regexp.MustCompile(`(?i)(\bmaker\.ifttt\.com/trigger/[^\s"']+/with/key/)(` + urlPath + `)()`)},
	{re: regexp.MustCompile(`(?i)(\bhook\.[a-z0-9-]+\.make\.com/)(` + urlPath + `)()`)},
	// A webhook address on any other host (Mattermost, Rocket.Chat, n8n, Home Assistant, Lark): what follows a hook,
	// hooks, webhook or webhooks folder, when it holds an id of 16 characters or more, with a digit. A name with an extension is a file, one without a digit
	// a page.
	{re: regexp.MustCompile(`(?i)(\bhttps?://[^\s"'/]+/(?:[^\s"'?#]*/)?(?:web)?hooks?(?:-test)?/)((?:[a-z0-9_-]{1,15}/)*[a-z0-9_-]{16,}(?:/[a-z0-9_-]+)*)([^a-z0-9_.-]|$)`), need: digit},
	// Token prefixes, so a pasted key is masked wherever it sits.
	{re: regexp.MustCompile(`()(\bsk-[A-Za-z0-9_-]{16,}|\bgh[oprsu]_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}|\bxox[a-z]-[A-Za-z0-9-]{10,}|\bxapp-[A-Za-z0-9-]{10,}|\bglpat-[A-Za-z0-9_-]{16,}|\bnpm_[A-Za-z0-9]{36}\b|\b[rs]k_(?:live|test)_[A-Za-z0-9]{10,}|\bAIza[A-Za-z0-9_-]{35}|\bA[KS]IA[0-9A-Z]{16}\b|\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,})()`)},
	{re: regexp.MustCompile(`()(\bhf_[A-Za-z0-9]{30,}|\bdop_v1_[a-f0-9]{40,}|\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}|\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{30,}|\bpypi-AgE[A-Za-z0-9_-]{20,}|\blin_api_[A-Za-z0-9]{30,}|\bntn_[A-Za-z0-9]{30,}|\bxai-[A-Za-z0-9]{20,}|\bgsk_[A-Za-z0-9]{20,}|\bwhsec_[A-Za-z0-9+/=]{20,}|\brubygems_[a-f0-9]{30,}|\bGOCSPX-[A-Za-z0-9_-]{20,}|\bya29\.[A-Za-z0-9_-]{20,}|\bsbp_[a-f0-9]{40}|\bdckr_pat_[A-Za-z0-9_-]{20,}|\btskey-[a-z]+-[A-Za-z0-9-]{10,}|\bAGE-SECRET-KEY-1[A-Z0-9]{20,}|\bPMAK-[A-Za-z0-9-]{20,})()`)},
}

// The user name can be empty, as in redis://:password@host.
const userinfo = `(\b[A-Za-z][A-Za-z0-9+.-]*://[^\s/@:"']*:)([^\s/"']+)(@)`

var (
	// count is what PASS and pass hold when they are a number or a switch, and a folder a command finds.
	count    = regexp.MustCompile(`^(?:\d{1,3}|true|false|yes|no|"\$\(pwd\)");?$`)
	longFlag = regexp.MustCompile(`^--[a-z-]+$`)
	digit    = regexp.MustCompile(`\d`)
)

var userinfoRule = rule{re: regexp.MustCompile(userinfo)}

// Command masks the credentials in a command line or a line of error output.
func Command(text string) string {
	text = maskTools(text)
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
		if holdsNoSecret(v) || r.keep != nil && r.keep.MatchString(v) || r.need != nil && !r.need.MatchString(v) {
			continue
		}
		b.WriteString(text[last:m[4]])
		b.WriteString(Mark)
		b.WriteString(signOf(text, m[4], m[5], r.quote))
		last = m[5]
	}
	b.WriteString(text[last:])
	return b.String()
}

// quotedVariable is a value that is one shell variable in double quotes; defaultValue a variable with a literal to use
// when it is not set.
var (
	quotedVariable = regexp.MustCompile(`^\\?"\$(?:\w+|\{\w+\})\\?"$`)
	defaultValue   = regexp.MustCompile(`^\$\{\w+:?[-=][^$}]`)
)

// holdsNoSecret: a shell variable reference ($'x' is a string), an empty string, the wildcard of a permission rule, or a mark already set.
func holdsNoSecret(v string) bool {
	switch {
	case v == "*", v == `""`, v == `''`, strings.HasPrefix(v, Mark), quotedVariable.MatchString(v):
		return true
	}
	return strings.HasPrefix(v, "$") && !strings.HasPrefix(v, "$'") && !defaultValue.MatchString(v)
}
