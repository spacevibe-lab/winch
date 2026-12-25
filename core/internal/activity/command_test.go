package activity

import (
	"context"
	"strings"
	"testing"
	"time"

	"winch.spacevibe.dev/core/internal/hashes"
	"winch.spacevibe.dev/core/internal/ojson"
)

func commandService(t *testing.T, claude, codex []obj) *Service {
	t.Helper()
	sb := newSandbox(t)
	if claude != nil {
		sb.claudeLog("/work/app", activitySid(1), claude, 1000)
	}
	if codex != nil {
		sb.codexLog(activityUUID(2), codex, 1000)
	}
	return NewService(sb.roots, newFakeProc(nil, nil, nil), DefaultOptions(), func() time.Time { return activityNow })
}

// The answer is the last failed run as the log holds it, also on an engine that has read nothing yet.
func TestCommandIsTheWholeLastRun(t *testing.T) {
	m := activityMinutes
	tail := strings.Repeat(" --flag", 80) // over the 400 characters the key is made from
	first, last := "cd /work/one && run-it \\\n  --all"+tail+" one", "cd /work/two && run-it \\\n  --all"+tail+" two"
	c := claudeRecords{cwd: "/work/app", session: activitySid(1)}
	const hook = "TOKEN=hookpw123 sh /h/check.sh"
	s := commandService(t, []obj{
		c.tool("c1", "Bash", obj{"command": first}, m(30)), c.result("c1", "Exit code 1\nboom", true, m(29)),
		c.tool("c2", "Bash", obj{"command": last}, m(20)), c.result("c2", "Exit code 1\nboom", true, m(19)),
		c.hookFail(1, "Stop", hook, m(10)),
	}, nil)
	key := hashes.Sha(normalizeCommand(last))
	eq(t, "one key", hashes.Sha(normalizeCommand(first)), key)
	got, err := s.Command(context.Background(), CLIClaude, KindCommand, key)
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "command", got, CommandText{Command: last})
	got, err = s.Command(context.Background(), CLIClaude, KindHook, hashes.HookHash("Stop", hook))
	if err != nil {
		t.Fatal(err)
	}
	eq(t, "hook", got, CommandText{Command: "TOKEN=••• sh /h/check.sh", Masked: true})
	for _, miss := range []struct {
		cli  CLI
		kind FailureKind
		key  string
	}{{CLICodex, KindCommand, key}, {CLIClaude, KindHook, key}, {CLIClaude, KindCommand, "gone"}} {
		if _, err := s.Command(context.Background(), miss.cli, miss.kind, miss.key); stopStatusOf(err) != 404 {
			t.Errorf("%+v: %v", miss, err)
		}
	}
}

func TestCommandNeverHoldsWhatTheListHides(t *testing.T) {
	for _, raw := range []string{
		"curl \\\n  -H \"Authorization: Bearer abc123secret\" \\\n  https://api.dev/x",
		"mysql \\\n  -u root \\\n  -pabc123secret app",
		"deploy --password \\\n  abc123secret",
		"deploy --password\n  abc123secret",
		"cat <<'EOF' > .env\nAPI_KEY=abc123secret\nEOF",
		"sshpass \\\r\n -p abc123secret ssh host",
	} {
		got, err := commandText(raw)
		if strings.Contains(got.Command, "abc123secret") {
			t.Errorf("%q leaked: %q", raw, got.Command)
		}
		if err == nil && !got.Masked {
			t.Errorf("%q is not marked as masked", raw)
		}
	}
	// What only the one-line form hides is refused, also when the text hides as many other values.
	for _, raw := range []string{
		"mysql -u root\n -pabc123secret app",
		"set -e\nmysql -uroot -pfirst db && mysql -u root\n -pabc123secret app",
		"mysql -u root\n -pabc123secret app\nredis-cli -a second ping",
	} {
		if got, err := commandText(raw); stopStatusOf(err) != 409 {
			t.Errorf("%q: %+v %v", raw, got, err)
		}
	}
	for _, raw := range []string{"cd /a &&\n\tgit commit -F - <<'EOF'\nfix: it\n\nbody\nEOF\n", "npm ci \\\n  && npm test  \n"} {
		if got, err := commandText(raw); err != nil || got != (CommandText{Command: raw}) {
			t.Errorf("%q: %+v %v", raw, got, err)
		}
	}
}

func TestCommandTooLongIsRefused(t *testing.T) {
	long := "run " + strings.Repeat("x", maxCommandBytes)
	x := codexRecords{}
	s := commandService(t, nil, []obj{x.meta(activityMinutes(9), "/work", nil), x.exec(activityMinutes(8), 1, long, 1, "boom")})
	if _, err := s.Command(context.Background(), CLICodex, KindCommand, hashes.Sha(normalizeCommand(long))); stopStatusOf(err) != 409 {
		t.Errorf("too long: %v", err)
	}
}

func TestScriptOf(t *testing.T) {
	for want, words := range map[string][]string{
		"a && b": {"/bin/zsh", "-lc", "a && b"}, "ls": {"ls"}, "c": {"bash", "-c", "c"},
	} {
		eq(t, "script", scriptOf(jsonStrings(words...)), want)
	}
	for _, words := range [][]string{{}, {"python3", "-c", "print(1)"}, {"grep", "-c", "foo"}, {"bash", "-l", "-c", "x"}, {"git", "push"}} {
		eq(t, strings.Join(words, " "), scriptOf(jsonStrings(words...)), "")
	}
}

func jsonStrings(words ...string) (out []ojson.Value) {
	for _, w := range words {
		out = append(out, ojson.String(w))
	}
	return out
}
