package redact

import (
	"path"
	"regexp"
	"slices"
	"strings"
)

// Passwords that a program takes in a place of its own: a short flag, a word after the user name, or standard input.
// Here a value is one shell word, so a quoted part, a backslash and a value inside an outer quote belong to it.

const (
	// quoted is a quoted string: one spelled inside an outer quote ('\''x'\'', '"'"'x'"'"', \"x\"), then $'x' and the
	// plain ones.
	quoted = `'\\''[^']*'\\''|'"'"'[^']*'"'"'|\\"(?:[^"\\]|\\[^"])*\\"|\$'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|'[^']*'`
	// bareEnd ends the part of a word outside quotes.
	bareEnd = `\s"'` + "`" + `;|&<>()\\`
	// wordTail carries a word on. A quoted part with white space in it is not taken: that quote more likely closes an
	// outer one (bash -c "mysql -px" && echo "a b").
	wordTail = `(?:\\\S|\\ |[^` + bareEnd + `]|"[^"\s]*"|'[^'\s]*')*`
	// word is a value joined to its flag; ownWord is one after white space, where a leading - is the next flag.
	word    = `(?:` + quoted + `|\\\S|\\ |[^` + bareEnd + `])` + wordTail
	ownWord = `(?:` + quoted + `|\\\S|\\ |[^-` + bareEnd + `])` + wordTail
	// space separates the words of one command; a backslash carries it over the end of a line.
	space = `(?:[ \t]|\\\r?\n)`
	// part is a piece of a command that holds no separator: one inside quotes, as in "https://x.dev/?a=1&b=2", does not
	// end the command. A quote without its pair, as in a cut line, is passed over.
	part = `(?:\\"(?:[^"\\]|\\[^"])*\\"|"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\$\([^()]*\)|\\[\s\S]|>&|&>|[^|;&\n\\])`
	gap  = part + `*?`
)

var (
	command = regexp.MustCompile(`^` + part + `*`)
	// port is what docker and ssh take after the same -p, as in "docker run --name mongo -p 27017:27017 mongo".
	port = regexp.MustCompile(`^["']?(?:(?:[\d.]+:)?\d+(?:-\d+)?:)?\d{2,5}(?:-\d+)?(?:/[a-z]+)?["']?$`)
)

// tool is one program, or several that take a password the same way. Only a text that holds one of the names is tried.
type tool struct {
	names []string
	// program finds the program and args, each from the end of its name, the value in group 1. args are tried again
	// behind each value, unless once is set, and inside the program's own command.
	program *regexp.Regexp
	args    []*regexp.Regexp
	once    bool
	// line is tried on the whole text, wherever the program stands, the value in group 1.
	line []*regexp.Regexp
}

func newTool(names, program string, args ...[]string) tool {
	t := tool{names: strings.Fields(names), program: regexp.MustCompile(`(?:^|[\s/"'(` + "`" + `;|&{=!\\])((?:` + program + `)\b)`)}
	for _, group := range args {
		for _, a := range group {
			t.args = append(t.args, regexp.MustCompile(`^`+a))
		}
	}
	return t
}

// newOnce is a program that takes one password in a fixed place, so what follows the value is not tried again.
func newOnce(names, program string, args ...string) tool {
	t := newTool(names, program, args)
	t.once = true
	return t
}

// afterFlags is a value behind bareFlags. It is optional, so that the match ends at the flags when no value follows,
// and does not go back to take the value of the last flag for it.
func afterFlags(value string) string { return bareFlags + `(?:` + value + `)?` }

func newLine(names string, patterns ...string) tool {
	t := tool{names: strings.Fields(names)}
	for _, p := range patterns {
		t.line = append(t.line, regexp.MustCompile(p))
	}
	return t
}

// joined and spaced are a flag with its value joined to it or after white space. The whole argument can be in quotes.
func joined(flag string) []string {
	return []string{
		gap + space + flag + `(` + word + `)`,
		gap + space + `"` + flag + `(` + inDouble + `)"`,
		gap + space + `'` + flag + `(` + inSingle + `)'`,
	}
}

func spaced(flag string) []string {
	return []string{gap + space + `["']?` + flag + `["']?(?:=|` + space + `+)(` + ownWord + `)`}
}

// login is a flag that takes a user name and a password in one value; the user name stays.
func login(flag, separator string) []string {
	head := gap + space + flag
	return []string{
		head + `"[^"` + separator + `]*` + separator + `(` + inDouble + `)`,
		head + `'[^'` + separator + `]*` + separator + `(` + inSingle + `)`,
		head + `\\"[^"\\` + separator + `]*` + separator + `((?:[^"\\]|\\[^"])+)`,
		head + `'\\''[^'` + separator + `]*` + separator + `([^']+)`,
		gap + space + `["']?` + flag + `(?:"[^"` + separator + `]*"|'[^'` + separator + `]*'|["']?[^\s"'` + separator + `])*` + separator + `(` + word + `)`,
	}
}

const (
	// flagWord is a flag, or its value: it ends where the command does.
	flagEnd  = `=(?:` + quoted + `)|\$\([^()\n]*\)|\\\S|\\ |[^` + bareEnd + `]`
	flagWord = `(?:` + quoted + `|` + flagEnd + `)(?:` + flagEnd + `|"[^"\s]*"|'[^'\s]*')*`
	// ownArgs is the options before a subcommand, each with a value or without one.
	ownArgs = `(?:` + space + `+-(?:\S+|` + flagWord + `)(?:` + space + `+(?:[^-\s]\S*|` + flagWord + `))??)*?`
	// htpasswd takes a number after -C, and the password last: file, user, password, or with -n without the file.
	htOption = `-[ABD-Za-z0-9]*(?:C` + space + `*\d+)?`
	// readsInput is a command that takes a password from standard input. sudo's own options end at the command it runs.
	sudoS      = `(?:[^\s|;&]*/)?sudo(?:\s+(?:-[ugpCDhRrTtU]\s*` + word + `|--[a-z-]+(?:=` + word + `)?|-[a-zA-Z]+|[A-Z_]+=` + word + `))*?\s+(?:-[a-zA-Z]*S[a-zA-Z]*|--stdin)\b`
	readsInput = `(?:` + sudoS + `|` + gap + `(?:\s--(?:[a-z-]*(?:password|passphrase|token|key)-stdin|with-token)|(?:^|[\s/|])chpasswd|\s--passphrase-fd(?:=|\s+)0)\b|(?:sudo\s+)?(?:passwd|cryptsetup)\s)`
	// bareFlags is the options in front of a value; the named ones take a value of their own.
	bareFlags = `(?:` + space + `+--?(?:(?:registry|index|config|address|namespace|method|path|api|location|log-level|ca-cert|client-cert|client-key|format|field|ns|color|log|Source|ConfigFile|userconfig)` + space + `+` + ownWord + `|` + flagWord + `))*`
	// loneWord is a word that is not a name=value pair, nor the 2 of 2>&1.
	loneEnd  = `\s"';|&<>()` + "`"
	loneWord = `(` + quoted + `|(?:[^\d=` + loneEnd + `-][^=` + loneEnd + `]*|\d[^=` + loneEnd + `]+))(?:[` + loneEnd + `]|$)`
	mongo    = `mongo(?:sh|dump|restore|export|import|stat|top|files)?`
)

var tools = func() []tool {
	// sshpass's own options only: what follows them is the command it runs, where -p is often a port.
	sshpass := `(?:` + space + `+(?:-[dfP]` + space + `*` + word + `|-[ev]+))*` + space + `+`
	ssh := newTool("sshpass", `sshpass`, []string{
		sshpass + `-[ev]*p` + space + `*(` + word + `)`, sshpass + `"-p(` + inDouble + `)"`, sshpass + `'-p(` + inSingle + `)'`,
	})
	htpasswd := newTool("htpasswd", `htpasswd`, []string{
		`(?:` + space + `+[^\s-]\S*:\S+)?(?:` + space + `+` + htOption + `)*` + space + `+-[ABD-Za-z0-9]*b[ABD-Za-z0-9]*(?:C` + space + `*\d+)?(?:` + space + `+` + htOption + `)*` +
			`(?:` + space + `+` + ownWord + `){1,2}` + space + `+(` + ownWord + `)`,
	})
	ssh.once, htpasswd.once = true, true
	curl := newTool("curl", `curl`, login(`(?:-[a-zA-Z0-9#]*[uU]`+space+`*|--(?:proxy-)?user(?:=|`+space+`+))`, `:`),
		// A client certificate with its passphrase, a cookie given as text and not as a file, a proxy with a login.
		login(`(?:-E`+space+`*|--(?:proxy-)?cert(?:=|`+space+`+))`, `:`),
		login(`(?:-[sSkLivfgG]*b`+space+`*|--cookie(?:=|`+space+`+))`, `=`),
		[]string{gap + space + `(?:-[sSkLivfgG]*x` + space + `*|--(?:pre)?proxy(?:=|` + space + `+))["']?[^\s"':/@]*:([^\s"'/@]+)@`})
	// Also a password with a separator that nobody quoted, and a line whose quotes do not pair up.
	curl.line = []*regexp.Regexp{regexp.MustCompile(`\bcurl\b[^|;&\n]*?\s(?:-u|--user)(?:=|\s+)["']?[^\s"':]*:([^\s"']+)`)}

	return []tool{
		// mysql -psecret. With a space after it, -p asks for the password and the next word is the database.
		newTool("mysql mariadb mycli", `mysql(?:dump|admin|check|import|show|slap|binlog|sh|pump|_upgrade)?|mycli|mariadb(?:-[a-z]+)?`,
			joined(`-[ABbCcEfGgHiLNnoqrsTtVvwX]*p`)),
		newTool("mysqladmin mariadb-admin", `(?:mysql|mariadb-)admin`, []string{gap + space + `password` + space + `+(` + ownWord + `)`}),
		newTool("mongo cqlsh mycli mysqlsh cypher-shell rabbitmqadmin twine altool supabase", mongo+`|cqlsh|mycli|mysqlsh|cypher-shell|rabbitmqadmin|twine|altool|supabase`, spaced(`-p`)),
		newTool("mongo", mongo, joined(`-p=?`)),
		newTool("poetry", `poetry`+ownArgs+space+`+publish`, spaced(`-p`)),
		newTool("useradd usermod", `useradd|usermod`, spaced(`-p`)),
		ssh,
		newTool("redis valkey", `redis-cli|valkey-cli|redis-benchmark`, spaced(`-a`)),
		newOnce("redis valkey", `(?:redis|valkey)-cli`, `(?:`+space+`+-`+flagWord+`(?:`+space+`+`+flagWord+`)??)*?`+space+`+(?i:auth(?:`+space+`+\S+)??|config`+space+`+set`+space+`+(?:requirepass|masterauth))`+space+`+(`+ownWord+`)`+space+`*(?:[;|&"'\n\\{>)]|$)`),
		newTool("sqlcmd bcp", `sqlcmd|bcp`, joined(`-P`), spaced(`-P`)),
		newTool("ldap", `ldap(?:search|modify|add|delete|whoami|compare|modrdn|passwd|exop)`, joined(`-[cLnvxZ]*w`), spaced(`-[cLnvxZ]*w`)),
		newTool("zip", `zip|unzip|zipcloak`, joined(`-[a-zA-Z0-9]*P`), spaced(`-[a-zA-Z0-9]*P`)),
		newTool("7z", `7zz?|7za|7zr`, joined(`-p`)),
		newTool("rar", `rar|unrar`, joined(`-h?p`)),
		newTool("mosquitto", `mosquitto_(?:pub|sub|rr)`, spaced(`-P`)),
		newTool("plink pscp psftp", `plink|pscp|psftp`, spaced(`-pw`)),
		newTool("ssh-keygen", `ssh-keygen`, joined(`-q?[NP]`), spaced(`-q?[NP]`)),
		newOnce("openssl", `openssl`+space+`+passwd`, `(?:`+space+`+--?(?:(?:salt|in|rand)`+space+`+`+ownWord+`|`+flagWord+`))*(?:`+space+`+(`+ownWord+`))?`),
		newTool("openssl", `openssl`, spaced(`-(?:[kK]|hmac)`), []string{gap + space + `-pass(?:in|out|wd)?` + space + `+["']?pass:(` + word + `)`}),
		// The macOS keychain tool: -p opens a keychain, -k its partition list, -P an imported file, -w is a new item.
		newTool("security", `security`+ownArgs+space+`+(?:unlock|create)-keychain`, joined(`-p`), spaced(`-p`)),
		newTool("security", `security`+ownArgs+space+`+set-keychain-password`, joined(`-[op]`), spaced(`-[op]`)),
		newTool("security", `security`+ownArgs+space+`+set-[a-z-]*partition-list`, joined(`-k`), spaced(`-k`)),
		newTool("security", `security`+ownArgs+space+`+(?:import|export)`, joined(`-P`), spaced(`-P`)),
		newTool("security", `security`+ownArgs+space+`+add-(?:generic|internet)-password`, joined(`-[AU]*w`), spaced(`-[AU]*w`)),
		newTool("login", `(?:docker|podman|nerdctl|buildah|skopeo|crane|oras|helm|oc|az|cf)`+ownArgs+`(?:`+space+`+(?:registry|acr))?`+space+`+login`,
			joined(`-p`), spaced(`-p`)),
		htpasswd,
		curl,
		newOnce("aws", `aws`+ownArgs+space+`+configure`+space+`+set`, `(?:`+space+`+--[\w-]+(?:=|`+space+`+)`+flagWord+`)*`+space+`+\S*(?:secret|token)\S*`+space+`+(`+ownWord+`)`),
		newTool("aws", `aws`+ownArgs+space+`+ssm`+space+`+put-parameter`, []string{
			gap + `SecureString` + gap + space + `--value(?:=|` + space + `+)(` + ownWord + `)`,
			gap + space + `--value(?:=|` + space + `+)(` + ownWord + `)` + gap + `SecureString`,
		}),
		newTool("az", `az`+space+`+keyvault`+space+`+secret`+space+`+set`, spaced(`--value`)),
		newTool("gh", `gh`+space+`+secret`+space+`+set`, joined(`-b`), spaced(`(?:-b|--body)`)),
		newTool("kubectl oc", `(?:kubectl|oc)`+ownArgs+space+`+create`+space+`+secret`, login(`--from-literal(?:=|`+space+`+)`, `=`)),
		newOnce("npm yarn", `(?:p?npm|yarn)`+space+`+(?:config`+space+`+)?set`, afterFlags(space+`+\S*(?:_authToken|_auth|_password|npmAuthToken)`+space+`+(`+ownWord+`)`)),
		newOnce("poetry composer", `(?:poetry|composer)`+space+`+config`, afterFlags(space+`+http-basic\.\S+`+space+`+`+ownWord+space+`+(`+ownWord+`)`),
			afterFlags(space+`+(?:pypi-token|github-oauth|gitlab-token|bearer)\.\S+`+space+`+(`+ownWord+`)`)),
		newTool("dotnet nuget", `(?:dotnet`+space+`+)?nuget`+space+`+(?:push|delete)`, spaced(`-k`)),
		newTool("vercel", `vercel`, spaced(`-t`)),
		newTool("doctl", `doctl`+space+`+auth`+space+`+init`, spaced(`-t`)),
		newOnce("cargo vault ngrok rclone nuget", `cargo`+space+`+login|vault`+space+`+(?:login|operator`+space+`+unseal)|ngrok`+space+`+(?:config`+space+`+add-)?authtoken|rclone`+space+`+obscure|nuget`+space+`+setapikey`,
			afterFlags(space+`+`+loneWord)),
		newOnce("bw", `bw`+space+`+unlock`, `(?:`+space+`+--(?:raw|response|nointeraction|quiet))*`+space+`+`+loneWord),
		newOnce("bw", `bw`+space+`+login`, space+`+[^\s@-]+@\S+`+space+`+`+loneWord),
		// dscl . -passwd /Users/bob [old] new
		newOnce("dscl", `dscl`, gap+space+`-passwd`+space+`+`+ownWord+space+`+(`+ownWord+`)`, gap+space+`-passwd(?:`+space+`+`+ownWord+`){2}`+space+`+(`+ownWord+`)`),
		newTool("vault", `vault`+space+`+kv`+space+`+(?:put|patch)`, []string{gap + space + `["']?[\w.-]+=(` + word + `)`}),
		newOnce("mc", `mc`+space+`+alias`+space+`+set`, afterFlags(`(?:`+space+`+`+ownWord+`){3}`+space+`+(`+ownWord+`)`)),
		newOnce("rabbitmqctl", `rabbitmqctl`+ownArgs+space+`+(?:add_user|change_password|authenticate_user)`, space+`+`+ownWord+space+`+(`+ownWord+`)`),
		newOnce("networksetup", `networksetup`+space+`+-setairportnetwork`, `(?:`+space+`+`+ownWord+`){2}`+space+`+(`+ownWord+`)`),
		newTool("nmcli", `nmcli`, spaced(`password`)),
		newOnce("sqlplus", `sqlplus`, afterFlags(space+`+["']?[^\s"'/@-][^\s"'/@]*/([^\s"'@]+)`)),
		newTool("http xh", `https?|xhs?`, login(`(?:-a`+space+`*|--auth(?:=|`+space+`+))`, `:`),
			[]string{gap + space + `(?:-A|--auth-type)(?:=|` + space + `*)bearer` + gap + space + `(?:-a` + space + `*|--auth(?:=|` + space + `+))(` + ownWord + `)`,
				gap + space + `(?:-a` + space + `*|--auth(?:=|` + space + `+))(` + ownWord + `)` + gap + space + `(?:-A|--auth-type)(?:=|` + space + `*)bearer`}),
		newTool("smbclient rpcclient", `smbclient|rpcclient`, login(`(?:-U`+space+`*|--user(?:=|`+space+`+))`, `%`)),
		newTool("lftp", `lftp`, login(`(?:-u`+space+`*|--user(?:=|`+space+`+))`, `,`)),
		// A variable set by a shell or launchctl without an equals sign.
		newLine("set", `(?:^|[\s;&|"'(])(?:set[ \t]+-[a-zA-Z]*x[a-zA-Z]*|setenv|setx)[ \t]+[A-Z0-9_]*(?:(?:API_KEY|TOKEN|SECRET|PASSWORD)(?:_[A-Z0-9_]+|\d+)|(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|AUTH)S?|PASS|_PWD)[ \t]+(`+ownWord+`)`),
		// A password echoed, or given as a here-string, to a command that reads it from standard input.
		newLine("echo printf yes", `(?:^|[^\w.-])(?:echo|printf|yes)\s+((?:`+quoted+`|\\[\s\S]|[^|;&\n"'\\\s])(?:`+quoted+`|\\[\s\S]|>&|[^|;&\n"'\\])*?)\s*\|&?(?:[^|;&\n]*\|)*?(?:\\?\s)*`+readsInput),
		newLine("<<<", `(?:^|[^\w.-])`+readsInput+gap+`<<<\s*(`+word+`)`),
	}
}()

// wrappers run the command in their arguments. The number is how many words of their own, not counting options and
// their values, can stand in front of it: timeout 5 mysql, docker exec db mysql.
var wrappers = map[string]int{
	"sudo": 0, "doas": 0, "env": 0, "exec": 0, "time": 0, "nohup": 0, "nice": 0, "ionice": 0, "command": 0, "builtin": 0,
	"eval": 0, "xargs": 0, "parallel": 0, "watch": 0, "caffeinate": 0, "arch": 0, "stdbuf": 0, "setsid": 0, "strace": 0,
	"npx": 0, "bunx": 0, "sshpass": 0, "uvx": 0, "xcrun": 0, "timeout": 1, "gtimeout": 1, "flock": 1, "chroot": 1, "uv": 1,
	"poetry": 1, "pnpm": 1, "pipx": 1, "pipenv": 1, "gosu": 1, "su-exec": 1,
	"tini": 0, "dumb-init": 0, "with-contenv": 0, "docker-entrypoint.sh": 0, "rlwrap": 0, "unbuffer": 0, "chronic": 0, "bash": 0, "sh": 0,
	"runuser": 0, "setpriv": 0, "chpst": 0, "s6-setuidgid": 1, "su": 1, "entrypoint.sh": 0, "docker-php-entrypoint": 0, "fakeroot": 0,
	"dockerize": 0, "proxychains4": 0, "torsocks": 0, "systemd-run": 0, "taskset": 1, "numactl": 0, "busybox": 0, "ash": 0, "dash": 0, "zsh": 0,
	// runsNext knows what stands in front of the command of these.
	"ssh": 1, "docker": 1, "podman": 1, "nerdctl": 1, "docker-compose": 1, "podman-compose": 1, "kubectl": 1, "oc": 1,
}

var (
	assignment = regexp.MustCompile(`^\w+=`)
	folder     = regexp.MustCompile(`^(?:~|[A-Za-z]:|\$\{?\w+\}?)?[/\\]`)
	keywords   = strings.Fields(`if while until do then else elif ! { }`)
	// runNext is a word that the next command always follows.
	runNext = append([]string{"--entrypoint"}, newCommand...)
	// newCommand is one whose next command is read on its own, wrappers included: find -exec docker exec db mysql.
	newCommand = strings.Fields(`-- -exec -execdir -ok -okdir --exec --exec-batch`)
)

// options are the ones of a wrapper that are known to take a value or none, so that a value is not counted as a word
// of its own nor a word as a value. Any other option may take one.
type options struct {
	flags, values         string // short ones
	longFlags, longValues []string
}

var (
	sudoOptions = options{
		flags: "AbEeHiKklnPSsVv", values: "aCcDghpRrTtUu",
		longFlags:  strings.Fields(`--askpass --background --preserve-env --edit --set-home --login --reset-timestamp --non-interactive --preserve-groups --stdin --shell --validate`),
		longValues: strings.Fields(`--user --group --host --prompt --chdir --chroot --role --type --close-from --other-user --command-timeout --login-class`),
	}
	// -l is left out: a label of docker run, but no value in podman exec.
	containerOptions = options{
		flags: "ditTPq", values: "acefhmnpuvw",
		longFlags: strings.Fields(`--detach --interactive --tty --stdin --no-TTY --privileged --rm --init --read-only --publish-all --quiet
			--build --no-deps --service-ports --use-aliases --remove-orphans --no-healthcheck --oom-kill-disable --command`),
		longValues: strings.Fields(`--env --env-file --user --workdir --detach-keys --index --name --hostname --network --net --network-alias
			--volume --mount --publish --expose --entrypoint --label --link --platform --pull --restart --memory --cpus --add-host --dns
			--volumes-from --cap-add --cap-drop --device --gpus --ip --ipc --pid --log-driver --log-opt --security-opt --shm-size --tmpfs
			--ulimit --cidfile --stop-signal --userns --namespace --container --filename --context --kubeconfig --cluster --image`),
	}
	// A script behind a shell is a word of its own, so what follows it is its arguments, as
	// is the word after -s.
	shellOptions   = options{flags: "abefhilmnprtuvxBCEHPT", values: "s"}
	wrapperOptions = map[string]options{
		"ssh":  {flags: "46AaCfGgKkMNnqsTtVvXxYy", values: "BbcDEeFIiJLlmOopPQRSWw"},
		"sudo": sudoOptions, "doas": sudoOptions,
		"docker": containerOptions, "podman": containerOptions, "nerdctl": containerOptions, "docker-compose": containerOptions,
		"podman-compose": containerOptions, "kubectl": containerOptions, "oc": containerOptions,
		"env":         {flags: "i0v", values: "uCP", longFlags: strings.Fields(`--ignore-environment --null --debug`), longValues: strings.Fields(`--unset --chdir`)},
		"xargs":       {flags: "0rtpox", values: "InPLdsEaJRS", longFlags: strings.Fields(`--null --no-run-if-empty --verbose --interactive --exit`), longValues: strings.Fields(`--max-args --max-procs --delimiter --arg-file --max-chars`)},
		"timeout":     {flags: "fpv", values: "ks", longFlags: strings.Fields(`--foreground --preserve-status --verbose`), longValues: strings.Fields(`--kill-after --signal`)},
		"su":          {flags: "flmpP", values: "cgGsTw"},
		"runuser":     {flags: "fmpP", values: "cgGlsTuw", longValues: strings.Fields(`--user --group --supp-group --command --shell --login`)},
		"chpst":       {flags: "vP012", values: "uUbemdoprcfn/"},
		"setpriv":     {longValues: strings.Fields(`--reuid --regid --ruid --euid --rgid --egid --groups --inh-caps --bounding-set`)},
		"systemd-run": {flags: "tPqGSdr", values: "pMuHE", longValues: strings.Fields(`--unit --uid --gid --property --slice --description --setenv --working-directory`)},
		"bash":        shellOptions, "sh": shellOptions, "ash": shellOptions, "dash": shellOptions, "zsh": shellOptions,
		"nice": {values: "n", longValues: []string{"--adjustment"}},
	}
)

// takesValue reports whether the word after option is its value; known is false when that cannot be told.
func (o options) takesValue(option string) (takes, known bool) {
	if strings.HasPrefix(option, "--") {
		if strings.Contains(option, "=") || slices.Contains(o.longFlags, option) {
			return false, true
		}
		takes = slices.Contains(o.longValues, option)
		return takes, takes
	}
	for i := 1; i < len(option); i++ {
		switch {
		case strings.IndexByte(o.values, option[i]) >= 0:
			return i == len(option)-1, true // else the value is joined to it
		case strings.IndexByte(o.flags, option[i]) < 0:
			return false, false
		}
	}
	return false, true
}

// maxNested bounds the programs tried inside the command of another one, so that a long line stays quick.
const maxNested = 32

// lookBack bounds the text read in front of a program, ownLimit the text behind one that is tried at every place it
// stands, so that a long line stays quick.
const (
	lookBack = 2048
	ownLimit = 4096
)

// wordsBefore splits the command that ends in the middle of text. open is the start of the word it ends in. A quote
// that is still open holds a command of its own when nested is set (sh -c "a; mysql"), else it is part of that word, as
// the spaces of a folder are.
func wordsBefore(text string, nested bool) (words []string, open string) {
	var word strings.Builder
	quoted := false // an empty argument ('') is a word too
	end := func() {
		if word.Len() > 0 || quoted {
			words = append(words, word.String())
			word.Reset()
		}
		quoted = false
	}
	for i := 0; i < len(text); i++ {
		switch c := text[i]; c {
		case '\\':
			if i++; i < len(text) && text[i] != '\n' && text[i] != '\r' {
				word.WriteByte(text[i])
			}
		case '"', '\'':
			from := i + 1
			for i = from; i < len(text) && text[i] != c; i++ {
				if c == '"' && text[i] == '\\' {
					i++
				}
			}
			inside := text[from:min(i, len(text))]
			if i >= len(text) && (nested || strings.ContainsAny(inside, " \t\n;|&(`") && !folder.MatchString(inside)) {
				return wordsBefore(inside, nested)
			}
			word.WriteString(inside)
			quoted = true
		case ' ', '\t', '\r':
			end()
		case ';', '|', '&', '(', ')', '`', '\n':
			word.Reset()
			words, quoted = nil, false
		default:
			word.WriteByte(c)
		}
	}
	return words, word.String()
}

// runs reports whether the program behind before is a command, and not the name of a folder, a container or a test ("go
// test ./mysql -parallel 4", "docker run --name mongo"). ports says that -p behind it can be a port of its wrapper.
func runs(before string, quoted bool) (ok, ports bool) {
	words, open := wordsBefore(before[max(0, len(before)-lookBack):], !quoted)
	if option, _, found := strings.Cut(open, "="); found {
		return option == "--entrypoint", false
	}
	return runsAfter(words)
}

func runsAfter(words []string) (ok, ports bool) {
	for len(words) > 0 && (assignment.MatchString(words[0]) || slices.Contains(keywords, words[0])) {
		words = words[1:]
	}
	if len(words) == 0 || slices.Contains(runNext, words[len(words)-1]) {
		return true, false
	}
	// The last command that another one starts stands on its own.
	for i := len(words) - 1; i >= 0; i-- {
		if slices.Contains(newCommand, words[i]) || (words[i] == "-x" || words[i] == "-X") && slices.Contains([]string{"fd", "fdfind"}, path.Base(words[0])) {
			if ok, ports := runsAfter(words[i+1:]); ok {
				return ok, ports
			}
			break
		}
	}
	if _, known := wrappers[path.Base(words[0])]; !known {
		return false, false
	}
	// A wrapper can run another one (sudo docker exec db mysql), so the nearest ones are asked too, each once.
	// An exec behind the first word is docker's or kubectl's, not the shell's.
	for i, tried := len(words)-1, 0; i >= 0 && tried < maxWrappers; i-- {
		if _, known := wrappers[path.Base(words[i])]; known && (i == 0 || words[i] != "exec") {
			if ok, ports := runsNext(path.Base(words[i]), words[i+1:]); ok {
				return ok, ports
			}
			tried++
		}
	}
	return false, false
}

// maxWrappers bounds the work on a long line that is prose and not a command.
const maxWrappers = 8

// runsNext reports whether the word after rest is the command that wrapper runs.
func runsNext(wrapper string, rest []string) (ok, ports bool) {
	last := ""
	if len(rest) > 0 {
		last = rest[len(rest)-1]
	}
	opts := wrapperOptions[wrapper]
	switch wrapper {
	case "ssh":
		own, all, value := ownWords(rest, opts)
		return own <= 1 && all > 0 && !value, true // the first word is the host
	case "su", "gosu", "su-exec", "s6-setuidgid":
		own, all, value := ownWords(rest, opts)
		return own <= 1 && all > 0 && !value, false // the first word is the user
	case "docker", "podman", "nerdctl", "docker-compose", "podman-compose", "kubectl", "oc":
		verb := slices.IndexFunc(rest, func(w string) bool { return w == "exec" || w == "run" || w == "create" })
		if verb < 0 || strings.HasPrefix(last, "--") && !strings.Contains(last, "=") {
			return false, false // no command, or the value of --name and the like
		}
		own, all, value := ownWords(rest[verb+1:], opts)
		return own <= 1 && all > 0 && !value, rest[verb] != "exec" // the first word is the container, pod or image
	}
	own, _, value := ownWords(rest, opts)
	return own <= wrappers[wrapper] && !value, false
}

// ownWords counts the words that are neither an option, its value nor an assignment. own leaves out the ones that can
// be the value of an unknown option, all does not. value says that the next word is the value of the last option.
func ownWords(words []string, opts options) (own, all int, value bool) {
	maybe, ended := false, false
	for _, w := range words {
		switch {
		case value:
			value = false
		case !ended && w == "--":
			ended, maybe = true, false
		case !ended && strings.HasPrefix(w, "-"):
			takes, known := opts.takesValue(w)
			value, maybe = takes, !known
		case assignment.MatchString(w):
			maybe = false
		default:
			all++
			if !maybe {
				own++
			}
			maybe = false
		}
	}
	return own, all, value
}

type span struct{ from, to int }

func (t tool) find(text string) []span {
	var out []span
	add := func(from, to int, ports bool) {
		ports = ports && strings.ContainsRune(" \t", rune(text[max(0, from-1)]))
		if v := text[from:to]; !holdsNoSecret(v) && !(ports && port.MatchString(v)) {
			out = append(out, span{from, to})
		}
	}
	for _, re := range t.line {
		for _, m := range re.FindAllStringSubmatchIndex(text, -1) {
			add(m[2], m[3], false)
		}
	}
	if t.program == nil {
		return out
	}
	done, nested := 0, 0
	for _, m := range t.program.FindAllStringSubmatchIndex(text, -1) {
		start, end := m[2], m[3]
		closed := end < len(text) && (text[end] == '"' || text[end] == '\'')
		if closed {
			end++
		}
		if start < done {
			if nested++; nested > maxNested {
				continue
			}
		}
		if end >= len(text) || !strings.ContainsRune(" \t\\", rune(text[end])) {
			continue
		}
		ok, ports := runs(text[:start], closed)
		if !ok {
			continue
		}
		var stop int
		if t.once {
			stop = min(len(text), end+ownLimit)
		} else {
			// A program inside the command of one before it can be a command of its own: su mysql -c "cd x; mysql -px".
			behind := text[end:]
			if start < done {
				behind = behind[:min(len(behind), ownLimit)]
			}
			stop = end + len(command.FindString(behind))
			if start >= done {
				done, nested = stop, 0
			}
		}
		for _, re := range t.args {
			for at := end; at < stop; {
				a := re.FindStringSubmatchIndex(text[at:stop])
				if a == nil || a[2] < 0 {
					break
				}
				add(at+a[2], at+a[3], ports)
				if t.once {
					break
				}
				at += a[3]
			}
		}
	}
	return out
}

func maskTools(text string) string {
	for _, t := range tools {
		if !slices.ContainsFunc(t.names, func(name string) bool { return strings.Contains(text, name) }) {
			continue
		}
		spans := t.find(text)
		slices.SortFunc(spans, func(a, b span) int { return a.from - b.from })
		var b strings.Builder
		last := 0
		for i := 0; i < len(spans); {
			from, to := spans[i].from, spans[i].to
			for i++; i < len(spans) && spans[i].from <= to; i++ {
				to = max(to, spans[i].to)
			}
			b.WriteString(text[last:from])
			b.WriteString(Mark)
			b.WriteString(signOf(text, from, to, 0))
			last = to
		}
		text = b.String() + text[last:]
	}
	return text
}
