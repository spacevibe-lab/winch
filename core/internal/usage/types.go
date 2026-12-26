// Package usage counts real usage of skills, subagents, hooks and MCP servers from the session logs (Claude
// projects/**.jsonl, Codex sessions/**.jsonl and .jsonl.zst). Logs are only read; the one file written is
// the scan cache under the data folder. Per-file results are cached by size and mtime and stamped with
// ScanVersion; the cache format is shared with the Swift engine while both exist.
//
// Ported from the retired Swift core's UsageScanner.swift, UsageScanTypes.swift, UsageScanLines.swift,
// UsageScanAggregate.swift and UsageScanCache.swift. The package sits below internal/inventory (which
// attaches the result to its rows), so it names the two CLIs itself.
package usage

// CLI is one of the two CLIs whose logs are read. The wire value is "claude" or "codex".
type CLI string

// The CLIs.
const (
	Claude CLI = "claude"
	Codex  CLI = "codex"
)

// CLIs lists both CLIs in wire order.
var CLIs = [...]CLI{Claude, Codex}

// Other is the other CLI.
func (c CLI) Other() CLI {
	if c == Claude {
		return Codex
	}
	return Claude
}

// NameUsage is what the logs say about one skill or agent name: in how many sessions it was used, and on
// which days (YYYY-MM-DD, sorted).
type NameUsage struct {
	Sessions int      `json:"sessions"`
	Days     []string `json:"days"`
	Last     *string  `json:"last"`
}

// HookTotals are the totals of one hook, keyed by hashes.HookHash. Ms is the sum of the durations that
// were recorded; Timed counts the runs that had one.
type HookTotals struct {
	Runs   int     `json:"runs"`
	Ms     float64 `json:"ms"`
	Timed  int     `json:"timed"`
	Errors int     `json:"errors"`
	Last   *string `json:"last"`
}

// HookDay is what the logs say about one hook on one day: its runs and how many of them failed.
type HookDay struct {
	Runs   int `json:"runs"`
	Errors int `json:"errors"`
}

// HookDays are the days of one hook, keyed by the day (YYYY-MM-DD, the date text of the log line, as NameUsage.Days).
type HookDays map[string]HookDay

// CLITotals are the totals of one CLI. Skill and Agent are keyed by the bare name; Hook and HookDays by the hook hash;
// MCP by tool name, Codex namespace or "server:<name>" (read it through MCPLast).
// The maps are never nil.
type CLITotals struct {
	Skill map[string]NameUsage  `json:"skill"`
	Agent map[string]NameUsage  `json:"agent"`
	Hook  map[string]HookTotals `json:"hook"`
	// HookDays splits each hook's runs and errors by day, for "errors in the last 7 days" (RD26). It is not on the
	// usage.scan wire, which keeps the frozen usage.json shape: loadout.rows reads it from the stored result.
	HookDays map[string]HookDays `json:"-"`
	// MCP is not on the usage.scan wire either.
	MCP map[string]NameUsage `json:"-"`
}

func emptyTotals() CLITotals {
	return CLITotals{Skill: map[string]NameUsage{}, Agent: map[string]NameUsage{}, Hook: map[string]HookTotals{}, HookDays: map[string]HookDays{}, MCP: map[string]NameUsage{}}
}

// Totals holds the totals of both CLIs.
type Totals struct {
	Claude CLITotals `json:"claude"`
	Codex  CLITotals `json:"codex"`
}

// For returns the totals of one CLI.
func (t Totals) For(cli CLI) CLITotals {
	if cli == Claude {
		return t.Claude
	}
	return t.Codex
}

// LogWindow is the span of logs scanned for one CLI. Oldest is the first timestamp's day; Newest is the
// newest log's mtime in ms since 1970.
type LogWindow struct {
	Files  int     `json:"files"`
	Oldest *string `json:"oldest"`
	Newest *int64  `json:"newest"`
}

// Windows holds the log window of both CLIs.
type Windows struct {
	Claude LogWindow `json:"claude"`
	Codex  LogWindow `json:"codex"`
}

// For returns the window of one CLI.
func (w Windows) For(cli CLI) LogWindow {
	if cli == Claude {
		return w.Claude
	}
	return w.Codex
}

// Sessions counts the distinct sessions per CLI.
type Sessions struct {
	Claude int `json:"claude"`
	Codex  int `json:"codex"`
}

// Result is the result of one scan: the shape scan() returns in Node usage.
type Result struct {
	Totals   Totals   `json:"totals"`
	Sessions Sessions `json:"sessions"`
	Windows  Windows  `json:"windows"`
	// Files counts the log files found, including any that could not be read.
	Files int `json:"files"`
	// Problems are fixed sentences about what the scan could not count, such as an unreadable usage archive (the logs
	// Clean moved are then not counted). Omitted when empty, so the frozen usage.json shape is unchanged.
	Problems []string `json:"problems,omitempty"`
	// Unreadable lists the CLIs with a log, a log folder or an archive that could not be read, so their counts can be too
	// low and a zero is not "never ran". Problems names what it was. Omitted when empty.
	Unreadable []CLI `json:"unreadable,omitempty"`
}

// Input is the usage state inventory.AttachUsage reads. State is "ready" once Totals and Windows exist.
// While scanning they are nil and every zero-run cell shows pending.
type Input struct {
	State   string   `json:"state"`
	Totals  *Totals  `json:"totals"`
	Windows *Windows `json:"windows"`
	// Unreadable is Result.Unreadable: a zero of these CLIs is not known.
	Unreadable []CLI `json:"unreadable,omitempty"`
}

// Scanning is the state before the first scan of the process has finished.
var Scanning = Input{State: "scanning"}

// Ready is the state after a scan.
func Ready(r Result) Input {
	totals, windows := r.Totals, r.Windows
	return Input{State: "ready", Totals: &totals, Windows: &windows, Unreadable: r.Unreadable}
}

// Progress is the progress of a running scan. It is passed to the callback of Scan; the usage/progress
// notification adds the request id.
type Progress struct {
	Done  int `json:"done"`
	Total int `json:"total"`
}
