package mcp

import (
	"net/url"
	"regexp"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/redact"
	"winch.spacevibe.dev/core/internal/usage"
)

// Hidden is one env variable or header whose value stays in the core.
type Hidden struct {
	Kind string `json:"kind"` // env or header
	Name string `json:"name"`
	// From is the environment variable the value is read from; the file then holds no value.
	From string `json:"from,omitempty"`
}

// Definition is what the shell shows of a server.
type Definition struct {
	Transport string `json:"transport"`
	Command   string `json:"command,omitempty"`
	// HiddenArgs counts the arguments Command leaves out; URLHidden says that the address holds more than URL.
	HiddenArgs    int      `json:"hiddenArgs,omitempty"`
	URL           string   `json:"url,omitempty"`
	URLHidden     bool     `json:"urlHidden,omitempty"`
	Host          string   `json:"host,omitempty"`
	Hidden        []Hidden `json:"hidden"`
	ScriptMissing []string `json:"scriptMissing"`
}

// The transports.
const (
	stdio     = "stdio"
	httpKind  = "http"
	sse       = "sse"
	ws        = "ws"
	unknownIs = "unknown"
)

func transportOf(cli usage.CLI, raw ojson.Value) string {
	_, hasCommand := raw.StringMember("command")
	_, hasURL := raw.StringMember("url")
	if cli == usage.Codex {
		switch {
		case hasCommand:
			return stdio
		case hasURL:
			return httpKind
		}
		return unknownIs
	}
	kind, typed := raw.StringMember("type")
	switch {
	case hasCommand && (!typed || kind == stdio):
		return stdio
	case hasURL && (kind == httpKind || kind == "streamable-http"):
		return httpKind
	case hasURL && (kind == sse || kind == ws):
		return kind
	}
	return unknownIs
}

var (
	wholeRef  = regexp.MustCompile(`^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$`)
	bearerRef = regexp.MustCompile(`^Bearer \$\{([A-Za-z_][A-Za-z0-9_]*)\}$`)
)

var variableName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)

// variable is a name a copy may write as a variable; a key pasted where one belongs is not.
func variable(name string) string {
	if !variableName.MatchString(name) || keyLike(name) || redact.Command(name) != name {
		return ""
	}
	return name
}

func hiddenOf(cli usage.CLI, raw ojson.Value) []Hidden {
	out := []Hidden{}
	table := func(key, kind string, from func(string) string) {
		value, _ := raw.Member(key)
		members, _ := value.ObjectValue()
		for _, m := range members {
			text, _ := m.Value.StringValue()
			out = append(out, Hidden{Kind: kind, Name: shownName(m.Key), From: from(text)})
		}
	}
	literal := func(string) string { return "" }
	if cli == usage.Claude {
		reference := func(text string) string {
			for _, p := range []*regexp.Regexp{wholeRef, bearerRef} {
				if m := p.FindStringSubmatch(text); m != nil {
					return shownVariable(m[1])
				}
			}
			return ""
		}
		table("env", "env", reference)
		table("headers", "header", reference)
		return out
	}
	table("env", "env", literal)
	names, _ := envVars(raw)
	for _, name := range names {
		name = shownVariable(name)
		out = append(out, Hidden{Kind: "env", Name: name, From: name})
	}
	table("http_headers", "header", literal)
	table("env_http_headers", "header", shownVariable)
	if name, ok := raw.StringMember("bearer_token_env_var"); ok {
		out = append(out, Hidden{Kind: "header", Name: "Authorization", From: shownVariable(name)})
	}
	return out
}

// envVars are the names in Codex's env_vars; ok is false when one is read somewhere other than this Mac.
func envVars(raw ojson.Value) (names []string, ok bool) {
	ok = true
	list, _ := raw.Member("env_vars")
	items, _ := list.ArrayValue()
	for _, item := range items {
		name, plain := item.StringValue()
		if !plain {
			name, _ = item.StringMember("name")
			if source, has := item.StringMember("source"); has && source != "local" {
				ok = false
			}
		}
		if name != "" {
			names = append(names, name)
		}
	}
	return names, ok
}

// skippedNames are Claude Code's own servers: it does not load a definition with one of these names.
var skippedNames = []string{"workspace", "claude-in-chrome", "computer-use", "Claude Preview", "Claude Browser"}

// skipped is why Claude Code does not load a definition; "" when it does.
func skipped(name string, raw ojson.Value) string {
	address, hasURL := raw.StringMember("url")
	_, typed := raw.StringMember("type")
	switch {
	case slices.Contains(skippedNames, name):
		return "Claude Code keeps this name for a server of its own"
	case transportOf(usage.Claude, raw) != unknownIs:
		if transportOf(usage.Claude, raw) != stdio && strings.TrimSpace(address) == "" {
			return "It has no URL"
		}
		return ""
	case hasURL && !typed:
		return "It has a URL but no type, for example \"http\""
	}
	return "It has no command or a type Claude Code does not know"
}

// endpoint is what Claude Code compares to find that a plugin's server is one the person already has; "" for none.
func endpoint(raw ojson.Value) string {
	address, ok := raw.StringMember("url")
	if !ok {
		return strings.Join(commandWords(raw), "\x00")
	}
	u, err := url.Parse(address)
	if err != nil || u.Host == "" {
		return address
	}
	u.Scheme, u.Host = strings.ToLower(u.Scheme), strings.ToLower(u.Host)
	if (u.Scheme == "https" && u.Port() == "443") || (u.Scheme == "http" && u.Port() == "80") {
		u.Host = strings.TrimSuffix(u.Host, ":"+u.Port())
	}
	u.Path = strings.TrimSuffix(u.Path, "/")
	u.RawPath = ""
	return u.String()
}

func (e Entry) definition(cli usage.CLI) Definition {
	d := Definition{Transport: transportOf(cli, e.Raw), Hidden: hiddenOf(cli, e.Raw), ScriptMissing: []string{}}
	if d.Transport == stdio {
		words := commandWords(e.Raw)
		d.Command, d.HiddenArgs = showCommand(words)
		d.HiddenArgs += unreadArgs(e.Raw)
		d.ScriptMissing = missingScripts(words)
		return d
	}
	if address, ok := e.Raw.StringMember("url"); ok {
		d.URL, d.Host, d.URLHidden = showURL(address)
	}
	return d
}

func commandWords(raw ojson.Value) []string {
	command, _ := raw.StringMember("command")
	args, _ := raw.Member("args")
	return append([]string{command}, stringsOf(args)...)
}

// unreadArgs counts what stands in args and is no text.
func unreadArgs(raw ojson.Value) int {
	value, there := raw.PresentMember("args")
	if !there {
		return 0
	}
	items, isList := value.ArrayValue()
	if !isList {
		return 1
	}
	return len(items) - len(stringsOf(value))
}

// missingScripts are the absolute script paths the command runs when none of them exists. A command with a
// placeholder, a package runner (npx, uvx) or a relative path cannot be checked and gives none.
func missingScripts(words []string) []string {
	quoted := make([]string, len(words))
	for i, word := range words {
		if strings.Contains(word, "${") {
			return []string{}
		}
		quoted[i] = "'" + strings.ReplaceAll(word, "'", `'\''`) + "'"
	}
	paths, others := inventory.ScriptPaths(strings.Join(quoted, " "))
	if others || slices.ContainsFunc(paths, func(p string) bool { return !isScript(p) || fsx.PathPresence(p) != fsx.Missing }) {
		return []string{}
	}
	return paths
}
