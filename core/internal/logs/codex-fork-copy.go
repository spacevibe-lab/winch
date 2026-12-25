package logs

import (
	"bytes"

	"winch.spacevibe.dev/core/internal/textjs"
)

// CodexForkCopyGapMs ends the copied run of a forked Codex rollout. A fork copies the parent's whole rollout into the
// child's file in one append, token_count rows included, then appends the child's own thread_settings_applied in the
// same write (openai/codex, ForkPersistence::Copied in core/src/session/mod.rs). The writer stamps each line as it
// writes it, so the copy is a burst of lines a few ms apart.
const CodexForkCopyGapMs = 100

// codexForkHeldLines and codexForkHeldBytes cap the lines held after a thread_settings_applied inside the burst. The
// opening of one turn is a handful of lines, however large a pasted prompt makes them; more lines than this are the
// parent's tail, so they are let go as copied. The byte cap only bounds memory.
const (
	codexForkHeldLines = 32
	codexForkHeldBytes = 256 << 20
)

var (
	sessionMetaType    = []byte(`"type":"session_meta"`)
	threadSettingsType = []byte(`"type":"thread_settings_applied"`)
	forkedFromKey      = []byte(`"forked_from_id":"`)
	idKey              = []byte(`"id":"`)
	timestampKey       = []byte(`"timestamp":"`)
)

// CodexForkCopy sorts the lines of a Codex rollout, from its first line, into the parent's copy and the rollout's own
// lines. The zero value is ready.
//
// A copy opens only when the first line given is a session_meta with a non-empty forked_from_id and the next object
// line is the parent's own session_meta (its id is that forked_from_id), which heads every copied rollout. A fork that
// copied nothing has no copy; a read that starts inside the file says so first with StartInside.
//
// The copy lasts while lines come less than CodexForkCopyGapMs apart. Lines after a thread_settings_applied inside that
// burst are held: the copy ends with the child's own thread_settings_applied, so a turn the child started at once
// (a prompt sent with the fork) sits behind it. Another thread_settings_applied in the burst lets the held lines go as
// copied; the end of the burst (a gap, a time stepping back, a line without a readable time) lets them go as the
// rollout's own, and so does FlushIfQuiet once the burst is over by the clock. Blank lines and lines that are not a JSON
// object pass through without touching the run, as some readers skip them.
type CodexForkCopy struct {
	started   bool
	parentID  string
	checkNext bool
	active    bool
	prevAt    float64
	prevSet   bool
	holding   bool
	held      [][]byte
	heldBytes int
}

// Feed takes the next line and calls emit, in order, for every line now sorted: copied true for the parent's copy.
// A held line is emitted later, so emit must not keep line past the call unless it copies it.
func (c *CodexForkCopy) Feed(line []byte, emit func(line []byte, copied bool)) {
	if !c.started {
		c.started = true
		if bytes.Contains(line, sessionMetaType) {
			if parent, ok := stringAfter(line, forkedFromKey); ok && textjs.Trim(parent) != "" {
				c.parentID, c.checkNext = parent, true
			}
		}
		emit(line, false)
		return
	}
	if !c.checkNext && !c.active {
		emit(line, false)
		return
	}
	trimmed := bytes.TrimLeft(line, " \t\r")
	if len(trimmed) == 0 || trimmed[0] != '{' {
		emit(line, false)
		return
	}
	if c.checkNext {
		c.checkNext = false
		id, _ := stringAfter(line, idKey)
		c.active = bytes.Contains(line, sessionMetaType) && id == c.parentID
		if !c.active {
			emit(line, false)
			return
		}
	}
	at, ok := lineTimestamp(line)
	if !ok || (c.prevSet && (at < c.prevAt || at-c.prevAt >= CodexForkCopyGapMs)) {
		c.active = false
		c.release(emit, false)
		emit(line, false)
		return
	}
	c.prevAt, c.prevSet = at, true
	switch {
	case bytes.Contains(line, threadSettingsType):
		c.release(emit, true)
		emit(line, true)
		c.holding = true
	case c.holding:
		c.held = append(c.held, append([]byte(nil), line...))
		if c.heldBytes += len(line); len(c.held) > codexForkHeldLines || c.heldBytes > codexForkHeldBytes {
			c.release(emit, true)
		}
	default:
		emit(line, true)
	}
}

// Flush lets the held lines go as the rollout's own: for a reader that has reached the end of the log and will not see
// the end of the burst. A reader that goes on later (Activity's incremental read) keeps holding instead.
func (c *CodexForkCopy) Flush(emit func(line []byte, copied bool)) {
	c.release(emit, false)
}

// Holding reports whether lines are still held, so a reader cannot say yet whose they are.
func (c *CodexForkCopy) Holding() bool { return len(c.held) > 0 }

// FlushIfQuiet ends the copy and lets the held lines go as the rollout's own when nowMs is CodexForkCopyGapMs or more
// past the last line of the burst: any next line would end the burst anyway, and a log that stops growing (a
// compressed one, a finished one) never sends it. For a reader that reads again later.
func (c *CodexForkCopy) FlushIfQuiet(nowMs float64, emit func(line []byte, copied bool)) {
	if c.active && c.prevSet && nowMs-c.prevAt >= CodexForkCopyGapMs {
		c.active = false
		c.release(emit, false)
	}
}

func (c *CodexForkCopy) release(emit func(line []byte, copied bool), copied bool) {
	for _, l := range c.held {
		emit(l, copied)
	}
	c.held, c.heldBytes, c.holding = nil, 0, false
}

// lineTimestamp reads the first "timestamp" of a line without parsing the rest of it.
func lineTimestamp(line []byte) (float64, bool) {
	text, ok := stringAfter(line, timestampKey)
	if !ok {
		return 0, false
	}
	return textjs.ParseTimestamp(text)
}

// stringAfter is the text from the end of key to the next quote. Fine for ids and timestamps, which hold no escapes.
func stringAfter(line, key []byte) (string, bool) {
	start := bytes.Index(line, key)
	if start < 0 {
		return "", false
	}
	rest := line[start+len(key):]
	end := bytes.IndexByte(rest, '"')
	if end < 0 {
		return "", false
	}
	return string(rest[:end]), true
}
