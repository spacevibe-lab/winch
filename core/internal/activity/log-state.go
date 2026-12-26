package activity

import (
	"winch.spacevibe.dev/core/internal/logs"
	"winch.spacevibe.dev/core/internal/textjs"
)

type failureEvent struct {
	id     string
	key    string
	cmd    string
	at     float64
	exit   int
	reason string
	// full is the command as the log holds it, for activity.command; "" when it is over maxCommandBytes or no
	// shell command (scriptOf).
	full string
}

type hookEvent struct {
	id      string
	event   string
	command string
	at      float64
	exit    *int
	reason  string
}

type editEvent struct {
	id   string
	path string
	at   float64
}

type pendingCall struct {
	name   string
	target string
	at     float64
	track  bool
}

type pendingEdit struct {
	paths []string
	at    float64
}

type codexTokens struct{ input, output, cacheRead float64 }

// logState is the folded state of one session log. A pointer on purpose: logs reach hundreds of MB.
type logState struct {
	// onUsage, when set, gets each addition to metrics with the id of its message ("" when it has none) and the time of its
	// record (0 when it has none).
	onUsage func(model, id string, at float64, added usage)
	// tokensOnly is for a whole log read for its tokens: only the lines that can change metrics, the model, cwd,
	// worktreeOriginal or the fork's copy are parsed, and nothing else of the state is right.
	tokensOnly       bool
	cli              CLI
	invalid          int
	cwd              string
	cwdSet           bool
	startedAt        float64
	startedAtSet     bool
	parent           bool
	worktreeOriginal string
	customTitle      string
	aiTitle          string
	firstPrompt      string
	model            string
	metrics          textjs.OrderedMap[usage]
	claudeUsageSeen  map[string]usage
	codexTotalsSeen  map[string]bool
	cumulative       *codexTokens
	// forkCopy is Codex only: it tells which lines a fork copied from its parent (foldCodexCopied).
	forkCopy logs.CodexForkCopy
	// status is Codex only: "busy" after task_started, "idle" after task_complete or turn_aborted.
	status        string
	pending       textjs.OrderedMap[pendingCall]
	questions     map[string]bool
	bash          map[string]string
	editsPending  map[string]pendingEdit
	failures      []failureEvent
	hookFailures  []hookEvent
	passes        map[string][]float64
	edits         []editEvent
	legacyEdits   []editEvent
	sawFileChange bool
}

func newLogState(cli CLI) *logState {
	return &logState{
		cli: cli, model: "unknown", claudeUsageSeen: map[string]usage{}, codexTotalsSeen: map[string]bool{},
		questions: map[string]bool{}, bash: map[string]string{}, editsPending: map[string]pendingEdit{}, passes: map[string][]float64{},
	}
}

func (st *logState) clearQuestions() { clear(st.questions) }
