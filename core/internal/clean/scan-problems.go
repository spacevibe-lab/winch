package clean

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"winch.spacevibe.dev/core/internal/roots"
)

// unread is one sentence per folder of the CLI whose files the scan could not count, so that a folder nobody could read
// never looks like an empty one. It only reads, and changes nothing about what a move may take.
func unread(ctx context.Context, cli string, r roots.CLIRoots, logState string) ([]string, error) {
	var folders, out []string
	if logState == LogsMeasured {
		folders = append(folders, r.Logs)
	}
	for _, c := range allowlist {
		if c.CLI == cli {
			folders = append(folders, filepath.Join(r.Root, c.Rel))
		}
	}
	for _, folder := range folders {
		if info, err := os.Lstat(folder); err == nil && info.Mode()&fs.ModeSymlink != 0 {
			out = append(out, folder+" is a link to another place, so Winch does not count or move its files.")
			continue
		}
		err := filepath.WalkDir(folder, func(path string, d fs.DirEntry, err error) error {
			if cerr := ctx.Err(); cerr != nil {
				return cerr
			}
			if err == nil {
				return nil
			}
			if !errors.Is(err, fs.ErrNotExist) {
				out = append(out, path+" could not be read, so its files are not counted here.")
			}
			if d != nil && d.IsDir() {
				return fs.SkipDir
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}
