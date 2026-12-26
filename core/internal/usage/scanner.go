package usage

import (
	"context"
	"errors"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/logs"
	"winch.spacevibe.dev/core/internal/roots"
)

const (
	// ScanVersion is bumped when the parser changes what a log file yields, so cached results are rescanned.
	// 2 was the number of Node usage and the Swift engine; 3 adds the hook runs and errors by day (hookDays), so a
	// log cached by version 2 is parsed again once; 4 skips the lines a Codex fork copied from its parent; 5
	// adds MCP use (mcp).
	ScanVersion = 5
	// DefaultMaxLineBytes: lines longer than this are skipped, not parsed.
	DefaultMaxLineBytes = 32 << 20
	// ProgressEvery: the progress callback runs after this many files, and once at the end.
	ProgressEvery = 20
	// cancelCheckLines is how many lines of one log are read between looks at the context.
	cancelCheckLines = 4096
)

// Scanner scans the logs under a set of roots and remembers the last finished result of the process.
type Scanner struct {
	roots roots.Roots
	// MaxLineBytes caps one line; 0 means DefaultMaxLineBytes.
	MaxLineBytes int

	mu      sync.Mutex
	running bool
	last    *Result
}

// NewScanner returns a scanner for the logs and data folder of r.
func NewScanner(r roots.Roots) *Scanner { return &Scanner{roots: r} }

// Last is the result of the last scan that finished in this process, if any. loadout.rows attaches it.
func (s *Scanner) Last() (Result, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.last == nil {
		return Result{}, false
	}
	return *s.last, true
}

// Scan is the usage.scan method: it scans every log, stores the result as the process's usage state and
// returns it. A second Scan while one runs is refused with status 409. progress, which may be nil, is called
// after every ProgressEvery files and once at the end, from the calling goroutine. The only error besides
// the 409 is the context's: a cancelled scan leaves the cache as it was and the stored state unchanged.
func (s *Scanner) Scan(ctx context.Context, progress func(Progress)) (Result, error) {
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return Result{}, coreerr.NewStatus("A usage scan is already running.", coreerr.StatusConflict)
	}
	s.running = true
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.running = false
		s.mu.Unlock()
	}()
	result, err := s.scan(ctx, progress)
	if err != nil {
		return Result{}, err
	}
	s.mu.Lock()
	s.last = &result
	s.mu.Unlock()
	return result, nil
}

type target struct {
	path string
	cli  CLI
}

func (s *Scanner) scan(ctx context.Context, progress func(Progress)) (Result, error) {
	maxLine := s.MaxLineBytes
	if maxLine <= 0 {
		maxLine = DefaultMaxLineBytes
	}
	cache := loadCache(s.roots.Data)
	var targets []target
	var unreadable []CLI
	var folderProblems []string
	for _, root := range []target{{s.roots.Claude.Logs, Claude}, {s.roots.Codex.Logs, Codex}} {
		paths, closed := logs.WalkReport(root.path)
		for _, p := range paths {
			targets = append(targets, target{p, root.cli})
		}
		for _, folder := range closed {
			folderProblems = append(folderProblems, folder+" could not be read, so new use in its session logs is not counted.")
		}
		if len(closed) > 0 {
			unreadable = append(unreadable, root.cli)
		}
	}
	next := make(map[string]cachedFile, len(targets))
	failed := map[CLI][]string{}
	reparsed := false
	for index, t := range targets {
		if err := ctx.Err(); err != nil {
			return Result{}, err
		}
		old, had := cache[t.path]
		entry, ok, err := s.entry(ctx, t, old, maxLine)
		if err != nil {
			return Result{}, err
		}
		if ok {
			next[t.path] = entry
			reparsed = reparsed || !had || old.Stamp != entry.Stamp || old.V != entry.V
		} else if _, err := os.Lstat(t.path); !errors.Is(err, fs.ErrNotExist) {
			failed[t.cli] = append(failed[t.cli], t.path)
		}
		if done := index + 1; done%ProgressEvery == 0 && progress != nil {
			progress(Progress{Done: done, Total: len(targets)})
		}
	}
	if progress != nil {
		progress(Progress{Done: len(targets), Total: len(targets)})
	}
	// Deliberate difference: Swift saves a cache even when the context ended after the last file.
	if err := ctx.Err(); err != nil {
		return Result{}, err
	}
	// CL-R3: the logs Clean moved still count, from their archived records; a parsed live log at the same path, or a
	// twin of it (same folder and base name), wins.
	merged, archived, problems := withArchive(next, s.roots.Data)
	kept := keptRecords(cache, next, merged)
	// Every entry reused and none dropped: the cache on disk already says this, so it is not rewritten.
	if reparsed || len(next)+len(kept) != len(cache) {
		saved := maps.Clone(next)
		maps.Copy(saved, kept)
		saveCache(saved, s.roots.Data)
	}
	found := len(targets) + archived
	listed := make(map[string]bool, len(targets)+archived)
	for _, t := range targets {
		listed[formless(t.path)] = true
	}
	for path := range merged {
		listed[formless(path)] = true
	}
	merged = maps.Clone(merged)
	for path, file := range kept {
		// The records of another root, from when CLAUDE_CONFIG_DIR or CODEX_HOME was different, are kept but not counted.
		if !s.underLogs(path, file.CLI) {
			continue
		}
		merged[path] = file
		if !listed[formless(path)] {
			found++
		}
	}
	result := aggregate(merged, found)
	for _, root := range []target{{s.roots.Claude.Logs, Claude}, {s.roots.Codex.Logs, Codex}} {
		if paths := failed[root.cli]; len(paths) > 0 {
			folderProblems = append(folderProblems, unreadLogs(root.path, paths))
			unreadable = append(unreadable, root.cli)
		}
	}
	if len(problems) > 0 { // the archive holds logs of both
		unreadable = CLIs[:]
	}
	result.Problems = append(folderProblems, problems...)
	for _, cli := range CLIs {
		if slices.Contains(unreadable, cli) {
			result.Unreadable = append(result.Unreadable, cli)
		}
	}
	return result, nil
}

// unreadLogs is the problem line of the logs under root that could not be read to the end.
func unreadLogs(root string, paths []string) string {
	if len(paths) == 1 {
		return paths[0] + " could not be read, so new use in it is not counted."
	}
	return root + " holds " + strconv.Itoa(len(paths)) + " session logs that could not be read, so new use in them is not counted."
}

func (s *Scanner) underLogs(path string, cli CLI) bool {
	root := s.roots.Claude.Logs
	if cli == Codex {
		root = s.roots.Codex.Logs
	}
	return strings.HasPrefix(path, strings.TrimSuffix(root, string(filepath.Separator))+string(filepath.Separator))
}

// keptRecords are the cached records of logs this scan has no record of: the CLI deleted the log (Claude Code does after
// 30 days) or it could not be read. They are the only trace of that use, so they still count and stay in the cache.
// counted is live, the records of this scan, plus those of the archive. Left out is a record that one of counted stands
// for: at the same path, in the same folder and base name (the .jsonl.zst twin), or the same log in another folder, no
// shorter (a renamed project folder). An archived record does not stand for a later reading of the same log, which was put
// back from the Trash and written again.
func keptRecords(cache, live, counted map[string]cachedFile) map[string]cachedFile {
	type identity struct {
		cli           CLI
		session, base string
	}
	identityOf := func(path string, f cachedFile) identity { return identity{f.CLI, f.Session, logs.BaseName(path)} }
	twins := make(map[string]bool, len(counted))
	same := make(map[identity][]cachedFile, len(counted))
	for path, f := range counted {
		twins[formless(path)] = true
		same[identityOf(path, f)] = append(same[identityOf(path, f)], f)
	}
	kept := map[string]cachedFile{}
	for path, old := range cache {
		if _, ok := live[path]; ok {
			continue
		}
		if archived, ok := counted[path]; ok {
			if !(ArchivedLog{file: old}).Continues(ArchivedLog{file: archived}) {
				continue
			}
		} else if twins[formless(path)] {
			continue
		}
		moved := slices.ContainsFunc(same[identityOf(path, old)], func(f cachedFile) bool {
			size, _, ok := parseStamp(f.Stamp)
			oldSize, _, oldOK := parseStamp(old.Stamp)
			return ok && oldOK && size >= oldSize && equalDay(f.First, old.First)
		})
		if !moved {
			kept[path] = old
		}
	}
	return kept
}

// formless is the path of a log without its suffix: the same for both forms of one session.
func formless(path string) string { return filepath.Join(filepath.Dir(path), logs.BaseName(path)) }

func equalDay(a, b *string) bool { return a == b || (a != nil && b != nil && *a == *b) }

// entry is the cached record when the log is unchanged, otherwise a fresh parse. ok is false when the log
// cannot be statted or read to the end; err is only ever the context's.
func (s *Scanner) entry(ctx context.Context, t target, cached cachedFile, maxLine int) (entry cachedFile, ok bool, err error) {
	info, statErr := os.Stat(t.path)
	if statErr != nil {
		return cachedFile{}, false, nil
	}
	mtimeMs := info.ModTime().UnixMilli()
	stamp := strconv.FormatInt(info.Size(), 10) + ":" + strconv.FormatInt(mtimeMs, 10)
	if cached.Stamp == stamp && cached.V == ScanVersion {
		return cached, true, nil
	}
	return scanFile(ctx, t, stamp, isoDay(mtimeMs), maxLine)
}

// scanFile parses one log. ok is false when the file cannot be read to the end (missing, a broken zstd
// frame, a FIFO); err is only ever the context's.
func scanFile(ctx context.Context, t target, stamp, fallbackDay string, maxLine int) (cachedFile, bool, error) {
	rec := newFileRecord()
	var first *string
	// A fork's copy of its parent is the parent's use, already counted from the parent's own rollout.
	var fork logs.CodexForkCopy
	own := func(line []byte, copied bool) {
		if !copied {
			codexLine(line, &rec, fallbackDay)
		}
	}
	lines := 0
	_, readErr := logs.ForEachLine(t.path, maxLine, func(line []byte) error {
		if lines++; lines%cancelCheckLines == 0 {
			if err := ctx.Err(); err != nil {
				return err
			}
		}
		if first == nil {
			if d, found := dayOf(line); found {
				first = &d
			}
		}
		if t.cli == Claude {
			claudeLine(line, &rec, fallbackDay)
		} else {
			fork.Feed(line, own)
		}
		return nil
	})
	if readErr == nil {
		fork.Flush(own)
	}
	if readErr != nil {
		return cachedFile{}, false, ctx.Err()
	}
	return cachedFile{V: ScanVersion, Stamp: stamp, CLI: t.cli, Session: SessionID(t.path), First: first, Rec: rec}, true, nil
}

// SessionID is the session a log belongs to: a subagent log belongs to the session of the folder that holds subagents/; any other log is its
// own session.
func SessionID(path string) string {
	parts := strings.Split(filepath.ToSlash(path), "/")
	for i := len(parts) - 1; i > 0; i-- {
		if parts[i] == "subagents" {
			return parts[i-1]
		}
	}
	return logs.BaseName(path)
}
