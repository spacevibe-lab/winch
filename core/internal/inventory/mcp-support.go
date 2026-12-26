package inventory

import (
	"context"
	"path/filepath"
	"strings"
	"time"

	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/textjs"
	"winch.spacevibe.dev/core/internal/toml"
	"winch.spacevibe.dev/core/internal/usage"
)

// What internal/mcp shares with this package, so both read a file, a plugin and a project the same way.

// ReadConfig reads a JSON configuration file. there is false when the file is missing; reason finishes the sentence
// "<file> …" when it is there and cannot be used, and value is then empty. It never quotes the file.
func ReadConfig(path string) (value ojson.Value, there bool, reason string) {
	value, status := readJSON(path)
	return value, status != jsonMissing, unusableReason(status)
}

// Plugin is an enabled Claude Code plugin and its install folder.
type Plugin struct{ Name, Path string }

// EnabledPlugins are the enabled plugins whose folder exists. known is false when the set cannot be told; problems says why.
func EnabledPlugins(r roots.Roots) (out []Plugin, problems []string, known bool) {
	settings, status := readJSON(r.Claude.HookFile)
	found, known := plugins(r, settings, status, &problems)
	for _, p := range found {
		out = append(out, Plugin{p.name, absolute(p.path)})
	}
	return out, problems, known
}

// CodexTable is the value of one top-level table of Codex's config.toml, whichever way it is written. complete is false
// when some of it could not be read; reason is as for ReadConfig.
func CodexTable(r roots.Roots, name string) (table ojson.Value, complete bool, reason string) {
	file := CodexConfig(r)
	data, ok := readData(file, maxJSONBytes+1)
	if !ok {
		if fsx.PathPresence(file) == fsx.Missing {
			return ojson.Object(), true, ""
		}
		return ojson.Object(), false, "cannot be read"
	}
	if len(data) > maxJSONBytes {
		return ojson.Object(), false, "is too large to read"
	}
	text := strings.TrimPrefix(textjs.Repair(string(data)), "\ufeff")
	doc := toml.Read(text)
	config, complete := tableOfTOML(doc, name)
	complete = complete && (doc.SkippedLines == 0 || !strings.Contains(text, name))
	table, ok = config.Member(name)
	if !ok {
		return ojson.Object(), complete, ""
	}
	return table, complete, ""
}

// CodexConfig is Codex's config.toml.
func CodexConfig(r roots.Roots) string { return filepath.Join(r.Codex.Root, "config.toml") }

// PendingReason is why an item with no use yet is not "Never ran" (pendingReason); "" when it is.
func PendingReason(addedMs *float64, window *usage.LogWindow, now time.Time) string {
	return pendingReason(addedMs, window, float64(now.UnixNano())/1e6)
}

// ZeroUnknown says that no use found is not "Never ran", because some of the CLI's logs could not be read (unreadable). An
// item too new for the logs keeps its pending reason.
func ZeroUnknown(pending string, unreadable bool) bool {
	return unreadable && (pending == "" || pending == NoLogsScanned)
}

// Usage is the last finished scan of this process, if any.
func (s *Service) Usage() (usage.Result, bool) {
	if s.usage == nil {
		return usage.Result{}, false
	}
	return s.usage.Last()
}

const mcpSeenFile = "mcp-first-seen.json"

// MCPFirstSeen is firstSeenMs for MCP servers, in a file of its own: the store of the items drops the ids it does not
// know. Their files change all the time (~/.claude.json), so a first run knows no date and gives 0, "long ago".
func (s *Service) MCPFirstSeen(ctx context.Context, ids []string) map[string]float64 {
	if ctx.Err() != nil {
		return nil
	}
	files := make(map[string]string, len(ids))
	for _, id := range ids {
		files[id] = ""
	}
	return s.seenTimes(filepath.Join(s.roots.Data, mcpSeenFile), files, s.Now())
}
