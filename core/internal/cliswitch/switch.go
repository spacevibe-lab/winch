// Package cliswitch stores which CLIs the user turned off: the shell hides such a CLI from every page and every
// comparison (docs/specs/2026-11-19-multi-cli.md, MC3). Only Winch looks at the list: the CLI itself, its files and
// what the core reads of them stay as they are. The list lives in <data>/clis-off.json; every change is one journaled
// file edit, so journal.undo restores it.
package cliswitch

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"syscall"

	"winch.spacevibe.dev/core/internal/cliregistry"
	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/fsx"
	"winch.spacevibe.dev/core/internal/mutate"
	"winch.spacevibe.dev/core/internal/roots"
)

const (
	// OffFile is the list inside the data folder.
	OffFile = "clis-off.json"

	offVersion   = 1
	maxFileBytes = 1 << 16
)

// Messages of the refusals. None quotes the file.
const (
	unknownCLI       = "Winch does not read that agent, so there is nothing to turn off."
	linkSuffix       = " is a link, so Winch left it alone."
	unreadableSuffix = " could not be read as Winch's list of the agents that are turned off, so nothing was changed."
	unreadableOnRead = " could not be read as Winch's list of the agents that are turned off, so every agent shows as on."
)

// validID is the form of a registry id. An id that this version does not know is kept: a newer one wrote it.
var validID = regexp.MustCompile(`^[a-z][a-z0-9-]{0,63}$`)

// offStore is the file: {"version":1,"off":["codex"]}.
type offStore struct {
	Version int      `json:"version"`
	Off     []string `json:"off"`
}

// SetParams is the params of clis.setOn.
type SetParams struct {
	CLI string `json:"cli"`
	On  bool   `json:"on"`
}

// Service holds clis.setOn and the list clis.registry reports.
type Service struct {
	roots roots.Roots
}

// NewService returns a service over the roots; the list is under r.Data.
func NewService(r roots.Roots) *Service { return &Service{roots: r} }

func (s *Service) path() string { return filepath.Join(s.roots.Data, OffFile) }

// Off is the ids that are turned off, never nil. A missing file is an empty list. One that cannot be read as the list
// turns nothing off, and problem says so: no page may stay empty because of a broken file.
func (s *Service) Off() (off []string, problem string) {
	path := s.path()
	if isLink(path) {
		return []string{}, path + unreadableOnRead
	}
	data, err := fsx.ReadRegular(path, maxFileBytes)
	if errors.Is(err, fs.ErrNotExist) || errors.Is(err, syscall.ENOTDIR) {
		return []string{}, ""
	}
	if err == nil {
		off, err = parse(data)
	}
	if err != nil {
		return []string{}, path + unreadableOnRead
	}
	return off, ""
}

// SetOn is clis.setOn. 400 for a CLI the registry does not list, 409 when it already is what was asked (nothing is
// written, no entry), and 409 for a file that cannot be read as the list.
func (s *Service) SetOn(ctx context.Context, p SetParams) (mutate.EntryResult, error) {
	if err := ctx.Err(); err != nil {
		return mutate.EntryResult{}, err
	}
	cli, ok := cliregistry.Lookup(cliregistry.ID(p.CLI))
	if !ok {
		return mutate.EntryResult{}, coreerr.New(unknownCLI)
	}
	word := "off"
	if p.On {
		word = "on"
	}
	already := coreerr.NewStatus(cli.Name+" is already turned "+word+".", coreerr.StatusConflict)
	path := s.path()
	var entry *mutate.Entry
	err := mutate.WithLockContext(ctx, s.roots, func(tx *mutate.Tx) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if isLink(path) {
			return coreerr.NewStatus(path+linkSuffix, coreerr.StatusConflict)
		}
		var err error
		entry, err = tx.Edit(path, "Turned "+word+" "+cli.Name, validText(path), func(current *string) (*string, error) {
			off := []string{}
			if current != nil {
				var err error
				if off, err = parse([]byte(*current)); err != nil {
					return nil, coreerr.NewStatus(path+unreadableSuffix, coreerr.StatusConflict)
				}
			}
			if slices.Contains(off, p.CLI) != p.On {
				return nil, already
			}
			if p.On {
				off = slices.DeleteFunc(off, func(id string) bool { return id == p.CLI })
			} else {
				off = append(off, p.CLI)
			}
			text, err := json.Marshal(offStore{Version: offVersion, Off: off})
			if err != nil {
				return nil, err
			}
			next := string(text) + "\n"
			return &next, nil
		})
		return err
	})
	if err != nil {
		return mutate.EntryResult{}, err
	}
	if entry == nil { // the change always differs; kept for safety, never a silent success
		return mutate.EntryResult{}, already
	}
	return mutate.EntryResult{Entry: entry.Ref()}, nil
}

func isLink(path string) bool {
	info, err := os.Lstat(path)
	return err == nil && info.Mode()&fs.ModeSymlink != 0
}

var errNotTheList = errors.New("not the list of CLIs that are off")

// parse is the list of a file. Any other shape, a newer version included, is an error, so it is never overwritten.
func parse(data []byte) ([]string, error) {
	var store offStore
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&store); err != nil || dec.More() || store.Version != offVersion || store.Off == nil {
		return nil, errNotTheList
	}
	out := make([]string, 0, len(store.Off))
	for _, id := range store.Off {
		if !validID.MatchString(id) {
			return nil, errNotTheList
		}
		if !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out, nil
}

// validText is the check of the bytes read back from the temp file before the rename.
func validText(path string) func(string) error {
	return func(text string) error {
		if _, err := parse([]byte(text)); err != nil {
			return coreerr.NewStatus(path+unreadableSuffix, coreerr.StatusInternalFailure)
		}
		return nil
	}
}
