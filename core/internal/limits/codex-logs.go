package limits

import (
	"bytes"
	"context"
	"errors"
	"math"
	"os"
	"slices"

	"winch.spacevibe.dev/core/internal/logs"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/textjs"
)

// Codex writes its rate limits into every `token_count` event of a rollout (spec, Limits). The newest such event of the
// plan's own limit is the reading; its `primary` and `secondary` objects are the windows. A model with a limit of its
// own writes the same event under another `limit_id`, and that one says nothing about the plan.

const (
	// codexTailBytes: only the end of a log is read, because the event repeats after every turn.
	codexTailBytes = 4 << 20
	// codexFilesTried: logs tried, newest first, before giving up. A brand-new session may not have logged a turn yet,
	// and a session on a model with its own limit never logs the plan's.
	codexFilesTried = 10
	// codexLimitID is the `limit_id` of the plan's own limit. Older logs name none.
	codexLimitID = "codex"
)

func readCodex(ctx context.Context, r roots.Roots) (Entry, error) {
	switch state := folderState(r.Codex.Root, NotRecorded); state {
	case NotInstalled, Unreadable:
		return Entry{CLI: Codex, State: state}, nil
	}
	failed := false
	var (
		best   *Entry
		bestAt float64
		plan   *string
	)
	for _, log := range newestLogs(r.Codex.Logs) {
		if err := ctx.Err(); err != nil {
			return Entry{}, err
		}
		// A log holds no event later than its last write, so no log from here on can hold a newer reading.
		if best != nil && log.at < bestAt {
			break
		}
		found, outcome := lastEvent(log.path)
		switch outcome {
		case eventFailed:
			failed = true
		case eventLine:
			// The log written last is not always the one with the newest reading: an open session writes other lines.
			if entry, at := codexReading(found.line, log.at); best == nil || at > bestAt {
				best, bestAt = &entry, at
			}
		}
		if plan == nil {
			plan = found.plan
		}
	}
	switch {
	case best != nil:
		return *best, nil
	case failed:
		return Entry{CLI: Codex, State: Unreadable}, nil
	}
	return Entry{CLI: Codex, State: NotRecorded, Plan: plan}, nil
}

type stampedLog struct {
	path string
	at   float64 // the last write, in seconds since 1970
}

// newestLogs lists logs by modification time, newest first: a resumed session appends to its old file in an
// older date folder.
func newestLogs(folder string) []stampedLog {
	var files []stampedLog
	for _, path := range logs.Walk(folder) {
		info, err := os.Stat(path)
		if err != nil {
			continue
		}
		t := info.ModTime()
		files = append(files, stampedLog{path, float64(t.Unix()) + float64(t.Nanosecond())/1e9})
	}
	slices.SortStableFunc(files, func(a, b stampedLog) int {
		switch {
		case a.at > b.at:
			return -1
		case a.at < b.at:
			return 1
		}
		return 0
	})
	return files[:min(len(files), codexFilesTried)]
}

type eventOutcome int

const (
	eventNone eventOutcome = iota
	eventFailed
	eventLine
)

// event is what one log says: its last line with a reading and, when no line has one, the plan a line without windows names.
type event struct {
	line []byte
	plan *string
}

// lastEvent is the last line with a reading of the plan's limit (readingOf) in the tail of the log. The log is opened through the logs package, which refuses a FIFO and reads at most codexTailBytes.
//
// A Codex fork opens with a copy of its parent's rollout, token_count rows re-stamped at copy time included
// (logs.CodexForkCopy). When the last such line is part of that copy, the fork has no reading of its own yet and the
// log gives none: the parent's row would show its old figures as just observed.
func lastEvent(path string) (event, eventOutcome) {
	var (
		last []byte
		plan *string
	)
	_, err := logs.NewReader(path, codexTailBytes).Read(func(line []byte) {
		reading, named := readingOf(line)
		if reading {
			last = append(last[:0], line...)
		}
		if named != nil {
			plan = named
		}
	}, nil)
	switch {
	case err != nil:
		return event{}, eventFailed
	case last == nil:
		return event{plan: plan}, eventNone
	}
	copied, err := lastCopiedEvent(path)
	switch {
	case err != nil:
		return event{}, eventFailed
	case copied != nil && bytes.Equal(copied, last):
		return event{}, eventNone
	}
	return event{line: last}, eventLine
}

// errCopyOver stops the head read of lastCopiedEvent.
var errCopyOver = errors.New("fork copy over")

// lastCopiedEvent reads the log from its first line until a fork's copy of its parent is over (at once for a log that
// is not a fork) and returns the last rate-limit line inside the copy, or nil. Every copied line comes before the
// fork's own, so the log's last rate-limit line is copied exactly when it equals this one; the copy may be longer
// than the tail read, which is why the head is read apart. The copy is read whole, however large.
func lastCopiedEvent(path string) ([]byte, error) {
	var (
		fork   logs.CodexForkCopy
		copied []byte
		over   bool
		first  = true
	)
	sort := func(line []byte, isCopy bool) {
		switch {
		case isCopy:
			if reading, _ := readingOf(line); reading {
				copied = append(copied[:0], line...)
			}
		case first:
			first = false
		case bytes.HasPrefix(bytes.TrimLeft(line, " \t\r"), []byte("{")):
			// Blank and non-object lines pass through a copy without ending it.
			over = true
		}
	}
	_, err := logs.ForEachLine(path, logs.DefaultMaxLineBytes, func(line []byte) error {
		if fork.Feed(line, sort); over {
			return errCopyOver
		}
		return nil
	})
	if err != nil && !errors.Is(err, errCopyOver) {
		return nil, err
	}
	return copied, nil
}

// readingOf says whether the line is a `token_count` event that carries a reading of the plan's own limit: its
// `rate_limits` is an object, of no other `limit_id`, with at least one window. An event of the plan's limit without a
// window is no reading, but its plan is returned. A line in a shape this code does not know counts as a reading, so that
// codexReading reports it instead of an older line standing in for it.
func readingOf(line []byte) (reading bool, plan *string) {
	if !textjs.Contains(line, `"type":"token_count"`) || !textjs.Contains(line, `"rate_limits":{`) {
		return false, nil
	}
	document, err := ojson.Parse(line)
	if err != nil {
		return true, nil
	}
	payload, ok := document.Root().PresentMember("payload")
	if !ok {
		return true, nil
	}
	limits, ok := payload.PresentMember("rate_limits")
	if !ok {
		return true, nil
	}
	if id, ok := limits.StringMember("limit_id"); ok && id != codexLimitID {
		return false, nil
	}
	for _, id := range codexWindowIDs {
		if _, ok := limits.PresentMember(id); ok {
			return true, nil
		}
	}
	if p, ok := limits.StringMember("plan_type"); ok {
		plan = &p
	}
	return false, plan
}

var codexWindowIDs = [...]string{"primary", "secondary"}

// codexReading reads `{ timestamp, payload: { rate_limits: { primary, secondary, plan_type } } }` and says when it was
// taken: at the event's time, or at written, the log's last write, when the line has none. A window in a shape this code
// does not know makes the reading unreadable rather than showing the other window alone.
func codexReading(line []byte, written float64) (Entry, float64) {
	unreadable := Entry{CLI: Codex, State: Unreadable}
	document, err := ojson.Parse(line)
	if err != nil {
		return unreadable, written
	}
	text, ok := document.Root().StringMember("timestamp")
	if !ok {
		return unreadable, written
	}
	ms, ok := textjs.ParseTimestamp(text)
	if !ok {
		return unreadable, written
	}
	observed := dateSeconds(ms / 1000)
	payload, ok := document.Root().PresentMember("payload")
	if !ok {
		return unreadable, observed
	}
	limits, ok := payload.PresentMember("rate_limits")
	if !ok {
		return unreadable, observed
	}
	var windows []Window
	for _, id := range codexWindowIDs {
		raw, ok := limits.PresentMember(id)
		if !ok {
			continue
		}
		window, ok := codexWindow(id, raw, observed)
		if !ok {
			return unreadable, observed
		}
		windows = append(windows, window)
	}
	var plan *string
	if p, ok := limits.StringMember("plan_type"); ok {
		plan = &p
	}
	entry := measured(Codex, observed, windows)
	entry.Plan = plan
	return entry, observed
}

// codexWindow reads `{ used_percent, window_minutes, resets_at }`, or the older `resets_in_seconds` counted from
// the event time.
func codexWindow(id string, raw ojson.Value, observed float64) (Window, bool) {
	used, ok := raw.FiniteMember("used_percent")
	if !ok || used < 0 {
		return Window{}, false
	}
	var resetsAt float64
	if seconds, ok := raw.FiniteMember("resets_at"); ok {
		resetsAt = dateSeconds(seconds)
	} else if relative, ok := raw.FiniteMember("resets_in_seconds"); ok {
		resetsAt = addingSeconds(observed, relative)
	} else {
		return Window{}, false
	}
	var minutes *int
	if m, ok := raw.FiniteMember("window_minutes"); ok && m > 0 && m == math.Round(m) && m < math.MaxInt64 {
		// Swift traps on Int(m) past the Int range; a length no CLI writes is read as unknown here instead.
		n := int(m)
		minutes = &n
	}
	return Window{ID: id, Minutes: minutes, UsedPercent: used, ResetsAt: resetsAt, Active: true}, true
}
