package mutate

import (
	"context"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/ojson"
	"winch.spacevibe.dev/core/internal/roots"
	"winch.spacevibe.dev/core/internal/usage"
)

// The list of one Clean move, <data>/clean/<slot>.json beside its staging folder <data>/clean/<slot> (M4): which paths
// under which CLI root the move takes, and the archive records it added. The journal entry names the list instead of
// holding the paths, so journal.json stays small whatever a move takes. The list is written twice: as the intent before
// the first rename (every planned path, every record added), and as the result before the staging folder enters the
// Trash (the paths that moved, the records that stay).
//
// It is also what puts a crashed move back (M1): every write first runs recoverClean under the lock, and a staging
// folder that exists then belongs to a core that died part way (only a locked body ever holds one).

const (
	cleanListSuffix   = ".json"
	cleanListVersion  = 1
	maxCleanListBytes = 256 << 20
)

// cleanSlotPattern is the name of a staging folder; its list adds cleanListSuffix.
var cleanSlotPattern = regexp.MustCompile(`^([0-9]+)-[0-9a-f]{8}$`)

type cleanListGroup struct {
	CLI   string   `json:"cli"`
	Root  string   `json:"root"`
	Files []string `json:"files"`
}

type cleanList struct {
	V        int              `json:"v"`
	Groups   []cleanListGroup `json:"groups"`
	Archived []string         `json:"archived"`
	// Stamps is the stamp of each archived record, so that only this move's own record is taken out again; a list from
	// before stamps were kept has none. Replaced are the older records this move wrote over, which come back with it.
	Stamps   map[string]string            `json:"stamps,omitempty"`
	Replaced map[string]usage.ArchivedLog `json:"replaced,omitempty"`
}

// added is the archived paths with the stamp of each record, "" where the list has none.
func (l cleanList) added() map[string]string {
	out := make(map[string]string, len(l.Archived))
	for _, p := range l.Archived {
		out[p] = l.Stamps[p]
	}
	return out
}

func (tx *Tx) stagingRoot() string { return filepath.Join(tx.r.Data, cleanStagingName) }

// newSlotName is a fresh "<ms>-<8 hex>" in the staging root, made sure to exist.
func (tx *Tx) newSlotName() (string, error) {
	if err := fsx.MkdirAll(tx.stagingRoot(), 0o700); err != nil {
		return "", err
	}
	name, ok := stampedName()
	if !ok {
		return "", fail("Could not create the staging folder.", coreerr.StatusInternalFailure)
	}
	return name, nil
}

func plannedGroups(tx *Tx, files []TrashFile) []cleanListGroup {
	byCLI := map[string][]string{}
	for _, f := range files {
		byCLI[f.CLI] = append(byCLI[f.CLI], f.Rel)
	}
	return movedGroups(tx, byCLI)
}

func movedGroups(tx *Tx, byCLI map[string][]string) []cleanListGroup {
	out := []cleanListGroup{}
	for _, cli := range keysInOrder(byCLI) {
		out = append(out, cleanListGroup{CLI: cli, Root: tx.cliRoot(cli), Files: byCLI[cli]})
	}
	return out
}

func (tx *Tx) writeCleanList(path string, groups []cleanListGroup, added map[string]string, replaced map[string]usage.ArchivedLog) error {
	data, err := json.Marshal(cleanList{V: cleanListVersion, Groups: groups, Archived: keysInOrder(added), Stamps: added, Replaced: replaced})
	if err != nil {
		return fail("Could not write the list of the move.", coreerr.StatusInternalFailure)
	}
	return fsx.AtomicWrite(path, data, 0o600, fsx.AtomicWriteOptions{})
}

// readCleanList reads a list and checks every path in it the way Undo checks the journal: each root is the current
// root of its CLI, each file a clean relative path, each archived path inside a CLI root. Anything else is the
// outside-managed 400; a list that cannot be read is a 409.
func (tx *Tx) readCleanList(path string) (cleanList, error) {
	data, err := readRegular(path, maxCleanListBytes)
	if err != nil {
		return cleanList{}, fail("The list of the moved files ("+filepath.Base(path)+") is gone or cannot be read, so nothing was put back.", coreerr.StatusConflict)
	}
	var l cleanList
	if json.Unmarshal(data, &l) != nil || l.V != cleanListVersion {
		return cleanList{}, fail("The list of the moved files ("+filepath.Base(path)+") is gone or cannot be read, so nothing was put back.", coreerr.StatusConflict)
	}
	bad := fail(outsideManagedMessage, coreerr.StatusBadRequest)
	for _, g := range l.Groups {
		root := tx.cliRoot(g.CLI)
		if root == "" || filepath.Clean(g.Root) != filepath.Clean(root) {
			return cleanList{}, bad
		}
		for _, rel := range g.Files {
			if !validRel(rel) {
				return cleanList{}, bad
			}
		}
	}
	roots := append(spellings(tx.r.Claude.Root), spellings(tx.r.Codex.Root)...)
	for _, p := range l.Archived {
		clean, ok := absoluteClean(p)
		if !ok || !inside(roots, clean) {
			return cleanList{}, bad
		}
	}
	// A path in Replaced alone is never used: records come back only for the archived paths checked above.
	return l, nil
}

// cleanListPath is the rule for a list named by a journal op: a direct child of <data>/clean called <slot>.json.
func (c *containment) cleanListPath(p string) bool {
	clean, ok := absoluteClean(p)
	if !ok || !strings.HasSuffix(clean, cleanListSuffix) {
		return false
	}
	return cleanSlotPattern.MatchString(strings.TrimSuffix(filepath.Base(clean), cleanListSuffix)) &&
		inDirectly(spellings(filepath.Join(c.r.Data, cleanStagingName)), filepath.Dir(clean))
}

func inDirectly(folders []string, dir string) bool {
	for _, f := range folders {
		if f == dir {
			return true
		}
	}
	return false
}

// recoverClean puts back what a core that died part way through a Clean move or its Undo left in <data>/clean (M1). It
// runs under the write lock before every write body, so it never meets a move in progress: only a locked body holds a
// staging folder. Every staged path whose place is free goes back (its folders made again, never through a link), and
// every archive record of the list whose log is live again goes. A list with no staging folder that no journal entry
// names is dropped the same way. Best effort: what cannot be put back stays for the next write; with an unreadable
// journal nothing is touched.
func (tx *Tx) recoverClean() {
	items, err := os.ReadDir(tx.stagingRoot())
	if err != nil || len(items) == 0 {
		return
	}
	entries, err := entriesForWriting(tx.r)
	if err != nil {
		return
	}
	named := map[string]bool{}
	for _, e := range entries {
		for _, op := range e.Ops {
			if s, ok := op.str("list"); ok {
				named[filepath.Clean(s)] = true
			}
		}
	}
	dirs := map[string]bool{}
	for _, item := range items {
		if item.IsDir() && cleanSlotPattern.MatchString(item.Name()) {
			dirs[item.Name()] = true
		}
	}
	for name := range dirs {
		tx.restoreStaging(filepath.Join(tx.stagingRoot(), name))
	}
	for _, item := range items {
		name := strings.TrimSuffix(item.Name(), cleanListSuffix)
		list := filepath.Join(tx.stagingRoot(), item.Name())
		if item.IsDir() || name == item.Name() || !cleanSlotPattern.MatchString(name) || dirs[name] || named[list] {
			continue
		}
		if l, err := tx.readCleanList(list); err == nil {
			if tx.dropLiveRecords(l) != nil {
				continue // the archive cannot be read now: the list stays for the next write
			}
		}
		_ = fsx.RemoveFile(list)
	}
}

// restoreStaging puts back one orphaned staging folder, from its list, or from its <cli>/<rel> layout when it has no
// list at all. A list that exists but is refused (unreadable, or naming a root that is not its CLI's now) leaves the
// folder alone: its files are never put under a root they may not have come from; clean.scan reports the folder
// (StrandedStaging). A staged path whose place is taken again goes on into the Trash, which is what the user asked for,
// as its own "Winch Clean <date>" folder with no Undo. While any path failed for another reason, such as a CLI folder that
// is away, the folder stays staged and the next write tries again. A folder whose list a journal entry names is an Undo
// that was cut short: once every listed file is in its place, that entry is marked undone.
func (tx *Tx) restoreStaging(staging string) {
	todo, l, ok := tx.stagedItems(staging)
	if !ok {
		return
	}
	left := 0
	allTaken := true
	for _, it := range todo {
		root := tx.cliRoot(it.cli)
		staged, from := filepath.Join(staging, it.cli, it.rel), filepath.Join(root, it.rel)
		taken := pathExists(from)
		if !taken && mkdirBelow(root, it.rel) == nil && fsx.RenameSameVolume(staged, from) == nil {
			tx.putBack.Files++
			continue
		}
		if taken {
			tx.dropStaging(staged) // an empty cache folder whose place was taken again is nothing to keep
			if !pathExists(staged) {
				continue
			}
		}
		left++
		allTaken = allTaken && taken
	}
	err := tx.dropLiveRecords(l)
	if left == 0 && (err != nil || !tx.finishUndo(staging, l)) {
		return // the archive or the journal could not be written: the empty folder stays, and the next write tries again
	}
	if left == 0 || allTaken { // else an empty cache folder that waits for its CLI folder would go with the empty ones
		tx.dropStaging(staging)
	}
	if allTaken && pathExists(staging) && tx.trashLeftovers(staging) {
		tx.putBack.Trashed += left
	} else {
		tx.putBack.Left += left
	}
}

// finishUndo marks undone the entry whose Undo a dead core had begun with this staging folder, now that nothing is staged
// any more. A move writes its entry only after the folder has left for the Trash, so a staging folder that an entry names
// is an Undo's. An entry with a listed file missing from its place is left as it is. It is false only when the journal
// had to be written and could not be.
func (tx *Tx) finishUndo(staging string, l cleanList) bool {
	entries, err := entriesForWriting(tx.r)
	if err != nil {
		return false
	}
	index := slices.IndexFunc(entries, func(e Entry) bool { return !e.Undone && isMoveOf(e, staging) })
	if index < 0 {
		return true
	}
	listed := 0
	for _, g := range l.Groups {
		listed += len(g.Files)
		for _, rel := range g.Files {
			if !pathExists(filepath.Join(g.Root, rel)) {
				return true
			}
		}
	}
	if listed == 0 { // with no list, nothing says that every file is back
		return true
	}
	id := entries[index].ID
	entries[index] = entries[index].markedUndone()
	if tx.writeJournal(entries) != nil {
		return false
	}
	if tx.finished == nil {
		tx.finished = map[string]bool{}
	}
	tx.finished[id] = true
	return true
}

// isMoveOf is true for the entry of the Clean move that was staged at staging, and for no entry with another op in it.
func isMoveOf(e Entry, staging string) bool {
	found := false
	for _, op := range e.Ops {
		if list, _ := op.str("list"); filepath.Clean(list) != staging+cleanListSuffix {
			return false
		}
		switch op.Type() {
		case opUsageArchived:
		case opSystemTrashMoved:
			at, _ := op.str("staging")
			found = filepath.Clean(at) == staging
		default:
			return false
		}
	}
	return found
}

// dropEmptied removes the staging folders that an Undo emptied, once the journal no longer needs them.
func (tx *Tx) dropEmptied() {
	for _, staging := range tx.emptied {
		tx.dropStaging(staging)
	}
	tx.emptied = nil
}

type stagedItem struct{ cli, rel string }

// stagedItems is what a staging folder still holds, from its list, or from its layout when it has no list, and that
// list. ok is false for a list that exists but is refused.
func (tx *Tx) stagedItems(staging string) (items []stagedItem, l cleanList, ok bool) {
	list := staging + cleanListSuffix
	l, err := tx.readCleanList(list)
	if err != nil && pathExists(list) {
		return nil, cleanList{}, false
	}
	if err == nil {
		for _, g := range l.Groups {
			for _, rel := range g.Files {
				if pathExists(filepath.Join(staging, g.CLI, rel)) {
					items = append(items, stagedItem{g.CLI, rel})
				}
			}
		}
		return items, l, true
	}
	for _, cli := range []string{"claude", "codex"} {
		base := filepath.Join(staging, cli)
		_ = filepath.WalkDir(base, func(p string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return nil
			}
			if rel, err := filepath.Rel(base, p); err == nil && validRel(rel) {
				items = append(items, stagedItem{cli, rel})
			}
			return nil
		})
	}
	return items, cleanList{}, true
}

// trashLeftovers renames what is left of a staging folder (paths whose place was taken again) into the Trash, under a
// free "Winch Clean <date>" name, in the same <cli>/<rel> layout, and says whether it did. Best effort: a refusal
// leaves the folder for the next write, and clean.scan names it.
func (tx *Tx) trashLeftovers(staging string) bool {
	if tx.ensureSystemTrash() != nil {
		return false
	}
	if same, err := fsx.SameVolume(staging, tx.r.Trash); err != nil || !same {
		return false
	}
	trash, err := tx.freeTrashName(time.Now())
	return err == nil && fsx.RenameSameVolume(staging, trash) == nil
}

// StagedFolder is a staging folder a dead core left behind, with how many logs and cache entries it still holds.
type StagedFolder struct {
	Path  string `json:"path"`
	Files int    `json:"files"`
}

// PutBackResult counts the logs and cache entries of the interrupted moves: back in their place, sent on to the Trash
// because their place was taken again, or still staged.
type PutBackResult struct {
	Files   int `json:"files"`
	Trashed int `json:"trashed"`
	Left    int `json:"left"`
}

// stagingFolders are the staging folders on disk, whoever they belong to.
func (tx *Tx) stagingFolders() []string {
	items, err := os.ReadDir(tx.stagingRoot())
	if err != nil {
		return nil
	}
	var out []string
	for _, item := range items {
		if item.IsDir() && cleanSlotPattern.MatchString(item.Name()) {
			out = append(out, filepath.Join(tx.stagingRoot(), item.Name()))
		}
	}
	return out
}

// InterruptedStaging is every staging folder of a dead core that still holds something the next write puts back, for
// clean.scan. While any core holds the write lock it answers nothing, because the folder may be that write's own. It
// moves nothing. A folder whose list is refused is StrandedStaging's.
func InterruptedStaging(r roots.Roots) []StagedFolder {
	tx := &Tx{r: r}
	if len(tx.stagingFolders()) == 0 {
		return nil
	}
	var out []StagedFolder
	fsx.TryWithWriteLock(r.Data, func() {
		for _, staging := range tx.stagingFolders() {
			if items, _, _ := tx.stagedItems(staging); len(items) > 0 {
				out = append(out, StagedFolder{Path: staging, Files: len(items)})
			}
		}
	})
	return out
}

// PutBackInterrupted runs the recovery of every write at once when a staging folder exists and no write runs, so that
// clean.move plans over whole folders. A folder of a write in progress is left to it.
func PutBackInterrupted(r roots.Roots) {
	if len((&Tx{r: r}).stagingFolders()) > 0 {
		fsx.TryWithWriteLock(r.Data, func() { begin(r) })
	}
}

// PutBackStaged is clean.putBack: the recovery every write runs first, asked for by itself, and what it did.
func PutBackStaged(ctx context.Context, r roots.Roots) (PutBackResult, error) {
	// Not lockedContext: the recovery is the whole write here, so a cancel after it answers what it did.
	return fsx.WithWriteLockValueContext(ctx, r.Data, func() (PutBackResult, error) {
		if err := ctx.Err(); err != nil {
			return PutBackResult{}, err
		}
		tx := begin(r)
		// An unreadable journal stops the recovery, so it is said instead of "nothing to put back".
		if err := tx.PrepareMutation(); err != nil {
			return PutBackResult{}, err
		}
		return tx.putBack, nil
	})
}

// StrandedStaging is one sentence per staging folder that recovery leaves alone because its list exists but is
// refused, for clean.scan's problems. It reads only; a move in progress always has a list it can read, so it is never
// named here.
func StrandedStaging(r roots.Roots) []string {
	tx := &Tx{r: r}
	items, err := os.ReadDir(tx.stagingRoot())
	if err != nil {
		return nil
	}
	var out []string
	for _, item := range items {
		if !item.IsDir() || !cleanSlotPattern.MatchString(item.Name()) {
			continue
		}
		staging := filepath.Join(tx.stagingRoot(), item.Name())
		list := staging + cleanListSuffix
		if !pathExists(list) {
			continue
		}
		if _, err := tx.readCleanList(list); err != nil {
			out = append(out, staging+" holds files of an interrupted Clean move whose list cannot be trusted, so Winch left them there. Put them back by hand.")
		}
	}
	return out
}

// dropLiveRecords takes out the list's archive records of paths whose log is in place again, bringing back the ones they
// replaced: a live log counts by itself.
func (tx *Tx) dropLiveRecords(l cleanList) error {
	live := l.added()
	for p := range live {
		if !pathExists(p) {
			delete(live, p)
		}
	}
	if len(live) == 0 {
		return nil
	}
	_, err := usage.RevertArchive(tx.r.Data, live, l.Replaced)
	return err
}

// pruneCleanLists ends the lists of the entries the journal just dropped, and sweeps lists older than JournalMaxAge
// that no kept entry names. A list beside a staging folder is left for recoverClean. Like the trash sweep, it runs
// after the journal is written and is best effort.
func (tx *Tx) pruneCleanLists(kept, cut []Entry, now time.Time) {
	listsOf := func(entries []Entry) map[string]bool {
		out := map[string]bool{}
		walkStrings(entries, func(s string) { out[filepath.Clean(s)] = true })
		return out
	}
	referenced, dropped := listsOf(kept), listsOf(cut)
	items, err := os.ReadDir(tx.stagingRoot())
	if err != nil {
		return
	}
	for _, item := range items {
		name := strings.TrimSuffix(item.Name(), cleanListSuffix)
		match := cleanSlotPattern.FindStringSubmatch(name)
		path := filepath.Join(tx.stagingRoot(), item.Name())
		if item.IsDir() || name == item.Name() || match == nil || referenced[path] || pathExists(filepath.Join(tx.stagingRoot(), name)) {
			continue
		}
		ms, _ := strconv.ParseInt(match[1], 10, 64)
		if dropped[path] || now.Sub(time.UnixMilli(ms)) > JournalMaxAge {
			_ = fsx.RemoveFile(path)
		}
	}
}

// walkStrings calls fn with every string inside every op of entries.
func walkStrings(entries []Entry, fn func(string)) {
	var walk func(v ojson.Value)
	walk = func(v ojson.Value) {
		if s, ok := v.StringValue(); ok {
			fn(s)
		}
		if items, ok := v.ArrayValue(); ok {
			for _, item := range items {
				walk(item)
			}
		}
		if members, ok := v.ObjectValue(); ok {
			for _, m := range members {
				walk(m.Value)
			}
		}
	}
	for _, e := range entries {
		for _, op := range e.Ops {
			walk(op.JSON)
		}
	}
}
