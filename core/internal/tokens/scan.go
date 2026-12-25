package tokens

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"math"
	"path/filepath"
	"reflect"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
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
				src := &source{key: key, cli: cli, session: usage.SessionID(path)}
				if !sessionUUID.MatchString(src.session) {
					src.session = key // a name without a session id is not one session across folders
				}
				byKey[key] = src
			}
			byKey[key].paths = append(byKey[key].paths, path)
		}
	}
	add(usage.Claude, s.roots.Claude.Logs)
	add(usage.Codex, s.roots.Codex.Logs)
	// Codex moves a session here when its owner archives it.
	add(usage.Codex, filepath.Join(filepath.Dir(s.roots.Codex.Logs), "archived_sessions"))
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
	done := 0
	err = readChanged(ctx, sources, known, at, func(src source, e entry, ok bool) {
		if len(e.Stamp) > 0 {
			read[src.key] = e
		}
		if !ok {
			result.Unreadable++
		}
		if done++; done%ProgressEvery == 0 && done < len(sources) && progress != nil {
			progress(Progress{Done: done, Total: len(sources)})
		}
	})
	if err != nil {
		return ScanResult{}, err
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

// maxReaders bounds how many logs are read at once. A first scan reads every log there is, while the agents and the
// rest of the machine go on working.
const maxReaders = 4

// readers is half the processors, at least one and at most maxReaders.
func readers() int { return max(1, min(maxReaders, runtime.GOMAXPROCS(0)/2)) }

// readChanged reads the logs that changed since the ledger, several at once, and calls each once for every log, one call
// at a time but in no fixed order. e has no stamp when nothing was read. The error is only the context's.
func readChanged(ctx context.Context, sources []source, known ledgerFile, at float64, each func(src source, e entry, ok bool)) error {
	reading, stop := context.WithCancel(ctx)
	defer stop()
	var next atomic.Int64
	var turn sync.Mutex
	var wg sync.WaitGroup
	var crash any
	for range readers() {
		wg.Go(func() {
			// A panic goes on in the caller, where the RPC server answers it with an error instead of losing the core.
			// The other readers stop.
			defer func() {
				if p := recover(); p != nil {
					turn.Lock()
					defer turn.Unlock()
					crash = p
					stop()
				}
			}()
			for reading.Err() == nil {
				i := int(next.Add(1)) - 1
				if i >= len(sources) {
					return
				}
				src := sources[i]
				var e entry
				stamp, ok := stampOf(src.paths)
				old, had := known.Logs[src.key]
				if ok && !(had && old.V == FoldVersion && old.Stamp == stamp) {
					var err error
					if e, ok, err = readSource(reading, src, stamp, at); err != nil {
						return
					}
				}
				func() {
					turn.Lock()
					defer turn.Unlock()
					each(src, e, ok)
				}()
			}
		})
	}
	wg.Wait()
	if crash != nil {
		panic(crash)
	}
	return ctx.Err()
}

// publish adds what was read to the ledger as it is now: another Winch may have written it since the scan began.
func (s *Service) publish(ctx context.Context, read map[string]entry, at float64) error {
	return fsx.WithWriteLockContext(ctx, s.roots.Data, func() error {
		doc, found, err := loadLedger(s.roots.Data)
		if err != nil {
			return err
		}
		changed := !found
		for key, e := range read {
			old, had := doc.Logs[key]
			if had {
				e = combine(old, e)
			}
			e.unhinted, e.forking = "", false
			if !had || !reflect.DeepEqual(old, e) {
				doc.Logs[key], changed = e, true
			}
		}
		if !changed {
			return nil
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

// partlyRead is the stamp of a log of which one file could not be read, or which Codex may still be filling with a copy
// of its parent. It matches no file, so the next scan reads the log again.
const partlyRead = "partly read"

// readSource folds a log with the fold Activity and Clean use, so a log never has two token counts. ok is false when a
// file of it cannot be read to the end; the entry then holds the others, or has no stamp when there is none. err is
// only the context's.
func readSource(ctx context.Context, src source, stamp string, nowMs float64) (out entry, ok bool, err error) {
	ok = true
	whole := true
	for _, path := range src.paths {
		e, read, err := readFile(ctx, src, path, nowMs)
		if err != nil {
			return entry{}, false, err
		}
		if !read {
			ok, whole = false, false
			continue
		}
		whole = whole && !e.forking
		if out.Stamp != "" {
			first := out
			out = union(out, e)
			if out.Project == nil || (first.unhinted != "" && out.unhinted == "") {
				out.Project, out.unhinted = first.Project, first.unhinted
			}
		} else {
			out = e
		}
		out.Stamp = stamp
	}
	if !whole && out.Stamp != "" {
		out.Stamp = partlyRead
	}
	return out, ok, nil
}

func readFile(ctx context.Context, src source, path string, nowMs float64) (entry, bool, error) {
	e := entry{V: FoldVersion, CLI: src.cli, Session: src.session}
	all := map[uint64]use{}
	sane := true
	log, ok, err := activity.EachUsage(ctx, path, activity.CLI(src.cli), nowMs, func(model, id string, at float64, added pricing.Usage) {
		if !(at > 0 && at <= maxTime) {
			at = 0
		}
		u := use{ID: useID(src.key, model, id, at), At: at, Model: model}
		if had, ok := all[u.ID]; ok {
			u = had
		}
		u.Usage.Input += added.Input
		u.Usage.Output += added.Output
		u.Usage.CacheWrite += added.CacheWrite
		u.Usage.CacheWriteLong += added.CacheWriteLong
		u.Usage.CacheRead += added.CacheRead
		sane = sane && math.Max(u.Usage.CacheWriteLong, tokensOf(u.Usage)) <= maxCount
		all[u.ID] = u
	})
	if !ok || !sane || err != nil {
		return entry{}, false, err
	}
	e.setUses(all)
	e.forking = log.Forking
	if name, ok := activity.ProjectName(log.CWD, log.Worktree); ok {
		e.Project = &project{Name: name, Path: activity.ProjectFolder(log.CWD, log.Worktree)}
		if log.Worktree != "" {
			e.unhinted = activity.ProjectFolder(log.CWD, "")
		}
	}
	return e, true, nil
}

// useID names a reply. Claude Code gives each reply an id and copies replies into other logs (a resumed session, a
// compaction), so the id alone names it. A use without an id is known by its log and its time.
func useID(log, model, id string, at float64) uint64 {
	if id == "" {
		id = log + "\x00" + strconv.FormatFloat(at, 'f', -1, 64)
	}
	sum := sha256.Sum256([]byte(model + "\x00" + id))
	return binary.BigEndian.Uint64(sum[:])
}
