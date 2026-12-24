// Package tokens keeps the history of the tokens the agents used, and answers what they cost.
//
// The logs are the source, but the agents delete them (Claude Code after 30 days), so what a scan reads is kept in the
// ledger, <data>/token-ledger.json. A log that is gone keeps its place in it. The ledger holds counts, times, model
// names, session ids and project folders, never log text (S-R3). See docs/internals/tokens.md.
package tokens

import (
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
	// quarterMs is the length of a bucket. Every time zone in use is a whole number of quarters from UTC, so a bucket
	// never spans two local days, whatever zone the reader is in later.
	quarterMs = 15 * 60 * 1000
)

// LedgerUnreadableMessage is the answer to a scan or a query that meets a ledger it cannot read. It never quotes it.
const LedgerUnreadableMessage = "The token history (token-ledger.json) cannot be read, so nothing was changed. Fix or move the file, then try again."

// bucket is one model's tokens in one quarter of an hour. Quarter counts from 1970; 0 holds the records with no time.
type bucket struct {
	Quarter int64
	Model   string
	Usage   pricing.Usage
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
	// Bytes is the length of the log's text, to tell a log that grew from one that was cut.
	Bytes int64 `json:"bytes"`
	// Last is the time of the last use in ms.
	Last float64 `json:"last"`
	// Models are the models Rows refer to by index.
	Models []string `json:"models"`
	// Rows are the buckets: quarter, model index, input, output, cache write, long cache write, cache read.
	Rows [][7]float64 `json:"rows"`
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
		for _, row := range e.Rows {
			if model := int(row[1]); model < 0 || model >= len(e.Models) {
				return ledgerFile{}, false, errLedgerUnreadable()
			}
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

func (e entry) buckets() []bucket {
	out := make([]bucket, len(e.Rows))
	for i, r := range e.Rows {
		out[i] = bucket{Quarter: int64(r[0]), Model: e.Models[int(r[1])],
			Usage: pricing.Usage{Input: r[2], Output: r[3], CacheWrite: r[4], CacheWriteLong: r[5], CacheRead: r[6]}}
	}
	return out
}

type slot struct {
	quarter int64
	model   string
}

// setBuckets writes the rows in a fixed order, so the same history is the same bytes.
func (e *entry) setBuckets(all map[slot]pricing.Usage) {
	seen := map[string]bool{}
	e.Models = []string{}
	for s := range all {
		if !seen[s.model] {
			seen[s.model] = true
			e.Models = append(e.Models, s.model)
		}
	}
	sort.Strings(e.Models)
	e.Rows = make([][7]float64, 0, len(all))
	for s, u := range all {
		model := sort.SearchStrings(e.Models, s.model)
		e.Rows = append(e.Rows, [7]float64{float64(s.quarter), float64(model), u.Input, u.Output, u.CacheWrite, u.CacheWriteLong, u.CacheRead})
	}
	sort.Slice(e.Rows, func(i, j int) bool {
		if e.Rows[i][0] != e.Rows[j][0] {
			return e.Rows[i][0] < e.Rows[j][0]
		}
		return e.Rows[i][1] < e.Rows[j][1]
	})
}

// combine is what the history of one log becomes after a new read of it. A log only grows, so a longer read holds all
// the shorter one did and replaces it. A shorter one was cut or rewritten: what it no longer holds still happened, so
// each bucket keeps the larger count.
func combine(old, read entry) entry {
	if read.Project == nil || (read.Project.Path == "" && old.Project != nil && old.Project.Path != "") {
		read.Project = old.Project // the folder was still there when it was first read
	}
	if old.V != read.V || read.Bytes >= old.Bytes {
		return read
	}
	return union(old, read)
}

func union(old, read entry) entry {
	all := map[slot]pricing.Usage{}
	for _, b := range append(old.buckets(), read.buckets()...) {
		key := slot{b.Quarter, b.Model}
		u := all[key]
		all[key] = pricing.Usage{
			Input: math.Max(u.Input, b.Usage.Input), Output: math.Max(u.Output, b.Usage.Output),
			CacheWrite: math.Max(u.CacheWrite, b.Usage.CacheWrite), CacheWriteLong: math.Max(u.CacheWriteLong, b.Usage.CacheWriteLong),
			CacheRead: math.Max(u.CacheRead, b.Usage.CacheRead),
		}
	}
	read.setBuckets(all)
	read.Bytes = max(old.Bytes, read.Bytes)
	read.Last = math.Max(old.Last, read.Last)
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
