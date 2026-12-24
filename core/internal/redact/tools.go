package redact

import (
	"regexp"
	"strings"
)

// Passwords that a program takes in a place of its own: a short flag, a word after the user name, or standard input.
// Here a value is one shell word, so a quoted part, a backslash and a value inside an outer quote belong to it.

const (
	// quoted is a quoted string: one spelled inside an outer quote ('\''x'\'', '"'"'x'"'"', \"x\"), then a plain one.
	quoted = `'\\''[^']*'\\''|'"'"'[^']*'"'"'|\\"(?:[^"\\]|\\[^"])*\\"|"(?:\\[\s\S]|[^"\\])*"|'[^']*'`
	// bareEnd ends the part of a word outside quotes.
	bareEnd = `\s"'` + "`" + `;|&<>()\\`
	// wordTail carries a word on. A quoted part with white space in it is not taken: that quote more likely closes an
	// outer one (bash -c "mysql -px" && echo "a b").
	wordTail = `(?:\\[\s\S]|[^` + bareEnd + `]|"[^"\s]*"|'[^'\s]*')*`
	// word is a value joined to its flag; ownWord is one after white space, where a leading - is the next flag.
	word    = `(?:` + quoted + `|\\[\s\S]|[^` + bareEnd + `])` + wordTail
	ownWord = `(?:` + quoted + `|\\[\s\S]|[^-` + bareEnd + `])` + wordTail
	// gap is the arguments between a program and its flag. It ends with the command, but a separator inside quotes, as
	// in "https://x.dev/?a=1&b=2", does not end it.
	gap = `(?:"(?:\\[\s\S]|[^"\\])*"|'[^']*'|\\[\s\S]|>&|[^|;&\n\\])*?`
	// program starts a program's name, with or without its folder. programEnd ends it before its first argument, and
	// programArgs before any argument; the pattern after programArgs starts at the white space.
	program     = `(?:^|[^\w.-])(?:`
	programEnd  = `)["']?\s+`
	programArgs = `)["']?(?:\s` + gap + `)?`
)

// joined and spaced are the rules for a flag of the named programs, with the value joined to it or after white space.
func joined(programs, flag string) []rule {
	head := program + programs + programArgs
	return []rule{
		{re: regexp.MustCompile(`(` + head + `\s` + flag + `)(` + word + `)()`)},
		// The whole argument in quotes: "-psecret".
		{re: regexp.MustCompile(`(` + head + `\s"` + flag + `)(` + inDouble + `)(")`)},
		{re: regexp.MustCompile(`(` + head + `\s'` + flag + `)(` + inSingle + `)(')`)},
	}
}

func spaced(programs, flag string) []rule {
	return []rule{{re: regexp.MustCompile(`(` + program + programs + programArgs + `\s` + flag + `(?:=|\s+))(` + ownWord + `)()`)}}
}

// login is the rules for a flag that takes a user name and a password in one value; the user name stays.
func login(programs, flag, separator string) []rule {
	head := program + programs + programArgs + `\s` + flag
	user := `[^\s"'` + separator + `]*` + separator
	return []rule{
		{re: regexp.MustCompile(`(` + head + `"[^"` + separator + `]*` + separator + `)(` + inDouble + `)()`)},
		{re: regexp.MustCompile(`(` + head + `'[^'` + separator + `]*` + separator + `)(` + inSingle + `)()`)},
		{re: regexp.MustCompile(`(` + head + `["']?` + user + `)(` + word + `)()`)},
	}
}

// toolRules are tried only on a text that names one of the programs.
type toolRules struct {
	names []string
	rules []rule
}

func tool(names string, rules ...[]rule) toolRules {
	t := toolRules{names: strings.Fields(names)}
	for _, r := range rules {
		t.rules = append(t.rules, r...)
	}
	return t
}

const (
	mysql = `mysql|mysqldump|mysqladmin|mysqlcheck|mysqlimport|mysqlshow|mysqlslap|mysqlbinlog|mysqlsh|mysqlpump|mysql_upgrade|mycli|mariadb(?:-[a-z]+)?`
	mongo = `mongo|mongosh|mongodump|mongorestore|mongoexport|mongoimport|mongostat|mongotop|mongofiles|cqlsh|mycli|mysqlsh`
	ldap  = `ldap(?:search|modify|add|delete|whoami|compare|modrdn|passwd|exop)`
)

var tools = []toolRules{
	// mysql -psecret. With a space after it, -p asks for the password and the next word is the database.
	tool("mysql mariadb mycli", keepPorts(joined(mysql, `-[ABbCcEfGgHiLNnoqrsTtVvwX]*p`))),
	tool("mongo cqlsh mycli mysqlsh", keepPorts(spaced(mongo, `-p`))),
	tool("mongo", keepPorts(joined(`mongo(?:dump|restore|export|import|stat|top|files)?`, `-p=?`))),
	// Its own options only: what follows them is the command it runs, where -p is often a port.
	tool("sshpass", []rule{{re: regexp.MustCompile(`(` + program + `sshpass` + programEnd + `(?:-[dfP]\s*` + word + `\s+|-[ev]+\s+)*-[ev]*p\s*)(` + word + `)()`)}}),
	tool("redis valkey", spaced(`redis-cli|valkey-cli|redis-benchmark`, `-a`)),
	tool("sqlcmd bcp", joined(`sqlcmd|bcp`, `-P`), spaced(`sqlcmd|bcp`, `-P`)),
	tool("ldap", joined(ldap, `-[cnvxZ]*w`), spaced(ldap, `-[cnvxZ]*w`)),
	tool("zip", joined(`zip|unzip|zipcloak`, `-[a-zA-Z0-9]*P`), spaced(`zip|unzip|zipcloak`, `-[a-zA-Z0-9]*P`)),
	tool("7z", joined(`7z|7za|7zz|7zr`, `-p`)),
	tool("rar", joined(`rar|unrar`, `-h?p`)),
	tool("mosquitto", spaced(`mosquitto_(?:pub|sub|rr)`, `-P`)),
	tool("plink pscp psftp", spaced(`plink|pscp|psftp`, `-pw`)),
	tool("ssh-keygen", joined(`ssh-keygen`, `-[NP]`), spaced(`ssh-keygen`, `-[NP]`)),
	tool("openssl", spaced(`openssl`, `-[kK]`), []rule{{re: regexp.MustCompile(`(\s-pass(?:in|out|wd)?\s+["']?pass:)(` + word + `)()`)}}),
	// The macOS keychain tool: -p opens a keychain, -k its partition list, -P an imported file, -w is a new item.
	tool("security", spaced(`security["']?\s+(?:unlock|create)-keychain`, `-p`), spaced(`security["']?\s+set-(?:key|[a-z-]+)-partition-list`, `-k`),
		spaced(`security["']?\s+import`, `-P`), spaced(`security["']?\s+add-(?:generic|internet)-password`, `-[AU]*w`)),
	// docker login -p secret, and the same for every other program with a login command.
	tool("login", keepPorts(spaced(`login`, `-p`)), keepPorts(joined(`(?:docker|podman|nerdctl|buildah|skopeo|helm|oc|az|cf)["']?\s`+gap+`login`, `-p`))),
	tool("htpasswd", []rule{{re: regexp.MustCompile(`(` + program + `htpasswd` + programEnd + `(?:-\S+\s+)*-[a-zA-Z0-9]*b[a-zA-Z0-9]*\s+(?:-\S+\s+)*(?:` + ownWord + `\s+){1,2})(` + ownWord + `)()`)}}),
	// curl -u user:secret and -U proxy-user:secret, also joined to the flag and after other short flags.
	tool("curl", login(`curl`, `(?:-[a-zA-Z0-9#]*[uU]\s*|--(?:proxy-)?user(?:=|\s+))`, `:`),
		// The same in a line whose quotes do not pair up.
		[]rule{{re: regexp.MustCompile(`(\bcurl\b[^|;&\n]*?\s(?:-u|--user)(?:=|\s+)["']?[^\s"':]*:)([^\s"']+)()`)}}),
	tool("http xh", login(`https?|xhs?`, `(?:-a\s*|--auth(?:=|\s+))`, `:`)),
	tool("smbclient rpcclient", login(`smbclient|rpcclient`, `(?:-U\s*|--user(?:=|\s+))`, `%`)),
	tool("lftp", login(`lftp`, `(?:-u\s*|--user(?:=|\s+))`, `,`)),
	// A password echoed into a program that reads it from standard input.
	tool("echo printf", []rule{{re: regexp.MustCompile(`(` + program + `echo|printf` + programEnd + `)((?:` + quoted + `|\\[\s\S]|[^|;&\n"'\\\s])(?:` + quoted + `|\\[\s\S]|[^|;&\n"'\\])*?)(\s*\|\s*(?:` +
		`(?:sudo\s+)?chpasswd\b|sudo\s` + gap + `(?:-[a-zA-Z]*S\b|--stdin\b)|` + gap + `\s--(?:[a-z-]*(?:password|passphrase|token|key)-stdin|with-token)\b))`)}}),
	tool("sudo", []rule{{re: regexp.MustCompile(`(` + program + `sudo` + programArgs + `\s(?:-[a-zA-Z]*S|--stdin)\b` + gap + `<<<\s*)(` + word + `)()`)}}),
}

// port is a published port (8080:80), which docker takes after the same -p, as in "docker run --name mongo -p 1:1".
var port = regexp.MustCompile(`^(?:[\d.]+:)?\d+(?:-\d+)?:\d+(?:-\d+)?(?:/[a-z]+)?$`)

func keepPorts(rules []rule) []rule {
	for i := range rules {
		rules[i].keep = port
	}
	return rules
}

func maskTools(text string) string {
	for _, t := range tools {
		for _, name := range t.names {
			if strings.Contains(text, name) {
				for _, r := range t.rules {
					text = r.apply(text)
				}
				break
			}
		}
	}
	return text
}
