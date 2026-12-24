package tokens

import (
	"context"
	"math"
	"sort"
	"strings"
	"sync"
	"time"

	"winch.spacevibe.dev/core/internal/activity"
	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/logs"
	"winch.spacevibe.dev/core/internal/pricing"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/usage"
)

// ProgressEvery: the progress callback runs after this many logs, and once at the end.
const ProgressEvery = 20

// Service scans the logs into the ledger and queries it.
type Service struct {
	roots  roots.Roots
	now    func() time.Time
	prices pricing.Table

	mu        sync.Mutex
	running   bool
	scannedAt float64 // the last scan of this process, ms
}

// NewService returns the service for the logs and the data folder of r.
func NewService(r roots.Roots) *Service {
	return &Service{roots: r, now: time.Now, prices: pricing.Models()}
}

// Progress is how many logs a scan has looked at.
type Progress struct{ Done, Total int }

// ScanResult is the answer of tokens.scan.
type ScanResult struct {
	// Logs is how many logs the scan found, Read how many of them had changed.
	Logs int `json:"logs"`
	Read int `json:"read"`
	// Unreadable is how many logs could not be read to the end; the ledger keeps what it had of them.
	Unreadable int     `json:"unreadable"`
	ScannedAt  float64 `json:"scannedAt"`
}

// source is one log: usually one file, more when the same session lies in two folders.
type source struct {
	key     string
	cli     usage.CLI
	session string
	paths   []string
}

func (s *Service) sources() []source {
	byKey := map[string]*source{}
	add := func(cli usage.CLI, dir string) {
		for _, path := range logs.Walk(dir) {
			key := logKey(cli, path)
			if byKey[key] == nil {
				byKey[key] = &source{key: key, cli: cli, session: usage.SessionID(path)}
			}
			byKey[key].paths = append(byKey[key].paths, path)
		}
	}
	add(usage.Claude, s.roots.Claude.Logs)
	add(usage.Codex, s.roots.Codex.Logs)
	out := make([]source, 0, len(byKey))
	for _, src := range byKey {
		out = append(out, *src)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].key < out[j].key })
	return out
}

// Scan is tokens.scan: it reads every log that changed and adds it to the ledger in one write. A second scan while one
// runs is refused with status 409. A cancelled or failed scan leaves the ledger as it was.
func (s *Service) Scan(ctx context.Context, progress func(Progress)) (ScanResult, error) {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return ScanResult{}, coreerr.NewStatus("A token scan is already running.", coreerr.StatusConflict)
	}
	s.running = true
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.running = false
		s.mu.Unlock()
	}()

	known, found, err := loadLedger(s.roots.Data)
	if err != nil {
		return ScanResult{}, err
	}
	at := float64(s.now().UnixMilli())
	sources := s.sources()
	result := ScanResult{Logs: len(sources), ScannedAt: at}
	read := map[string]entry{}
	for i, src := range sources {
		if err := ctx.Err(); err != nil {
			return ScanResult{}, err
		}
		stamp, ok := stampOf(src.paths)
		old, had := known.Logs[src.key]
		if ok && !(had && old.V == FoldVersion && old.Stamp == stamp) {
			var e entry
			if e, ok, err = readSource(ctx, src, stamp); err != nil {
				return ScanResult{}, err
			}
			if ok {
				read[src.key] = e
			}
		}
		if !ok {
			result.Unreadable++
		}
		if done := i + 1; done%ProgressEvery == 0 && done < len(sources) && progress != nil {
			progress(Progress{Done: done, Total: len(sources)})
		}
	}
	if progress != nil {
		progress(Progress{Done: len(sources), Total: len(sources)})
	}
	result.Read = len(read)
	if len(read) > 0 || !found {
		if err := s.publish(ctx, read, at); err != nil {
			return ScanResult{}, err
		}
	}
	s.mu.Lock()
	s.scannedAt = at
	s.mu.Unlock()
	return result, nil
}

// publish adds what was read to the ledger as it is now: another Winch may have written it since the scan began.
func (s *Service) publish(ctx context.Context, read map[string]entry, at float64) error {
	return fsx.WithWriteLockContext(ctx, s.roots.Data, func() error {
		doc, _, err := loadLedger(s.roots.Data)
		if err != nil {
			return err
		}
		for key, e := range read {
			if old, had := doc.Logs[key]; had {
				e = combine(old, e)
			}
			doc.Logs[key] = e
		}
		doc.ScannedAt = at
		return writeLedger(s.roots.Data, doc)
	})
}

// stampOf is taken before the read, so bytes written during it leave a stale stamp and the next scan reads again.
func stampOf(paths []string) (string, bool) {
	stamps := make([]string, len(paths))
	for i, path := range paths {
		stamp, ok := usage.StampOf(path)
		if !ok {
			return "", false
		}
		stamps[i] = stamp
	}
	return strings.Join(stamps, "|"), true
}

// readSource folds a log with the fold Activity and Clean use, so one session never has two token counts. ok is false
// when a file cannot be read to the end; err is only the context's.
func readSource(ctx context.Context, src source, stamp string) (entry, bool, error) {
	var out entry
	for i, path := range src.paths {
		e := entry{V: FoldVersion, CLI: src.cli, Session: src.session}
		all := map[slot]pricing.Usage{}
		use, ok, err := activity.EachUsage(ctx, path, activity.CLI(src.cli), func(model string, at float64, added pricing.Usage) {
			at = math.Max(0, at)
			key := slot{int64(at) / quarterMs, model}
			u := all[key]
			u.Input += added.Input
			u.Output += added.Output
			u.CacheWrite += added.CacheWrite
			u.CacheWriteLong += added.CacheWriteLong
			u.CacheRead += added.CacheRead
			all[key] = u
			e.Last = math.Max(e.Last, at)
		})
		if !ok || err != nil {
			return entry{}, false, err
		}
		e.setBuckets(all)
		e.Bytes = use.Bytes
		if name, ok := activity.ProjectName(use.CWD, use.Worktree); ok {
			e.Project = &project{Name: name, Path: activity.ProjectFolder(use.CWD, use.Worktree)}
		}
		if i > 0 {
			e = union(out, e)
			if e.Project == nil {
				e.Project = out.Project
			}
		}
		out = e
	}
	out.Stamp = stamp
	return out, true, nil
}
