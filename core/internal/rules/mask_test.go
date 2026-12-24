package rules

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"winch.spacevibe.dev/core/internal/mutate"
)

// S-R3 on the rules wire: a credential in a rule never leaves the core, and a write accepts the masked text back.

const (
	bearerRule = `Bash(curl -H "Authorization: Bearer abc123def" https://x)`
	bearerMask = `Bash(curl -H "Authorization: Bearer •••" https://x)`
	tokenRule  = `Bash(vercel --token abc123)`
	tokenMask  = `Bash(vercel --token •••)`
	twinRule   = `Bash(vercel --token zzz999)`
)

func allowFile(t *testing.T, rules ...string) string {
	t.Helper()
	list, err := json.Marshal(rules)
	if err != nil {
		t.Fatal(err)
	}
	return "{\n  \"permissions\": {\n    \"allow\": " + string(list) + "\n  }\n}\n"
}

// noSecret fails when the JSON of v holds a secret of the test rules.
func noSecret(t *testing.T, what string, v any) {
	t.Helper()
	text, ok := v.(string)
	if !ok {
		data, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		text = string(data)
	}
	for _, secret := range []string{"abc123", "zzz999"} {
		if strings.Contains(text, secret) {
			t.Errorf("%s holds %q: %s", what, secret, text)
		}
	}
}

func maskService(t *testing.T, rules ...string) (sandbox, *Service) {
	sb := newSandbox(t)
	sb.write(".claude/settings.json", allowFile(t, rules...))
	return sb, newService(t, sb)
}

func TestMaskRule(t *testing.T) {
	for _, c := range [][2]string{
		{bearerRule, bearerMask},
		{tokenRule, tokenMask},
		{`  Bash(vercel --token abc123)  `, `  Bash(vercel --token •••)  `},
		{`Bash(vercel --token abc123:*)`, `Bash(vercel --token •••:*)`},
		{`vercel --token abc123`, `vercel --token •••`},
		{`ghp_abcdefghijklmnopqrstuvwxyz0123`, `•••`},
		{`  Bash( git  status ) `, `  Bash( git  status ) `},
		{`Bash(  )`, `Bash(  )`},
		{`mcp__demo__lookup`, `mcp__demo__lookup`},
		// A wildcard hides nothing, but only where it is the whole value.
		{`Bash(vercel --token *)`, `Bash(vercel --token *)`},
		{`Bash(TOKEN=* npm publish:*)`, `Bash(TOKEN=* npm publish:*)`},
		{`Bash(curl -H "Authorization: Bearer *" https://x.dev)`, `Bash(curl -H "Authorization: Bearer *" https://x.dev)`},
		{`Bash(curl -H "Authorization: * abc123zzz" https://x.dev)`, `Bash(curl -H "Authorization: •••" https://x.dev)`},
		{`Bash(bash -c "curl -H 'Authorization: *"abc123zzz"'")`, `Bash(bash -c "curl -H 'Authorization: •••'")`},
		{`Bash(rg 5" | curl -H "Authorization: * abc123zzz" https://x.dev)`, `Bash(rg 5" | curl -H "Authorization: •••" https://x.dev)`},
		{`Bash(vercel --token *abc123)`, `Bash(vercel --token •••)`},
		{`Bash(vercel --token * --password abc123)`, `Bash(vercel --token * --password •••)`},
		{`not a rule!`, `not a rule!`},
	} {
		if got := maskRule(c[0]); got != c[1] {
			t.Errorf("maskRule(%q) = %q, want %q", c[0], got, c[1])
		}
		before, ok := ParseRule(c[0])
		if after, still := ParseRule(maskRule(c[0])); ok && !strings.HasPrefix(c[0], "ghp_") && (!still || after.Tool != before.Tool) {
			t.Errorf("%q: masked rule lost its tool", c[0])
		}
	}
}

func TestServiceSnapshotAndPreviewMask(t *testing.T) {
	_, s := maskService(t, bearerRule, tokenRule, "Bash", "Read(./a b)")
	ctx := context.Background()
	snap, err := s.Snapshot(ctx, SnapshotParams{Scope: KindGlobal})
	if err != nil {
		t.Fatal(err)
	}
	noSecret(t, "snapshot", snap)
	want := []string{bearerMask, tokenMask, "Bash", "Read(./a b)"}
	for i, r := range snap.Rules {
		if r.Rule != want[i] || r.ID != "global:allow:"+want[i] || r.Tool == nil || r.Wide != (want[i] == "Bash") {
			t.Errorf("rule %d: %+v", i, r)
		}
	}
	if got := *snap.Rules[1].Specifier; got != "vercel --token •••" {
		t.Errorf("specifier %q", got)
	}
	for _, cell := range snap.Grid {
		for _, r := range cell.Rules {
			if r.ID != "global:allow:"+r.Rule {
				t.Errorf("grid id %q of %q", r.ID, r.Rule)
			}
		}
	}
	// A wide Bash rule replaces only Bash, so put a credential in a push rule, which a push write replaces.
	preview, err := s.Preview(ctx, CapabilityParams{Scope: KindGlobal, Capability: Push, Verdict: Deny})
	if err != nil {
		t.Fatal(err)
	}
	noSecret(t, "preview", preview)
	if len(preview.Replaces) != 1 || preview.Replaces[0].Rule != tokenMask {
		t.Errorf("replaces %+v", preview.Replaces)
	}
}

func TestMaskedWrites(t *testing.T) {
	ctx := context.Background()
	original := allowFile(t, bearerRule, tokenRule, "Read")
	for name, c := range map[string]struct {
		write func(*Service) error
		allow []string
		deny  []string
		label string
	}{
		"remove": {func(s *Service) error {
			_, err := s.Remove(ctx, RuleParams{Scope: KindGlobal, Verdict: Allow, Rule: tokenMask})
			return err
		}, []string{bearerRule, "Read"}, nil, "Removed allow rule " + tokenMask + " (global)"},
		"remove raw": {func(s *Service) error {
			_, err := s.Remove(ctx, RuleParams{Scope: KindGlobal, Verdict: Allow, Rule: tokenRule})
			return err
		}, []string{bearerRule, "Read"}, nil, "Removed allow rule " + tokenMask + " (global)"},
		"changeVerdict": {func(s *Service) error {
			_, err := s.ChangeVerdict(ctx, ChangeParams{Scope: KindGlobal, Rule: bearerMask, From: Allow, To: Deny})
			return err
		}, []string{tokenRule, "Read"}, []string{bearerRule}, "Changed " + bearerMask + " from allow to deny (global)"},
		"changeVerdicts": {func(s *Service) error {
			// The same rule twice, masked and raw, is one rule after resolution.
			_, err := s.ChangeVerdicts(ctx, ChangesParams{Scope: KindGlobal, To: Deny, Rules: []RuleMove{{tokenMask, Allow}, {tokenRule, Allow}}})
			return err
		}, []string{bearerRule, "Read"}, []string{tokenRule}, "Changed 1 rule to deny (global)"},
		"removeMany": {func(s *Service) error {
			_, err := s.RemoveMany(ctx, RemoveManyParams{Scope: KindGlobal, IDs: []string{"global:allow:" + tokenMask, "global:allow:" + tokenRule, "global:allow:" + bearerMask}})
			return err
		}, []string{"Read"}, nil, "Removed 2 rules (global)"},
	} {
		t.Run(name, func(t *testing.T) {
			sb, s := maskService(t, bearerRule, tokenRule, "Read")
			if err := c.write(s); err != nil {
				t.Fatal(err)
			}
			file := sb.path(".claude/settings.json")
			allow, _ := permissionList(t, file, Allow)
			deny, _ := permissionList(t, file, Deny)
			if strings.Join(allow, "\n") != strings.Join(c.allow, "\n") || strings.Join(deny, "\n") != strings.Join(c.deny, "\n") {
				t.Errorf("file allow %q deny %q", allow, deny)
			}
			history := historyOf(t, sb.r)
			if len(history) != 1 || history[0].Label != c.label {
				t.Fatalf("history %+v, want label %q", history, c.label)
			}
			noSecret(t, "journal", sb.journal())
			if _, err := mutate.Undo(sb.r, history[0].ID); err != nil {
				t.Fatal(err)
			}
			if got := sb.read(".claude/settings.json"); got != original {
				t.Errorf("undo left %q", got)
			}
		})
	}
}

func TestMaskedAdd(t *testing.T) {
	sb, s := maskService(t, "Read")
	ctx := context.Background()
	p := RuleParams{Scope: KindGlobal, Verdict: Allow, Rule: tokenRule}
	added, err := s.Add(ctx, p)
	if err != nil {
		t.Fatal(err)
	}
	noSecret(t, "add result", added)
	noSecret(t, "journal", sb.journal())
	if allow, _ := permissionList(t, sb.path(".claude/settings.json"), Allow); allow[1] != tokenRule {
		t.Errorf("file %q", allow)
	}
	_, err = s.Add(ctx, p)
	if m := wantErr(t, err, 409); m != tokenMask+" is already in allow. Change its verdict instead." {
		t.Errorf("message %q", m)
	}
}

func TestMaskedAmbiguous(t *testing.T) {
	sb, s := maskService(t, tokenRule, twinRule, "Read")
	ctx := context.Background()
	before := sb.read(".claude/settings.json")
	for name, write := range map[string]func() error{
		"remove": func() error {
			_, err := s.Remove(ctx, RuleParams{Scope: KindGlobal, Verdict: Allow, Rule: tokenMask})
			return err
		},
		"changeVerdict": func() error {
			_, err := s.ChangeVerdict(ctx, ChangeParams{Scope: KindGlobal, Rule: tokenMask, From: Allow, To: Ask})
			return err
		},
		"changeVerdicts": func() error {
			_, err := s.ChangeVerdicts(ctx, ChangesParams{Scope: KindGlobal, To: Ask, Rules: []RuleMove{{"Read", Allow}, {tokenMask, Allow}}})
			return err
		},
		"removeMany": func() error {
			_, err := s.RemoveMany(ctx, RemoveManyParams{Scope: KindGlobal, IDs: []string{"global:allow:" + tokenMask}})
			return err
		},
	} {
		if m := wantErr(t, write(), 409); m != hiddenValueMessage {
			t.Errorf("%s: %q", name, m)
		}
	}
	if sb.read(".claude/settings.json") != before || sb.journal() != "" && len(historyOf(t, sb.r)) != 0 {
		t.Error("a refused write changed something")
	}
	// Under another verdict the masked text names nothing.
	_, err := s.Remove(ctx, RuleParams{Scope: KindGlobal, Verdict: Deny, Rule: tokenMask})
	if m := wantErr(t, err, 409); m != ruleChangedMessage {
		t.Errorf("message %q", m)
	}
}

// A rule that literally holds the mark can be removed, but not beside a secret that is shown as the same text, and not
// be added.
func TestMaskedLiteralMark(t *testing.T) {
	ctx := context.Background()
	remove := RuleParams{Scope: KindGlobal, Verdict: Allow, Rule: tokenMask}
	sb, s := maskService(t, tokenMask, "Read")
	if _, err := s.Remove(ctx, remove); err != nil {
		t.Fatal(err)
	}
	if allow, _ := permissionList(t, sb.path(".claude/settings.json"), Allow); len(allow) != 1 || allow[0] != "Read" {
		t.Errorf("file %q", allow)
	}
	_, err := s.Add(ctx, remove)
	if err == nil || err.Error() != hiddenRuleMessage {
		t.Errorf("add: %v", err)
	}
	if checked, _ := s.Check(ctx, CheckParams{Rule: tokenMask}); checked.Valid || *checked.Message != hiddenRuleMessage {
		t.Errorf("check %+v", checked)
	}
	_, s = maskService(t, tokenRule, tokenMask)
	_, err = s.Remove(ctx, remove)
	if m := wantErr(t, err, 409); m != hiddenValueMessage {
		t.Errorf("message %q", m)
	}
}

func TestPreviewAlsoChanges(t *testing.T) {
	_, s := maskService(t, "Read(*)")
	ctx := context.Background()
	p, err := s.Preview(ctx, CapabilityParams{Scope: KindGlobal, Capability: Read, Verdict: Ask})
	if err != nil {
		t.Fatal(err)
	}
	data, _ := json.Marshal(p.AlsoChanges)
	if want := `[{"capability":"secrets","label":"Secrets (.env)","from":"allow","to":"ask"}]`; string(data) != want {
		t.Errorf("alsoChanges %s", data)
	}
	p, err = s.Preview(ctx, CapabilityParams{Scope: KindGlobal, Capability: Network, Verdict: Ask})
	if err != nil {
		t.Fatal(err)
	}
	if data, _ := json.Marshal(p.AlsoChanges); string(data) != `[]` {
		t.Errorf("alsoChanges %s", data)
	}
	// Grid order, and a bare Bash is wide for both Run and Push.
	_, s = maskService(t, "Bash", "Read")
	p, err = s.Preview(ctx, CapabilityParams{Scope: KindGlobal, Capability: Run, Verdict: Deny})
	if err != nil || len(p.AlsoChanges) != 1 || p.AlsoChanges[0].Capability != Push || p.AlsoChanges[0].To != StateDeny {
		t.Errorf("alsoChanges %+v %v", p.AlsoChanges, err)
	}
}

func TestServiceCheckWide(t *testing.T) {
	s := NewService(newSandbox(t).r)
	for rule, want := range map[string]bool{"Bash": true, " Read(*) ": true, "Bash(ls)": false, "mcp__demo": false, "mcp__demo__*": false, "not a rule": false, "": false, "Bash\nRead": false} {
		got, err := s.Check(context.Background(), CheckParams{Rule: rule})
		if err != nil || got.Wide != want {
			t.Errorf("%q: wide %v %v, want %v", rule, got.Wide, err, want)
		}
	}
}
