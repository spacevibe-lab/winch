package mcp

import (
	"regexp"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/toml"
	"winch.spacevibe.dev/core/internal/usage"
)

// A copy keeps the address and headers of a remote server, and the command, arguments and env of a local one (MS1).
// What the other agent cannot express is refused with a reason when the server would not work without it, else dropped
// and named.

// Conversion is a definition in the other agent's format, secrets included.
type Conversion struct {
	// JSON is the definition for Claude Code, Tables for Codex; the other one is empty.
	JSON   ojson.Value
	Tables []toml.NewTable
	Drops  []string
	SignIn bool
	// Refused is why no copy can be made; "" when one can.
	Refused string
}

// writableName is what both agents accept as a server name.
var writableName = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

func refused(reason string) Conversion { return Conversion{Refused: reason} }

const oddLayout = "Its definition has a form Winch does not know"

// Convert writes the definition of from for the other agent.
func Convert(from usage.CLI, name string, raw ojson.Value) Conversion {
	if !writableName.MatchString(name) {
		return refused("Its name has characters the other agent does not take")
	}
	var c Conversion
	if from == usage.Claude {
		c = toCodex(name, raw)
	} else {
		if slices.Contains(skippedNames, name) {
			return refused("Claude Code keeps this name for a server of its own")
		}
		c = toClaude(raw)
		if on, ok := raw.Member("enabled"); ok && c.Refused == "" {
			if yes, isBool := on.BoolValue(); isBool && !yes {
				c.Drops = append(c.Drops, "its turned-off state (the copy is on)")
			}
		}
	}
	if c.Refused == "" && c.Drops == nil {
		c.Drops = []string{}
	}
	return c
}

// sameDefinition says that both agents start or reach the same server with the same values, and that neither has a
// setting the other cannot hold.
func sameDefinition(claude, codex ojson.Value) bool {
	there, back := toCodex("s", claude), toClaude(codex)
	return there.Refused == "" && back.Refused == "" && len(there.Drops) == 0 && len(back.Drops) == 0 &&
		slices.Equal(fingerprint(claude), fingerprint(back.JSON))
}

func fingerprint(raw ojson.Value) []string {
	address, _ := raw.StringMember("url")
	env, _ := pairsOf(raw, "env")
	headers, _ := pairsOf(raw, "headers")
	var values []string
	for _, p := range env {
		values = append(values, "env\x00"+p.key+"\x00"+p.value)
	}
	for _, p := range headers {
		values = append(values, "header\x00"+strings.ToLower(p.key)+"\x00"+p.value)
	}
	slices.Sort(values)
	return append(append(commandWords(raw), "\x00", transportOf(usage.Claude, raw), address), values...)
}

type pair struct{ key, value string }

// pairsOf is a string → string object; ok is false for any other shape. A missing key is empty.
func pairsOf(raw ojson.Value, key string) (out []pair, ok bool) {
	value, there := raw.PresentMember(key)
	if !there {
		return nil, true
	}
	members, ok := value.ObjectValue()
	if !ok {
		return nil, false
	}
	for _, m := range members {
		text, isText := m.Value.StringValue()
		if !isText {
			return nil, false
		}
		out = append(out, pair{m.Key, text})
	}
	return out, true
}

func argsOf(raw ojson.Value) (out []string, ok bool) {
	value, there := raw.PresentMember("args")
	if !there {
		return []string{}, true
	}
	items, ok := value.ArrayValue()
	out = stringsOf(value)
	if out == nil {
		out = []string{}
	}
	return out, ok && len(out) == len(items)
}

func dropsOf(raw ojson.Value, kept ...string) []string {
	members, _ := raw.ObjectValue()
	keep := map[string]bool{}
	for _, k := range kept {
		keep[k] = true
	}
	out := []string{}
	for _, m := range members {
		if !keep[m.Key] {
			keep[m.Key] = true
			out = append(out, shownName(m.Key))
		}
	}
	return out
}

func hasPlaceholder(texts ...string) bool {
	for _, t := range texts {
		if strings.Contains(t, "${") {
			return true
		}
	}
	return false
}

const placeholderReason = "It uses a ${…} placeholder, which Codex does not fill in"

func toCodex(name string, raw ojson.Value) Conversion {
	base := []string{"mcp_servers", name}
	sub := func(key string, pairs []toml.NewPair) toml.NewTable {
		return toml.NewTable{Path: []string{"mcp_servers", name, key}, Pairs: pairs}
	}
	switch transportOf(usage.Claude, raw) {
	case stdio:
		command, _ := raw.StringMember("command")
		args, okArgs := argsOf(raw)
		env, okEnv := pairsOf(raw, "env")
		if !okArgs || !okEnv || strings.TrimSpace(command) == "" {
			return refused(oddLayout)
		}
		if hasPlaceholder(append([]string{command}, args...)...) {
			return refused(placeholderReason)
		}
		main := []toml.NewPair{{Key: "command", Value: command}}
		if len(args) > 0 {
			main = append(main, toml.NewPair{Key: "args", Value: args})
		}
		var values []toml.NewPair
		var names []string
		for _, e := range env {
			if m := wholeRef.FindStringSubmatch(e.value); m != nil && m[1] == e.key {
				names = append(names, e.key)
			} else if hasPlaceholder(e.value) {
				return refused(placeholderReason)
			} else {
				values = append(values, toml.NewPair{Key: e.key, Value: e.value})
			}
		}
		if names != nil {
			main = append(main, toml.NewPair{Key: "env_vars", Value: names})
		}
		c := Conversion{Tables: []toml.NewTable{{Path: base, Pairs: main}}, Drops: dropsOf(raw, "type", "command", "args", "env")}
		if values != nil {
			c.Tables = append(c.Tables, sub("env", values))
		}
		return c

	case httpKind:
		address, _ := raw.StringMember("url")
		headers, ok := pairsOf(raw, "headers")
		if !ok || strings.TrimSpace(address) == "" {
			return refused(oddLayout)
		}
		if _, helper := raw.PresentMember("headersHelper"); helper {
			return refused("A script makes its headers, and Winch does not copy that")
		}
		if hasPlaceholder(address) {
			return refused(placeholderReason)
		}
		main := []toml.NewPair{{Key: "url", Value: address}}
		var values, names []toml.NewPair
		for _, h := range headers {
			if m := bearerRef.FindStringSubmatch(h.value); m != nil && strings.EqualFold(h.key, "Authorization") {
				main = append(main, toml.NewPair{Key: "bearer_token_env_var", Value: m[1]})
			} else if m := wholeRef.FindStringSubmatch(h.value); m != nil {
				names = append(names, toml.NewPair{Key: h.key, Value: m[1]})
			} else if hasPlaceholder(h.value) {
				return refused(placeholderReason)
			} else {
				values = append(values, toml.NewPair{Key: h.key, Value: h.value})
			}
		}
		c := Conversion{Tables: []toml.NewTable{{Path: base, Pairs: main}}, Drops: dropsOf(raw, "type", "url", "headers"), SignIn: len(headers) == 0}
		if values != nil {
			c.Tables = append(c.Tables, sub("http_headers", values))
		}
		if names != nil {
			c.Tables = append(c.Tables, sub("env_http_headers", names))
		}
		return c

	case sse:
		return refused("Codex cannot connect to SSE servers")
	case ws:
		return refused("Codex cannot connect to WebSocket servers")
	}
	return refused(oddLayout)
}

const literalPlaceholderReason = "It holds the text ${, which Claude Code would read as a variable"

const oddVariable = "It names an environment variable with text that is not a variable's name"

func toClaude(raw ojson.Value) Conversion {
	if id, ok := raw.StringMember("environment_id"); ok && id != "local" {
		return refused("Codex runs it on another machine")
	}
	text := func(key, value string) ojson.Member { return ojson.Member{Key: key, Value: ojson.String(value)} }
	object := func(pairs []pair) ojson.Value {
		members := make([]ojson.Member, len(pairs))
		for i, p := range pairs {
			members[i] = text(p.key, p.value)
		}
		return ojson.Object(members...)
	}
	switch transportOf(usage.Codex, raw) {
	case stdio:
		command, _ := raw.StringMember("command")
		args, okArgs := argsOf(raw)
		env, okEnv := pairsOf(raw, "env")
		names, local := envVars(raw)
		if !okArgs || !okEnv || strings.TrimSpace(command) == "" {
			return refused(oddLayout)
		}
		if !local {
			return refused("Codex runs it on another machine")
		}
		if _, ok := raw.PresentMember("cwd"); ok {
			return refused("It runs in a folder of its own, which Claude Code cannot set")
		}
		literal := append([]string{command}, args...)
		for _, e := range env {
			literal = append(literal, e.value)
		}
		if hasPlaceholder(literal...) {
			return refused(literalPlaceholderReason)
		}
		for _, name := range names {
			if variable(name) == "" {
				return refused(oddVariable)
			}
		}
		for _, name := range names { // Codex prefers a value of env to the variable of the same name
			if !slices.ContainsFunc(env, func(p pair) bool { return p.key == name }) {
				env = append(env, pair{name, "${" + name + "}"})
			}
		}
		items := make([]ojson.Value, len(args))
		for i, a := range args {
			items[i] = ojson.String(a)
		}
		members := []ojson.Member{text("type", stdio), text("command", command), {Key: "args", Value: ojson.Array(items...)}}
		if len(env) > 0 {
			members = append(members, ojson.Member{Key: "env", Value: object(env)})
		}
		return Conversion{JSON: ojson.Object(members...), Drops: dropsOf(raw, "command", "args", "env", "env_vars", "enabled", "name", "environment_id")}

	case httpKind:
		address, _ := raw.StringMember("url")
		headers, okHeaders := pairsOf(raw, "http_headers")
		fromEnv, okEnv := pairsOf(raw, "env_http_headers")
		if !okHeaders || !okEnv || strings.TrimSpace(address) == "" {
			return refused(oddLayout)
		}
		if _, helper := raw.PresentMember("http_headers_helper"); helper {
			return refused("A script makes its headers, and Winch does not copy that")
		}
		if auth, ok := raw.StringMember("auth"); ok && auth != "oauth" {
			return refused("It signs in through Codex")
		}
		literal := []string{address}
		for _, h := range headers {
			literal = append(literal, h.value)
		}
		if hasPlaceholder(literal...) {
			return refused(literalPlaceholderReason)
		}
		for _, h := range fromEnv {
			if variable(h.value) == "" {
				return refused(oddVariable)
			}
			headers = append(headers, pair{h.key, "${" + h.value + "}"})
		}
		if name, ok := raw.StringMember("bearer_token_env_var"); ok {
			if variable(name) == "" {
				return refused(oddVariable)
			}
			headers = append(headers, pair{"Authorization", "Bearer ${" + name + "}"})
		}
		for i, h := range headers {
			if slices.ContainsFunc(headers[:i], func(p pair) bool { return strings.EqualFold(p.key, h.key) }) {
				return refused("It sets one header twice")
			}
		}
		members := []ojson.Member{text("type", httpKind), text("url", address)}
		if len(headers) > 0 {
			members = append(members, ojson.Member{Key: "headers", Value: object(headers)})
		}
		return Conversion{JSON: ojson.Object(members...), SignIn: len(headers) == 0,
			Drops: dropsOf(raw, "url", "http_headers", "env_http_headers", "bearer_token_env_var", "auth", "enabled", "name", "environment_id")}
	}
	return refused(oddLayout)
}
