package usage

import (
	"context"
	"encoding/json"
	"maps"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const mcpDay = "2026-10-05"

func claudeUse(name, input string) string {
	return `{"type":"assistant","timestamp":"` + mcpDay + `T10:00:00Z","message":{"role":"assistant","content":[{"type":"text","text":"ok"},{"type":"tool_use","id":"t1","name":"` + name + `","input":` + input + `}]}}`
}

func codexRecord(kind, payload string) string {
	return `{"timestamp":"` + mcpDay + `T10:00:00Z","type":"` + kind + `","payload":` + payload + `}`
}

func TestMCPLineShapes(t *testing.T) {
	claude := func(line string, rec *fileRecord) { claudeLine([]byte(line), rec, "2000-01-01") }
	codex := func(line string, rec *fileRecord) { codexLine([]byte(line), rec, "2000-01-01") }
	cases := []struct {
		name string
		read func(string, *fileRecord)
		line string
		want []string
	}{
		{"claude tool use", claude, claudeUse("mcp__linear__create_issue", `{}`), []string{"mcp__linear__create_issue"}},
		{"claude plugin", claude, claudeUse("mcp__plugin_figma_figma__get_file", `{}`), []string{"mcp__plugin_figma_figma__get_file"}},
		{"claude dashes, dots and double underscores", claude, claudeUse("mcp__my-srv.v2__a__b", `{}`), []string{"mcp__my-srv.v2__a__b"}},
		{"claude two calls in one message", claude, `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__a__x","input":{}},{"type":"tool_use","name":"mcp__b__y","input":{}}]}}`, []string{"mcp__a__x", "mcp__b__y"}},
		{"claude other tool with mcp text in input", claude, claudeUse("Bash", `{"command":"echo mcp__x__y","name":"mcp__x__y"}`), nil},
		{"claude tool use quoted in input", claude, claudeUse("Write", `{"content":[{"type":"tool_use","name":"mcp__x__y"}]}`), nil},
		{"claude user text", claude, `{"type":"user","message":{"content":"\"type\":\"tool_use\",\"name\":\"mcp__x__y\""}}`, nil},
		{"claude user block shaped like a call", claude, `{"type":"user","message":{"content":[{"type":"tool_use","name":"mcp__x__y","input":{}}]}}`, nil},
		{"claude tool result", claude, `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t","content":"mcp__x__y \"tool_use\""}]}}`, nil},
		{"claude assistant text", claude, `{"type":"assistant","message":{"content":[{"type":"text","text":"call mcp__x__y as \"tool_use\""}]}}`, nil},
		{"claude bare prefix", claude, claudeUse("mcp__", `{}`), nil},
		{"claude string content", claude, `{"type":"assistant","message":{"content":"mcp__x__y \"tool_use\""}}`, nil},
		{"claude broken line", claude, `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__x__y"`, nil},
		{"claude not an object", claude, `["tool_use","mcp__x__y"]`, nil},

		{"codex namespace", codex, codexRecord("response_item", `{"type":"function_call","name":"create_issue","namespace":"mcp__linear","arguments":"{}"}`), []string{"mcp__linear"}},
		{"codex namespace with trailing underscores", codex, codexRecord("response_item", `{"type":"function_call","name":"create_issue","namespace":"mcp__linear__","arguments":"{}"}`), []string{"mcp__linear"}},
		{"codex one trailing pair only", codex, codexRecord("response_item", `{"type":"function_call","name":"x","namespace":"mcp__a____"}`), []string{"mcp__a__"}},
		{"codex old name", codex, codexRecord("response_item", `{"type":"function_call","name":"mcp__linear__create_issue","arguments":"{}"}`), []string{"mcp__linear__create_issue"}},
		{"codex null namespace", codex, codexRecord("response_item", `{"type":"function_call","name":"mcp__linear__x","namespace":null}`), []string{"mcp__linear__x"}},
		{"codex other namespace", codex, codexRecord("response_item", `{"type":"function_call","name":"mcp__linear__x","namespace":"agents"}`), nil},
		{"codex empty server", codex, codexRecord("response_item", `{"type":"function_call","name":"x","namespace":"mcp__"}`), nil},
		{"codex end event", codex, codexRecord("event_msg", `{"type":"mcp_tool_call_end","call_id":"c","invocation":{"server":"my.linear-x","tool":"t","arguments":{}},"result":{}}`), []string{"server:my.linear-x"}},
		{"codex item McpToolCall", codex, codexRecord("event_msg", `{"type":"item_completed","item":{"type":"McpToolCall","id":"i","server":"linear","tool":"t"}}`), []string{"server:linear"}},
		{"codex item mcp_tool_call", codex, codexRecord("event_msg", `{"type":"item_completed","item":{"type":"mcp_tool_call","server":"linear","tool":"t"}}`), []string{"server:linear"}},
		{"codex other item", codex, codexRecord("event_msg", `{"type":"item_completed","item":{"type":"AgentMessage","text":"McpToolCall","server":"x"}}`), nil},
		{"codex end without server", codex, codexRecord("event_msg", `{"type":"mcp_tool_call_end","invocation":{"tool":"t"}}`), nil},
		{"codex end with empty server", codex, codexRecord("event_msg", `{"type":"mcp_tool_call_end","invocation":{"server":""}}`), nil},
		{"codex message text", codex, codexRecord("response_item", `{"type":"message","content":[{"type":"input_text","text":"\"function_call\" mcp__x__y mcp_tool_call_end"}]}`), nil},
		{"codex tool output", codex, codexRecord("response_item", `{"type":"function_call_output","output":"{\"type\":\"function_call\",\"name\":\"mcp__x__y\"}"}`), nil},
		{"codex arguments quoting a call", codex, codexRecord("response_item", `{"type":"function_call","name":"shell","arguments":"{\"name\":\"mcp__x__y\"}"}`), nil},
		{"codex user event", codex, codexRecord("event_msg", `{"type":"user_message","message":"McpToolCall mcp__x__y"}`), nil},
		{"codex shape under the wrong record", codex, codexRecord("event_msg", `{"type":"function_call","name":"mcp__x__y"}`), nil},
		{"codex broken line", codex, `{"type":"event_msg","payload":{"type":"mcp_tool_call_end","invocation":{"server":"x"`, nil},
	}
	for _, c := range cases {
		rec := newFileRecord()
		c.read(c.line, &rec)
		got := slices.Sorted(maps.Keys(rec.MCP))
		if !slices.Equal(got, c.want) {
			t.Errorf("%s: keys %q, want %q", c.name, got, c.want)
		}
	}
}

func TestMCPDay(t *testing.T) {
	rec := newFileRecord()
	// The day is the record's own, never one a tool argument happens to carry.
	claudeLine([]byte(`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__a__x","input":{"timestamp":"1999-01-01T00:00:00Z"}}]},"timestamp":"2026-10-05T10:00:00Z"}`), &rec, "2000-01-01")
	claudeLine([]byte(`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"mcp__b__x","input":{"timestamp":"1999-01-01T00:00:00Z"}}]}}`), &rec, "2000-01-01")
	want := map[string][]string{"mcp__a__x": {"2026-10-05"}, "mcp__b__x": {"2000-01-01"}}
	if !reflect.DeepEqual(rec.MCP, want) {
		t.Errorf("MCP = %v, want %v", rec.MCP, want)
	}
}

// writeMCPLogs builds one Claude session with a subagent log, one Codex session with all three shapes and a
// fork that only copied it.
func writeMCPLogs(h tempHome) []LogRef {
	call := func(ts string) string {
		return `{"timestamp":"` + ts + `","type":"response_item","payload":{"type":"function_call","name":"x","namespace":"mcp__linear","arguments":"SECRET"}}`
	}
	a := h.write(".claude/projects/p/s1.jsonl", lines(claudeUse("mcp__linear__create_issue", `{"token":"SECRET"}`), claudeUse("mcp__linear__create_issue", `{}`)))
	b := h.write(".claude/projects/p/s1/subagents/agent-1.jsonl", claudeUse("mcp__linear__create_issue", `{}`))
	c := h.write(".codex/sessions/2026/10/rollout-parent.jsonl", lines(
		`{"timestamp":"2026-10-05T09:00:00.000Z","type":"session_meta","payload":{"id":"parent"}}`,
		call("2026-10-05T09:00:05.000Z"),
		codexRecord("event_msg", `{"type":"mcp_tool_call_end","invocation":{"server":"linear","tool":"x","arguments":{"k":"SECRET"}},"result":{"Ok":"SECRET"}}`),
	))
	d := h.write(".codex/sessions/2026/10/rollout-child.jsonl", lines(
		`{"timestamp":"2026-10-06T10:00:00.000Z","type":"session_meta","payload":{"id":"child","forked_from_id":"parent"}}`,
		`{"timestamp":"2026-10-06T10:00:00.002Z","type":"session_meta","payload":{"id":"parent"}}`,
		call("2026-10-06T10:00:00.003Z"),
		`{"timestamp":"2026-10-06T10:00:00.004Z","type":"event_msg","payload":{"type":"thread_settings_applied"}}`,
	))
	return []LogRef{{a, Claude}, {b, Claude}, {c, Codex}, {d, Codex}}
}

func checkMCPTotals(t *testing.T, r Result) {
	t.Helper()
	one := NameUsage{Sessions: 1, Days: []string{mcpDay}, Last: ptr(mcpDay)}
	wantClaude := map[string]NameUsage{"mcp__linear__create_issue": one}
	wantCodex := map[string]NameUsage{"mcp__linear": one, "server:linear": one}
	if !reflect.DeepEqual(r.Totals.Claude.MCP, wantClaude) {
		t.Errorf("claude MCP = %+v", r.Totals.Claude.MCP)
	}
	if !reflect.DeepEqual(r.Totals.Codex.MCP, wantCodex) {
		t.Errorf("codex MCP = %+v", r.Totals.Codex.MCP)
	}
}

func TestMCPScanCacheAndArchive(t *testing.T) {
	h := newTempHome(t)
	refs := writeMCPLogs(h)
	r := h.roots()
	cold := mustScan(t, NewScanner(r))
	checkMCPTotals(t, cold)
	wire, err := json.Marshal(cold)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(strings.ToLower(string(wire)), "mcp") {
		t.Errorf("MCP is on the wire: %s", wire)
	}
	checkMCPTotals(t, mustScan(t, NewScanner(r))) // from the cache
	cache, err := os.ReadFile(CachePath(r.Data))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(cache), "SECRET") {
		t.Errorf("the cache holds log text: %s", cache)
	}

	records, err := NewScanner(r).ArchiveRecords(t.Context(), refs, noTokens, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := AddToArchive(r.Data, records); err != nil {
		t.Fatal(err)
	}
	for _, ref := range refs {
		if err := os.Remove(ref.Path); err != nil {
			t.Fatal(err)
		}
	}
	checkMCPTotals(t, mustScan(t, NewScanner(r)))
}

// A record archived before MCP use was counted still loads, without any.
func TestMCPOldArchiveLoads(t *testing.T) {
	h := newTempHome(t)
	h.write(".spacevibe/usage-archive.json", `{"v":1,"logs":{"/gone/s.jsonl":{"v":`+strconv.Itoa(4)+`,"stamp":"1:2","cli":"claude","session":"s","rec":{"skill":{"foo":["2026-10-01"]},"agent":{},"hook":{},"hookDays":{}},"tokens":[]}}}`)
	r := scan(t, h)
	if len(r.Problems) != 0 || r.Totals.Claude.Skill["foo"].Sessions != 1 || r.Totals.Claude.MCP == nil || len(r.Totals.Claude.MCP) != 0 {
		t.Errorf("result = %+v", r)
	}
}

func TestMCPLast(t *testing.T) {
	used := func(last string) NameUsage { return NameUsage{Sessions: 1, Days: []string{last}, Last: ptr(last)} }
	totals := func(pairs ...string) CLITotals {
		out := emptyTotals()
		for i := 0; i < len(pairs); i += 2 {
			out.MCP[pairs[i]] = used(pairs[i+1])
		}
		return out
	}
	cases := []struct {
		name             string
		totals           CLITotals
		cli              CLI
		server           string
		known            []string
		last             string
		exact, ambiguous bool
	}{
		{"never ran", totals("mcp__other__x", "2026-10-01"), Claude, "linear", []string{"linear"}, "", false, false},
		{"nil map", CLITotals{}, Claude, "linear", nil, "", false, false},
		{"latest of the server's tools", totals("mcp__linear__a", "2026-10-01", "mcp__linear__b", "2026-10-03", "mcp__linearx__c", "2026-10-09"), Claude, "linear", []string{"linear"}, "2026-10-03", false, false},
		{"claude keeps dashes", totals("mcp__my-srv_v2__a", "2026-10-01"), Claude, "my-srv.v2", []string{"my-srv.v2"}, "2026-10-01", false, false},
		{"codex replaces dashes", totals("mcp__my_srv_v2", "2026-10-01"), Codex, "my-srv.v2", []string{"my-srv.v2"}, "2026-10-01", false, false},
		{"claude astral character is two units", totals("mcp__a____b__x", "2026-10-01"), Claude, "a😀__b", nil, "2026-10-01", false, false},
		{"plugin", totals("mcp__plugin_figma_figma__get_file", "2026-10-01"), Claude, "plugin:figma:figma", nil, "2026-10-01", false, false},
		{"longer server owns the key", totals("mcp__a__b__tool", "2026-10-02"), Claude, "a", []string{"a", "a__b"}, "", false, false},
		{"longer server gets the key", totals("mcp__a__b__tool", "2026-10-02"), Claude, "a__b", []string{"a", "a__b"}, "2026-10-02", false, false},
		{"tool of the short server without the long one", totals("mcp__a__b__tool", "2026-10-02"), Claude, "a", []string{"a"}, "2026-10-02", false, false},
		{"same name listed twice", totals("mcp__a__x", "2026-10-02"), Claude, "a", []string{"a", "a"}, "2026-10-02", false, false},
		{"twins", totals("mcp__a_b__x", "2026-10-02"), Codex, "a-b", []string{"a-b", "a.b"}, "", false, true},
		{"twins that never ran", totals("mcp__c__x", "2026-10-02"), Codex, "a-b", []string{"a-b", "a.b"}, "", false, false},
		{"twin with an exact name", totals("mcp__a_b", "2026-10-05", "server:a-b", "2026-10-02"), Codex, "a-b", []string{"a-b", "a.b"}, "2026-10-02", true, false},
		{"other twin of an exact name", totals("mcp__a_b", "2026-10-05", "server:a-b", "2026-10-02"), Codex, "a.b", []string{"a-b", "a.b"}, "", false, true},
		{"exact and namespace", totals("mcp__linear", "2026-10-05", "server:linear", "2026-10-02"), Codex, "linear", []string{"linear"}, "2026-10-05", true, false},
		{"exact only", totals("server:my.srv", "2026-10-02"), Codex, "my.srv", nil, "2026-10-02", true, false},
		{"empty server", totals("mcp____x", "2026-10-02"), Claude, "", nil, "", false, false},
	}
	for _, c := range cases {
		last, exact, ambiguous := MCPLast(c.totals, c.cli, c.server, c.known)
		got := ""
		if last != nil {
			got = *last
		}
		if got != c.last || exact != c.exact || ambiguous != c.ambiguous {
			t.Errorf("%s: got (%q, %v, %v), want (%q, %v, %v)", c.name, got, exact, ambiguous, c.last, c.exact, c.ambiguous)
		}
	}
}

func noTokens(context.Context, string, CLI) ([]ModelTokens, bool, error) { return nil, true, nil }
