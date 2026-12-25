// Package roots finds the folders of the CLIs Winch reads and Winch's own data folder, and refuses
// any of them under the real home when SPACEVIBE_TEST=1 (AC3).
// Ported from the retired Swift core's Roots.swift and FileEdit.refuseRealHomeUnderTest
// (Node inventory roots(), git b58269d).
package roots

import (
	"fmt"
	"path/filepath"

	"winch.spacevibe.dev/core/internal/config"
	"winch.spacevibe.dev/core/internal/identity"
)

// CLIRoots are the folders of one CLI that Winch reads.
type CLIRoots struct {
	Root   string
	Skills string
	Agents string
	// HookFile is Claude Code's settings.json, Codex's hooks.json.
	HookFile string
	// Logs holds the session logs: Claude projects/, Codex sessions/.
	Logs string
}

// Roots is where the config, the logs and Winch's own data live.
type Roots struct {
	// Home is the home folder the others are under when nothing overrides them.
	Home   string
	Claude CLIRoots
	Codex  CLIRoots
	// Data is Winch's own data: journal, trash, caches.
	Data string
	// ClaudeState is Claude Code's global state file: .claude.json in CLAUDE_CONFIG_DIR when that is
	// set, otherwise in HOME beside .claude. Limits reads its usage cache and nothing else from it.
	ClaudeState string
	// Gemini is Gemini CLI's folder. Only whether it exists is checked.
	Gemini string
	// AgentsSkills is $HOME/.agents/skills, the skills folder several CLIs share. Codex reads it beside
	// $CODEX_HOME/skills (codex-cli 0.170.0, plan RB-T0a); Claude Code does not. Inventory reads it as a second
	// Codex skills folder. The per-CLI and batch removals (loadout.removeFrom, loadout.removeMany) remove from it; no
	// copy ever goes into it (docs/internals/inventory.md#readers-map).
	AgentsSkills string
	// Trash is where Clean moves logs and caches (clean.move, CL-R5): $HOME/.Trash, the macOS Trash of the home
	// volume. Under SPACEVIBE_TEST=1 it is <data>/test-trash instead, never a folder derived from HOME, so no test can
	// reach the real Trash even when HOME is left unset (docs/internals/clean.md, "Rules that are easy to get wrong").
	Trash string
}

// TestTrashName is the folder inside the data folder that stands in for the macOS Trash under SPACEVIBE_TEST=1.
const TestTrashName = "test-trash"

// UnderRealHomeError means SPACEVIBE_TEST=1 and a root sits under the real home.
type UnderRealHomeError struct {
	// Label is claude, codex, winch, "claude state", gemini, "agents skills" or trash.
	Label string
	// Path is the offending root, as configured.
	Path string
}

func (e *UnderRealHomeError) Error() string {
	return fmt.Sprintf("%s=1: the %s root %s is under the real home. Point HOME, CLAUDE_CONFIG_DIR, CODEX_HOME and %s at a temporary folder.",
		envTest, e.Label, e.Path, envHome)
}

const (
	envTest = identity.EnvPrefix + "TEST"
	envHome = identity.EnvPrefix + "HOME"
)

// Resolve derives every root from cfg. An empty value counts as unset; HOME falls back to realHome.
// realHome is the account's real home folder from RealHome; tests pass a stand-in.
// With cfg.Test set it returns *UnderRealHomeError when a root, or the real path behind it, is
// under realHome.
func Resolve(cfg config.Config, realHome string) (Roots, error) {
	home := orDefault(cfg.UserHome, realHome)
	claudeRoot := orDefault(cfg.ClaudeConfigDir, filepath.Join(home, ".claude"))
	codexRoot := orDefault(cfg.CodexHome, filepath.Join(home, ".codex"))
	dataRoot := orDefault(cfg.Home, filepath.Join(home, identity.DataDir))
	claudeState := filepath.Join(orDefault(cfg.ClaudeConfigDir, home), ".claude.json")
	geminiRoot := filepath.Join(home, ".gemini")
	agentsSkills := filepath.Join(home, ".agents", "skills")
	trash := filepath.Join(home, ".Trash")
	if cfg.Test {
		trash = filepath.Join(dataRoot, TestTrashName)
		err := assertNotUnderRealHome(realHome, []labelled{
			{"claude", claudeRoot}, {"codex", codexRoot}, {"winch", dataRoot},
			{"claude state", claudeState}, {"gemini", geminiRoot}, {"agents skills", agentsSkills}, {"trash", trash},
		})
		if err != nil {
			return Roots{}, err
		}
	}
	cli := func(root, hookFile, logs string) CLIRoots {
		return CLIRoots{
			Root:     root,
			Skills:   filepath.Join(root, "skills"),
			Agents:   filepath.Join(root, "agents"),
			HookFile: filepath.Join(root, hookFile),
			Logs:     filepath.Join(root, logs),
		}
	}
	return Roots{
		Home:         home,
		Claude:       cli(claudeRoot, "settings.json", "projects"),
		Codex:        cli(codexRoot, "hooks.json", "sessions"),
		Data:         dataRoot,
		ClaudeState:  claudeState,
		Gemini:       geminiRoot,
		AgentsSkills: agentsSkills,
		Trash:        trash,
	}, nil
}

func orDefault(value, fallback string) string {
	if value == "" {
		return fallback
	}
	return value
}
