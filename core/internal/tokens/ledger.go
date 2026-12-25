// Package tokens keeps the history of the tokens the agents used, and answers what they cost.
//
// The logs are the source, but the agents delete them (Claude Code after 30 days), so what a scan reads is kept in the
// ledger, <data>/token-ledger.json. A log that is gone keeps its place in it. The ledger holds counts, times, model
// names, session ids and project folders, never log text (S-R3). See docs/internals/tokens.md.
package tokens

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/logs"
	"winch.spacevibe.dev/core/internal/pricing"
	"winch.spacevibe.dev/core/internal/usage"
)

const (
	// LedgerFileName is the ledger inside the data folder.
	LedgerFileName = "token-ledger.json"
	// ledgerVersion is the layout of the file.
	ledgerVersion = 1
	// FoldVersion is bumped when the fold changes what a log yields, so logs that are still there are read again.
	FoldVersion = 1
	// maxLedgerBytes bounds the read of the ledger; a larger file is refused like a corrupt one.
	maxLedgerBytes = 512 << 20
	// maxCount bounds one token count, far above any real one, so that no sum leaves what JSON can hold.
	maxCount = 1e12
	// maxTime is the end of the year 9999 in ms, the last day that is written with four digits.
	maxTime = 253402300799999
)

// LedgerUnreadableMessage is the answer to a scan or a query that meets a ledger it cannot read. It never quotes it.
const LedgerUnreadableMessage = "The token history (token-ledger.json) cannot be read, so nothing was changed. Fix or move the file, then try again."

// use is one reply of a model, or for Codex what one count added. At is in ms, 0 when its record names no time. ID is a
// hash: a reply that stands in two logs has the same one in both.
type use struct {
	ID    uint64
	At    float64
	Model string
	Usage pricing.Usage
}

// project is what the working directory of a log belongs to.
type project struct {
	Name string `json:"name"`
	// Path is the project's folder, "" when it is not known.
	Path string `json:"path,omitempty"`
}

// entry is the history of one log.
type entry struct {
	// V is FoldVersion when the log was read.
	V       int       `json:"v"`
	CLI     usage.CLI `json:"cli"`
	Session string    `json:"session"`
	Project *project  `json:"project,omitempty"`
	// Stamp names the files that were read, with their size and mtime: unchanged means nothing to read.
	Stamp string `json:"stamp"`
	// Models are the models Rows refer to by index.
	Models []string `json:"models"`
	// Rows are the uses: time, model index, input, output, cache write, long cache write, cache read.
	Rows [][7]float64 `json:"rows"`
	// IDs holds the hash of each row, eight bytes each (base64 in the file).
	IDs []byte `json:"ids"`

	// unhinted is set when the log itself names the folder its worktree came from: the folder it would have without.
	unhinted string
	// forking is activity.LogUse.Forking.
	forking bool
}

type ledgerFile struct {
	V int `json:"v"`
	// ScannedAt is the time in ms of the last scan that changed the ledger.
	ScannedAt float64          `json:"scannedAt"`
	Logs      map[string]entry `json:"logs"`
}

func ledgerPath(dataDir string) string { return filepath.Join(dataDir, LedgerFileName) }

func errLedgerUnreadable() error {
	return coreerr.NewStatus(LedgerUnreadableMessage, coreerr.StatusConflict)
}

// loadLedger reads the ledger. found is false when there is none yet; anything else that cannot be read whole is an
// error, because the ledger is the only copy of what deleted logs held.
func loadLedger(dataDir string) (doc ledgerFile, found bool, err error) {
	path := ledgerPath(dataDir)
	if _, err := os.Lstat(path); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return ledgerFile{V: ledgerVersion, Logs: map[string]entry{}}, false, nil
		}
		return ledgerFile{}, false, errLedgerUnreadable()
	}
	var data []byte
	err = logs.ForEachChunk(path, func(chunk []byte) error {
		if len(data)+len(chunk) > maxLedgerBytes {
			return errors.New("too large")
		}
		data = append(data, chunk...)
		return nil
	})
	if err != nil || json.Unmarshal(data, &doc) != nil || doc.V != ledgerVersion || doc.Logs == nil {
		return ledgerFile{}, false, errLedgerUnreadable()
	}
	for _, e := range doc.Logs {
		if !e.valid() {
			return ledgerFile{}, false, errLedgerUnreadable()
		}
	}
	return doc, true, nil
}

func writeLedger(dataDir string, doc ledgerFile) error {
	data, err := json.Marshal(doc)
	if err != nil {
		return coreerr.NewStatus("Could not write the token history.", coreerr.StatusInternalFailure)
	}
	if len(data) > maxLedgerBytes {
		return coreerr.NewStatus("The token history is too large to write.", coreerr.StatusTooLarge)
	}
	if err := fsx.MkdirAll(dataDir, 0o700); err != nil {
		return err
	}
	return fsx.AtomicWrite(ledgerPath(dataDir), data, 0o600, fsx.AtomicWriteOptions{})
}

func (e entry) valid() bool {
	if (e.CLI != usage.Claude && e.CLI != usage.Codex) || len(e.IDs) != 8*len(e.Rows) {
		return false
	}
	for _, row := range e.Rows {
		if row[0] < 0 || row[0] > maxTime || row[1] < 0 || row[1] >= float64(len(e.Models)) || row[1] != math.Trunc(row[1]) {
			return false
		}
		for _, n := range row[2:] {
			if n < 0 || n > maxCount {
				return false
			}
		}
	}
	return true
}

func (e entry) uses() []use {
	out := make([]use, len(e.Rows))
	for i, r := range e.Rows {
		out[i] = use{ID: binary.BigEndian.Uint64(e.IDs[8*i:]), At: r[0], Model: e.Models[int(r[1])],
			Usage: pricing.Usage{Input: r[2], Output: r[3], CacheWrite: r[4], CacheWriteLong: r[5], CacheRead: r[6]}}
	}
	return out
}

// setUses writes the rows in a fixed order, so the same history is the same bytes.
func (e *entry) setUses(all map[uint64]use) {
	list := make([]use, 0, len(all))
	index := map[string]int{}
	e.Models = []string{}
	for _, u := range all {
		list = append(list, u)
		if _, seen := index[u.Model]; !seen {
			index[u.Model] = 0
			e.Models = append(e.Models, u.Model)
		}
	}
	sort.Strings(e.Models)
	for i, model := range e.Models {
		index[model] = i
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].At != list[j].At {
			return list[i].At < list[j].At
		}
		return list[i].ID < list[j].ID
	})
	e.Rows, e.IDs = make([][7]float64, len(list)), make([]byte, 0, 8*len(list))
	for i, u := range list {
		e.Rows[i] = [7]float64{u.At, float64(index[u.Model]), u.Usage.Input, u.Usage.Output, u.Usage.CacheWrite, u.Usage.CacheWriteLong, u.Usage.CacheRead}
		e.IDs = binary.BigEndian.AppendUint64(e.IDs, u.ID)
	}
}

// merge is what is known of one reply after two reads of it: a count only grows while a reply streams, so the larger
// one is the later one, and the first time is its time.
func merge(a, b use) use {
	if a.At == 0 || (b.At > 0 && b.At < a.At) {
		a.At = b.At
	}
	a.Usage = pricing.Usage{
		Input: math.Max(a.Usage.Input, b.Usage.Input), Output: math.Max(a.Usage.Output, b.Usage.Output),
		CacheWrite: math.Max(a.Usage.CacheWrite, b.Usage.CacheWrite), CacheWriteLong: math.Max(a.Usage.CacheWriteLong, b.Usage.CacheWriteLong),
		CacheRead: math.Max(a.Usage.CacheRead, b.Usage.CacheRead),
	}
	return a
}

// combine is what the history of one log becomes after a new read of it: every reply either one holds, once. What a cut
// or rewritten log no longer holds still happened. Only a read by a newer fold replaces the entry.
func combine(old, read entry) entry {
	if p := old.Project; p != nil && (read.Project == nil || (p.Path != "" && p.Path != read.unhinted)) {
		read.Project = p // its worktree may be gone since
	}
	if old.V == read.V {
		return union(old, read)
	}
	if read.Stamp == partlyRead {
		return old // the file that could not be read may be the only one with its replies
	}
	return read
}

func union(old, read entry) entry {
	all := make(map[uint64]use, len(old.Rows)+len(read.Rows))
	for _, u := range append(old.uses(), read.uses()...) {
		if had, ok := all[u.ID]; ok {
			u = merge(had, u)
		}
		all[u.ID] = u
	}
	read.setUses(all)
	return read
}

var sessionUUID = regexp.MustCompile(`(^|-)[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// logKey names a log across its compression, a copy and a move to another folder: the path from its session id on.
// A log whose path holds no session id is only itself, so its key is its whole path without the log suffix. Two
// unrelated logs never share a key because their file names are alike.
func logKey(cli usage.CLI, path string) string {
	parts := strings.Split(filepath.ToSlash(filepath.Join(filepath.Dir(path), logs.BaseName(path))), "/")
	from := 0
	for i, part := range parts {
		if sessionUUID.MatchString(part) {
			from = i
		}
	}
	return string(cli) + ":" + strings.Join(parts[from:], "/")
}
