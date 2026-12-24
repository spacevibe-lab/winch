package usage

import (
	"bytes"
	"regexp"
	"slices"
	"strings"

	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/textjs"
)

// MCP use is read from parsed records, never from the text of a line: a tool name quoted in a message, an argument
// or a result is not a call. Only the tool or server name and the day are kept.
const (
	mcpPrefix = "mcp__"
	// mcpServerKey prefixes a key that holds a server's name as Codex's own events spell it.
	mcpServerKey = "server:"
)

var (
	needleMCP          = []byte(mcpPrefix)
	needleToolUse      = []byte(`"tool_use"`)
	needleFunctionCall = []byte(`"function_call"`)
	// The two spellings of Codex's MCP events: mcp_tool_call(_end) and the McpToolCall turn item.
	needleMCPEvent = []byte("mcp_tool_call")
	needleMCPItem  = []byte("McpToolCall")

	recordDayPattern = regexp.MustCompile(`^([0-9]{4}-[0-9]{2}-[0-9]{2})T`)
)

// mcpRecord parses a line and returns it with its own day: a timestamp inside a tool's arguments is not the record's.
func mcpRecord(line []byte, fallbackDay string) (ojson.Value, string, bool) {
	doc, err := ojson.ParseString(textjs.Repair(string(line)))
	if err != nil {
		return ojson.Value{}, "", false
	}
	root := doc.Root()
	day := fallbackDay
	if at, ok := root.StringMember("timestamp"); ok {
		if m := recordDayPattern.FindStringSubmatch(at); m != nil {
			day = m[1]
		}
	}
	return root, day, true
}

func isMCPName(name string) bool {
	return len(name) > len(mcpPrefix) && strings.HasPrefix(name, mcpPrefix)
}

// claudeMCP notes the tool_use blocks of an assistant record that call an MCP tool.
func claudeMCP(line []byte, rec *fileRecord, fallbackDay string) {
	if !bytes.Contains(line, needleMCP) || !bytes.Contains(line, needleToolUse) {
		return
	}
	root, day, ok := mcpRecord(line, fallbackDay)
	if !ok {
		return
	}
	if kind, _ := root.StringMember("type"); kind != "assistant" {
		return
	}
	message, ok := root.Member("message")
	if !ok {
		return
	}
	content, ok := message.Member("content")
	if !ok {
		return
	}
	blocks, _ := content.ArrayValue()
	for _, block := range blocks {
		if kind, _ := block.StringMember("type"); kind != "tool_use" {
			continue
		}
		if name, _ := block.StringMember("name"); isMCPName(name) {
			note(rec.MCP, name, day)
		}
	}
}

// codexMCP notes an MCP call of a rollout: a function_call named by its namespace (or, in older rollouts, by its
// name), or one of the events that name the server. One call can show as both; only sessions and days count.
func codexMCP(line []byte, rec *fileRecord, fallbackDay string) {
	call := bytes.Contains(line, needleMCP) && bytes.Contains(line, needleFunctionCall)
	if !call && !bytes.Contains(line, needleMCPEvent) && !bytes.Contains(line, needleMCPItem) {
		return
	}
	root, day, ok := mcpRecord(line, fallbackDay)
	if !ok {
		return
	}
	payload, ok := root.Member("payload")
	if !ok {
		return
	}
	kind, _ := root.StringMember("type")
	payloadType, _ := payload.StringMember("type")
	var server string
	switch {
	case kind == "response_item" && payloadType == "function_call":
		if key := codexCallKey(payload); key != "" {
			note(rec.MCP, key, day)
		}
		return
	case kind == "event_msg" && payloadType == "mcp_tool_call_end":
		if invocation, ok := payload.Member("invocation"); ok {
			server, _ = invocation.StringMember("server")
		}
	case kind == "event_msg" && payloadType == "item_completed":
		if item, ok := payload.Member("item"); ok {
			if t, _ := item.StringMember("type"); t == "McpToolCall" || t == "mcp_tool_call" {
				server, _ = item.StringMember("server")
			}
		}
	}
	if server != "" {
		note(rec.MCP, mcpServerKey+server, day)
	}
}

// codexCallKey is the key of a function_call, or "" when it is no MCP call.
func codexCallKey(payload ojson.Value) string {
	if namespace, ok := payload.PresentMember("namespace"); ok {
		s, _ := namespace.StringValue()
		if s = strings.TrimSuffix(s, "__"); isMCPName(s) {
			return s
		}
		return ""
	}
	if name, _ := payload.StringMember("name"); isMCPName(name) {
		return name
	}
	return ""
}

// mcpName is a server's name as the CLI writes it into a tool name. Claude Code replaces per UTF-16 unit and keeps
// "-"; Codex replaces per character and does not.
func mcpName(cli CLI, server string) string {
	var b strings.Builder
	for _, r := range server {
		switch {
		case r == '_' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' && cli == Claude:
			b.WriteRune(r)
		case r > 0xFFFF && cli == Claude:
			b.WriteString("__")
		default:
			b.WriteByte('_')
		}
	}
	return b.String()
}

// MCPLast is the latest day a server was used, nil when the logs show no use. known are the names of all the CLI's
// servers: a tool name belongs to the one with the longest matching name, so "a" does not take the calls of "a__b".
// exact is true when the logs name the server itself (Codex events). ambiguous is true when a call could be this
// server's or that of another known server whose name reads the same in a tool name; neither is then credited.
func MCPLast(t CLITotals, cli CLI, server string, known []string) (last *string, exact bool, ambiguous bool) {
	if server == "" {
		return nil, false, false
	}
	latest := func(u NameUsage) {
		if u.Last != nil && (last == nil || *u.Last > *last) {
			day := *u.Last
			last = &day
		}
	}
	if u, ok := t.MCP[mcpServerKey+server]; ok {
		exact = true
		latest(u)
	}
	own := mcpName(cli, server)
	names := []string{own}
	shared := false
	for _, other := range known {
		name := mcpName(cli, other)
		names = append(names, name)
		shared = shared || (other != server && name == own)
	}
	// Longest first, so the first match owns the key.
	slices.SortFunc(names, func(a, b string) int { return len(b) - len(a) })
	for key, u := range t.MCP {
		rest, ok := strings.CutPrefix(key, mcpPrefix)
		if !ok {
			continue
		}
		i := slices.IndexFunc(names, func(n string) bool { return n != "" && (rest == n || strings.HasPrefix(rest, n+"__")) })
		if i < 0 || names[i] != own {
			continue
		}
		switch {
		case !shared:
			latest(u)
		case !exact:
			ambiguous = true
		}
	}
	return last, exact, ambiguous
}
