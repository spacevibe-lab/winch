package tokens

import (
	"context"
	"math"
	"slices"
	"sort"
	"strings"
	"time"
	_ "time/tzdata" // a zone name must resolve on a system without its own zone files

	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/pricing"
	"winch.spacevibe.dev/core/internal/usage"
)

// maxDays bounds the period of a query.
const maxDays = 366

// quarterMs: every time zone in use is a whole number of quarters of an hour from UTC, so a quarter lies in one local day.
const quarterMs = 15 * 60 * 1000

const dayLayout = "2006-01-02"

// QueryParams is the params of tokens.query: the last Days calendar days in TimeZone, today included.
type QueryParams struct {
	Days int `json:"days"`
	// TimeZone is an IANA name, such as Asia/Ho_Chi_Minh. A name and not an offset, because the offset changes with the
	// date.
	TimeZone string `json:"timeZone"`
	// Without is the CLIs left out of every figure of the answer.
	Without []usage.CLI `json:"without"`
}

// Amount is what was used. USD is an estimate at API rates over the tokens that have a price, null when none has one:
// it is never 0 for tokens nobody can price. UnpricedTokens are the tokens USD leaves out.
type Amount struct {
	USD            *float64 `json:"usd"`
	Tokens         float64  `json:"tokens"`
	UnpricedTokens float64  `json:"unpricedTokens"`
	Sessions       int      `json:"sessions"`
}

// CLIAmount is the part of one agent.
type CLIAmount struct {
	CLI usage.CLI `json:"cli"`
	Amount
}

// Row is one project, model or day.
type Row struct {
	// Key is unique in its list: the project's folder (or its name when the folder is not known), the model as logged, or
	// the day as YYYY-MM-DD. "" is the use whose project is not known.
	Key string `json:"key"`
	// Name is null when the project is not known.
	Name *string `json:"name"`
	// Path is set for a project whose folder is known.
	Path *string `json:"path"`
	Amount
	CLIs []CLIAmount `json:"clis"`
	// LastAt is the time of the last use in the period in ms; null for a day without use.
	LastAt *float64 `json:"lastAt"`
}

// QueryResult is the answer of tokens.query.
type QueryResult struct {
	// From and To are the first and last day of the period.
	From string `json:"from"`
	To   string `json:"to"`
	// ScannedAt is the time in ms of the last scan, null when no scan has ever finished: the lists are then empty because
	// nothing has been read, not because nothing was used.
	ScannedAt *float64 `json:"scannedAt"`
	// Since is the day of the earliest use the history holds, null when it holds none. The agents delete old logs, so
	// the days before it are not known to be without use.
	Since *string `json:"since"`
	Total Row     `json:"total"`
	// Days has every day of the period, oldest first. Projects and Models are sorted by cost, then by tokens.
	Days     []Row `json:"days"`
	Projects []Row `json:"projects"`
	Models   []Row `json:"models"`
	// UnpricedModels are the models in the period without a price.
	UnpricedModels []string `json:"unpricedModels"`
	// DatedByStart is how many logs of the period Clean moved before the history had read them: they are counted whole on
	// the day they began.
	DatedByStart int `json:"datedByStart"`
	// UndatedTokens are tokens of all time that no period holds, because their records name no time.
	UndatedTokens float64  `json:"undatedTokens"`
	Problems      []string `json:"problems"`
}

type cellKey struct {
	cli   usage.CLI
	model string
}

// tally adds up one row.
type tally struct {
	name, path *string
	used       map[cellKey]pricing.Usage
	sessions   map[usage.CLI]map[string]bool
	last       float64
}

func newTally() *tally {
	return &tally{used: map[cellKey]pricing.Usage{}, sessions: map[usage.CLI]map[string]bool{}}
}

func (t *tally) add(cli usage.CLI, session string, b use) {
	key := cellKey{cli, b.Model}
	u := t.used[key]
	u.Input += b.Usage.Input
	u.Output += b.Usage.Output
	u.CacheWrite += b.Usage.CacheWrite
	u.CacheWriteLong += b.Usage.CacheWriteLong
	u.CacheRead += b.Usage.CacheRead
	t.used[key] = u
	if t.sessions[cli] == nil {
		t.sessions[cli] = map[string]bool{}
	}
	t.sessions[cli][session] = true
	t.last = math.Max(t.last, b.At)
}

// tokensOf leaves out CacheWriteLong, which is a part of CacheWrite.
func tokensOf(u pricing.Usage) float64 { return u.Input + u.Output + u.CacheWrite + u.CacheRead }

func (t *tally) row(key string, prices pricing.Table) Row {
	row := Row{Key: key, Name: t.name, Path: t.path, CLIs: []CLIAmount{}}
	for _, cli := range []usage.CLI{usage.Claude, usage.Codex} {
		if t.sessions[cli] == nil {
			continue
		}
		part := Amount{Sessions: len(t.sessions[cli])}
		models := []string{}
		for k := range t.used {
			if k.cli == cli {
				models = append(models, k.model)
			}
		}
		sort.Strings(models) // adding floats in one order gives one sum
		for _, model := range models {
			u := t.used[cellKey{cli, model}]
			part.Tokens += tokensOf(u)
			if cost := pricing.EstimateCost([]pricing.ModelUsage{{Model: model, Usage: u}}, prices); cost.HasUSD {
				part.USD = plus(part.USD, &cost.USD)
			} else {
				part.UnpricedTokens += tokensOf(u)
			}
		}
		row.CLIs = append(row.CLIs, CLIAmount{cli, part})
		row.Tokens += part.Tokens
		row.UnpricedTokens += part.UnpricedTokens
		row.Sessions += part.Sessions
		row.USD = plus(row.USD, part.USD)
	}
	if t.last > 0 {
		row.LastAt = &t.last
	}
	return row
}

func plus(a, b *float64) *float64 {
	if a == nil || b == nil {
		if a == nil {
			return b
		}
		return a
	}
	sum := *a + *b
	return &sum
}

// Query is tokens.query: what was used in a period, by day, project and model, from the ledger as the last scan left it.
func (s *Service) Query(_ context.Context, p QueryParams) (QueryResult, error) {
	if p.Days < 1 || p.Days > maxDays {
		return QueryResult{}, coreerr.New("days must be from 1 to 366.")
	}
	zone, err := time.LoadLocation(p.TimeZone)
	if err != nil || p.TimeZone == "" || p.TimeZone == "Local" {
		return QueryResult{}, coreerr.New("timeZone must be an IANA time zone name.")
	}
	doc, found, err := loadLedger(s.roots.Data)
	if err != nil {
		return QueryResult{}, err
	}

	today := s.now().In(zone)
	res := QueryResult{UnpricedModels: []string{}, Problems: []string{}}
	total := newTally()
	days, projects, models := map[string]*tally{}, map[string]*tally{}, map[string]*tally{}
	order := make([]string, p.Days)
	for i := range order {
		// Noon, so that no clock change moves the date.
		order[i] = time.Date(today.Year(), today.Month(), today.Day()-p.Days+1+i, 12, 0, 0, 0, zone).Format(dayLayout)
		days[order[i]] = named(order[i])
	}
	res.From, res.To = order[0], order[p.Days-1]

	add := func(e entry, day string, b use) {
		key, name, path := projectOf(e)
		if projects[key] == nil {
			projects[key] = newTally()
			projects[key].name, projects[key].path = name, path
		}
		if models[b.Model] == nil {
			models[b.Model] = named(b.Model)
		}
		for _, t := range []*tally{total, days[day], projects[key], models[b.Model]} {
			t.add(e.CLI, e.Session, b)
		}
	}

	dayOf := map[int64]string{} // by quarter of an hour
	since := func(day string) {
		if res.Since == nil || day < *res.Since {
			res.Since = &day
		}
	}
	for _, o := range onceEach(doc) {
		if slices.Contains(p.Without, o.log.CLI) {
			continue
		}
		if o.At == 0 {
			res.UndatedTokens += tokensOf(o.Usage)
			continue
		}
		quarter := int64(o.At) / quarterMs
		day, ok := dayOf[quarter]
		if !ok {
			day = time.UnixMilli(int64(o.At)).In(zone).Format(dayLayout)
			dayOf[quarter] = day
		}
		since(day)
		if days[day] != nil {
			add(*o.log, day, o.use)
		}
	}
	res.addArchived(s.roots.Data, doc, p.Without, days, since, add)

	if at := s.lastScan(doc, found); at > 0 {
		res.ScannedAt = &at
	}
	res.Total = total.row("", s.prices)
	for _, day := range order {
		res.Days = append(res.Days, days[day].row(day, s.prices))
	}
	res.Projects = ranked(projects, s.prices)
	res.Models = ranked(models, s.prices)
	for _, m := range res.Models {
		if m.UnpricedTokens > 0 {
			res.UnpricedModels = append(res.UnpricedModels, m.Key)
		}
	}
	return res, nil
}

type owned struct {
	use
	log *entry
}

// onceEach is every reply of the history once. A reply that stands in several logs belongs to the first by key, which
// puts a session before its own subagents and before a copy whose name is no session id.
func onceEach(doc ledgerFile) []owned {
	keys := make([]string, 0, len(doc.Logs))
	rows := 0
	for key, e := range doc.Logs {
		keys = append(keys, key)
		rows += len(e.Rows)
	}
	unnamed := func(key string) bool { return strings.Contains(key, ":/") } // a whole path: no session id in it
	sort.Slice(keys, func(i, j int) bool {
		if a, b := unnamed(keys[i]), unnamed(keys[j]); a != b {
			return b
		}
		return keys[i] < keys[j]
	})
	all, at := make([]owned, 0, rows), make(map[uint64]int, rows)
	for _, key := range keys {
		e := doc.Logs[key]
		for _, u := range e.uses() {
			if i, seen := at[u.ID]; seen {
				all[i].use = merge(all[i].use, u)
				continue
			}
			at[u.ID] = len(all)
			all = append(all, owned{u, &e})
		}
	}
	return all
}

// addArchived counts the logs Clean moved to the Trash before a scan had read them. Their archive record has tokens but
// no times, so each is counted on the day it began.
func (res *QueryResult) addArchived(dataDir string, doc ledgerFile, without []usage.CLI, days map[string]*tally, since func(string), add func(entry, string, use)) {
	archived, err := usage.ArchivedUses(dataDir)
	if err != nil {
		res.Problems = append(res.Problems, usage.ArchiveProblem)
		return
	}
	seen, broken := map[string]bool{}, false
	for _, a := range archived {
		key := logKey(a.CLI, a.Path)
		if _, known := doc.Logs[key]; known || seen[key] || slices.Contains(without, a.CLI) {
			continue
		}
		seen[key] = true
		if !saneArchive(a.Tokens) {
			broken = true
			continue
		}
		start, err := time.Parse(dayLayout, a.First)
		counted := false
		for _, m := range a.Tokens {
			b := use{Model: m.Model, Usage: pricing.Usage{Input: m.Input, Output: m.Output, CacheWrite: m.CacheWrite, CacheWriteLong: m.CacheWriteLong, CacheRead: m.CacheRead}}
			switch {
			case tokensOf(b.Usage) == 0:
			case err != nil:
				res.UndatedTokens += tokensOf(b.Usage)
			default:
				b.At = float64(start.UnixMilli())
				since(a.First)
				if days[a.First] != nil {
					add(entry{CLI: a.CLI, Session: a.Session}, a.First, b)
					counted = true
				}
			}
		}
		if counted {
			res.DatedByStart++
		}
	}
	if broken {
		res.Problems = append(res.Problems, "A log Clean moved to the Trash has an impossible token count, so it is not counted.")
	}
}

func saneArchive(models []usage.ModelTokens) bool {
	for _, m := range models {
		for _, n := range []float64{m.Input, m.Output, m.CacheWrite, m.CacheWriteLong, m.CacheRead} {
			if n < 0 || n > maxCount {
				return false
			}
		}
	}
	return true
}

func (s *Service) lastScan(doc ledgerFile, found bool) float64 {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !found {
		return 0
	}
	return math.Max(doc.ScannedAt, s.scannedAt)
}

func named(name string) *tally {
	t := newTally()
	t.name = &name
	return t
}

func projectOf(e entry) (key string, name, path *string) {
	if e.Project == nil {
		return "", nil, nil
	}
	if e.Project.Path == "" {
		return e.Project.Name, &e.Project.Name, nil
	}
	return e.Project.Path, &e.Project.Name, &e.Project.Path
}

func ranked(all map[string]*tally, prices pricing.Table) []Row {
	rows := make([]Row, 0, len(all))
	for key, t := range all {
		rows = append(rows, t.row(key, prices))
	}
	usd := func(r Row) float64 {
		if r.USD == nil {
			return -1
		}
		return *r.USD
	}
	sort.Slice(rows, func(i, j int) bool {
		a, b := rows[i], rows[j]
		if usd(a) != usd(b) {
			return usd(a) > usd(b)
		}
		if a.Tokens != b.Tokens {
			return a.Tokens > b.Tokens
		}
		return a.Key < b.Key
	})
	return rows
}
