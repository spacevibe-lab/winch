package mcp

import (
	"regexp"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/inventory"
	"winch.spacevibe.dev/core/internal/ojson"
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
	Transport     string   `json:"transport"`
	Command       string   `json:"command,omitempty"`
	URL           string   `json:"url,omitempty"`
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
	case hasURL && (!typed || kind == httpKind || kind == "streamable-http"):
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

func hiddenOf(cli usage.CLI, raw ojson.Value) []Hidden {
	out := []Hidden{}
	table := func(key, kind string, from func(string) string) {
		value, _ := raw.Member(key)
		members, _ := value.ObjectValue()
		for _, m := range members {
			text, _ := m.Value.StringValue()
			out = append(out, Hidden{Kind: kind, Name: m.Key, From: from(text)})
		}
	}
	literal := func(string) string { return "" }
	if cli == usage.Claude {
		reference := func(text string) string {
			for _, p := range []*regexp.Regexp{wholeRef, bearerRef} {
				if m := p.FindStringSubmatch(text); m != nil {
					return m[1]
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
		out = append(out, Hidden{Kind: "env", Name: name, From: name})
	}
	table("http_headers", "header", literal)
	table("env_http_headers", "header", func(name string) string { return name })
	if name, ok := raw.StringMember("bearer_token_env_var"); ok {
		out = append(out, Hidden{Kind: "header", Name: "Authorization", From: name})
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

func (e Entry) definition(cli usage.CLI) Definition {
	d := Definition{Transport: transportOf(cli, e.Raw), Hidden: hiddenOf(cli, e.Raw), ScriptMissing: []string{}}
	if d.Transport == stdio {
		words := commandWords(e.Raw)
		d.Command = strings.Join(maskArgs(words), " ")
		d.ScriptMissing = missingScripts(words)
		return d
	}
	if address, ok := e.Raw.StringMember("url"); ok {
		d.URL = maskURL(address)
		d.Host = hostOf(d.URL)
	}
	return d
}

func commandWords(raw ojson.Value) []string {
	command, _ := raw.StringMember("command")
	args, _ := raw.Member("args")
	return append([]string{command}, stringsOf(args)...)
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
	if others || slices.ContainsFunc(paths, func(p string) bool { return fsx.PathPresence(p) != fsx.Missing }) {
		return []string{}
	}
	return paths
}
