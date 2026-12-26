package methods

import (
	"context"
	"errors"
	"fmt"

	"winch.spacevibe.dev/core/internal/activity"
	"winch.spacevibe.dev/core/internal/clean"
	"winch.spacevibe.dev/core/internal/cliregistry"
	"winch.spacevibe.dev/core/internal/coreerr"
	"winch.spacevibe.dev/core/internal/detect"
	"winch.spacevibe.dev/core/internal/findings"
	"winch.spacevibe.dev/core/internal/limits"
	"winch.spacevibe.dev/core/internal/mutate"
	"winch.spacevibe.dev/core/internal/rpc"
)

var errUnavailable = coreerr.NewStatus("The core could not start.", coreerr.StatusInternalFailure)

// none is the params of a method that takes none: any member is refused.
type none struct{}

// typed decodes params strictly into P and calls fn. Failures that are not safe to forward are logged by type.
func typed[P, R any](s *Services, name string, fn func(context.Context, P) (R, error)) rpc.Handler {
	return func(ctx context.Context, call rpc.Call) (any, error) {
		var p P
		if err := rpc.DecodeParams(call.Params, &p); err != nil {
			return nil, err
		}
		res, err := fn(ctx, p)
		if err != nil {
			s.noteFailure(name, err)
			return nil, err
		}
		return res, nil
	}
}

// noteFailure logs the type of an error the shell will see as -32603. The text may quote a file.
func (s *Services) noteFailure(name string, err error) {
	var re *rpc.Error
	if _, ok := coreerr.As(err); ok || errors.As(err, &re) || errors.Is(err, context.Canceled) {
		return
	}
	fmt.Fprintf(s.log, "winch: %s failed: %T\n", name, err)
}

// registryResult is the `clis.registry` result: the agents the core reads, and what was found on this Mac of every
// agent Winch is built for.
type registryResult struct {
	CLIs []cliregistry.CLI `json:"clis"`
	// Off is the ids the user turned off; the shell hides them. OffProblem says why the list could not be read.
	Off        []string `json:"off"`
	OffProblem string   `json:"offProblem,omitempty"`
	detect.Result
}

func (s *Services) clisRegistry(context.Context, none) (registryResult, error) {
	off, problem := s.cliSwitch.Off()
	return registryResult{CLIs: cliregistry.All(), Off: off, OffProblem: problem, Result: detect.Read(s.cfg, s.roots)}, nil
}

func (s *Services) buildHandlers() map[string]rpc.Handler {
	return map[string]rpc.Handler{
		"clis.registry":           typed(s, "clis.registry", s.clisRegistry),
		"clis.setOn":              typed(s, "clis.setOn", s.cliSwitch.SetOn),
		"inventory.read":          typed(s, "inventory.read", s.inventoryRead),
		"usage.scan":              s.usageScan,
		"loadout.rows":            typed(s, "loadout.rows", s.loadoutRows),
		"activity.read":           typed(s, "activity.read", func(ctx context.Context, _ none) (activity.Report, error) { return s.activity.Read(ctx) }),
		"activity.subscribe":      s.activitySubscribe,
		"activity.unsubscribe":    typed(s, "activity.unsubscribe", s.activityUnsubscribe),
		"activity.stop":           typed(s, "activity.stop", s.activityStop),
		"activity.command":        typed(s, "activity.command", s.activityCommand),
		"loadout.copyToOther":     typed(s, "loadout.copyToOther", s.mutate.CopyToOther),
		"loadout.removeItem":      typed(s, "loadout.removeItem", s.mutate.RemoveItem),
		"loadout.removeDeadHooks": typed(s, "loadout.removeDeadHooks", s.mutate.RemoveDeadHooks),
		"loadout.copyTo":          typed(s, "loadout.copyTo", s.mutate.CopyTo),
		"loadout.removeFrom":      typed(s, "loadout.removeFrom", s.mutate.RemoveFrom),
		"loadout.removeMany":      typed(s, "loadout.removeMany", s.mutate.RemoveMany),
		"journal.undo":            typed(s, "journal.undo", s.mutate.Undo),
		"journal.history":         typed(s, "journal.history", func(ctx context.Context, _ none) (mutate.HistoryResult, error) { return s.mutate.History(ctx) }),
		"rules.snapshot":          typed(s, "rules.snapshot", s.rules.Snapshot),
		"rules.preview":           typed(s, "rules.preview", s.rules.Preview),
		"rules.setCapability":     typed(s, "rules.setCapability", s.rules.SetCapability),
		"rules.add":               typed(s, "rules.add", s.rules.Add),
		"rules.remove":            typed(s, "rules.remove", s.rules.Remove),
		"rules.changeVerdict":     typed(s, "rules.changeVerdict", s.rules.ChangeVerdict),
		"rules.changeVerdicts":    typed(s, "rules.changeVerdicts", s.rules.ChangeVerdicts),
		"rules.removeMany":        typed(s, "rules.removeMany", s.rules.RemoveMany),
		"rules.check":             typed(s, "rules.check", s.rules.Check),
		"limits.read":             typed(s, "limits.read", s.limitsRead),
		"tokens.scan":             s.tokensScan,
		"tokens.query":            typed(s, "tokens.query", s.tokens.Query),
		"findings.kept":           typed(s, "findings.kept", func(ctx context.Context, _ none) (findings.KeptResult, error) { return s.findings.Kept(ctx) }),
		"findings.keep":           typed(s, "findings.keep", s.findings.Keep),
		"findings.unkeep":         typed(s, "findings.unkeep", s.findings.Unkeep),
		"clean.scan":              typed(s, "clean.scan", func(ctx context.Context, _ none) (clean.ScanResult, error) { return s.clean.Scan(ctx) }),
		"clean.move":              s.cleanMove,
		"clean.putBack":           typed(s, "clean.putBack", func(ctx context.Context, _ none) (mutate.PutBackResult, error) { return s.clean.PutBack(ctx) }),
		"mcp.rows":                typed(s, "mcp.rows", s.mcpRows),
		"mcp.copy":                typed(s, "mcp.copy", s.mutate.MCPCopy),
		"mcp.remove":              typed(s, "mcp.remove", s.mutate.MCPRemove),
		"mcp.setEnabled":          typed(s, "mcp.setEnabled", s.mutate.MCPSetEnabled),
	}
}

func (s *Services) limitsRead(ctx context.Context, _ none) (limits.Result, error) {
	return limits.Read(ctx, s.cfg, s.roots, s.now())
}

// StopParams is the params of activity.stop: the session by CLI and id, never by pid (S-R4).
type StopParams struct {
	CLI activity.CLI `json:"cli"`
	ID  string       `json:"id"`
}

func (s *Services) activityStop(ctx context.Context, p StopParams) (activity.StopResult, error) {
	if p.CLI != activity.CLIClaude && p.CLI != activity.CLICodex {
		return activity.StopResult{}, coreerr.New("cli must be claude or codex.")
	}
	if p.ID == "" {
		return activity.StopResult{}, coreerr.New("A session id is required.")
	}
	return s.activity.Stop(ctx, p.CLI, p.ID)
}

// CommandParams is the params of activity.command: one row of the failure list.
type CommandParams struct {
	CLI  activity.CLI         `json:"cli"`
	Kind activity.FailureKind `json:"kind"`
	Key  string               `json:"key"`
}

func (s *Services) activityCommand(ctx context.Context, p CommandParams) (activity.CommandText, error) {
	if p.CLI != activity.CLIClaude && p.CLI != activity.CLICodex {
		return activity.CommandText{}, coreerr.New("cli must be claude or codex.")
	}
	if p.Kind != activity.KindCommand && p.Kind != activity.KindHook {
		return activity.CommandText{}, coreerr.New("kind must be command or hook.")
	}
	return s.activity.Command(ctx, p.CLI, p.Kind, p.Key)
}
