package redact

import "testing"

func TestCommandMasksEveryShape(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"authorization header", `curl -H "Authorization: Bearer abc123" https://x.dev`, `curl -H "Authorization: Bearer ` + Mark + `" https://x.dev`},
		{"authorization basic, lower case", `curl -H 'authorization: basic dXNlcjpwYXNz'`, `curl -H 'authorization: basic ` + Mark + `'`},
		{"authorization without a scheme", `curl -H "Authorization: abc123"`, `curl -H "Authorization: ` + Mark + `"`},
		{"authorization in json", `{"Authorization":"Bearer abc123"}`, `{"Authorization":"Bearer ` + Mark + `"}`},
		{"bare bearer", `echo Bearer abc123xyz`, `echo Bearer ` + Mark},
		{"--token space", `tool --token abc123 run`, `tool --token ` + Mark + ` run`},
		{"--token equals", `tool --token=abc123`, `tool --token=` + Mark},
		{"--password quoted", `tool --password "pa ss" go`, `tool --password ` + Mark + ` go`},
		{"--passwd", `tool --passwd=p`, `tool --passwd=` + Mark},
		{"--secret", `tool --secret s3cr3t`, `tool --secret ` + Mark},
		{"--api-key", `tool --api-key=k1`, `tool --api-key=` + Mark},
		{"--apikey", `tool --apikey k1`, `tool --apikey ` + Mark},
		{"--access-token", `tool --access-token=t1`, `tool --access-token=` + Mark},
		{"--auth", `tool --auth t1`, `tool --auth ` + Mark},
		{"curl -u", `curl -u alice:hunter2 https://x.dev`, `curl -u alice:` + Mark + ` https://x.dev`},
		{"curl --user quoted", `curl --user "alice:hunter2" https://x.dev`, `curl --user "alice:` + Mark + `" https://x.dev`},
		{"curl --user equals", `curl --user=alice:hunter2 -s`, `curl --user=alice:` + Mark + ` -s`},
		{"NAME with TOKEN", `GITHUB_TOKEN=abc123 npm publish`, `GITHUB_TOKEN=` + Mark + ` npm publish`},
		{"NAME with KEY after export", `export API_KEY="abc 123"; run`, `export API_KEY=` + Mark + `; run`},
		{"NAME with SECRET", `AWS_SECRET_ACCESS_KEY=abc run`, `AWS_SECRET_ACCESS_KEY=` + Mark + ` run`},
		{"NAME with PASSWORD", `DB_PASSWORD=pw run`, `DB_PASSWORD=` + Mark + ` run`},
		{"NAME with PASSWD", `DB_PASSWD=pw run`, `DB_PASSWD=` + Mark + ` run`},
		{"NAME with CREDENTIAL", `GOOGLE_CREDENTIALS=x run`, `GOOGLE_CREDENTIALS=` + Mark + ` run`},
		{"NAME with AUTH", `BASIC_AUTH=x run`, `BASIC_AUTH=` + Mark + ` run`},
		{"two names in a row", `A_KEY=1 B_KEY=2 run`, `A_KEY=` + Mark + ` B_KEY=` + Mark + ` run`},
		{"url userinfo", `git clone https://bob:hunter2@github.com/o/r.git`, `git clone https://bob:` + Mark + `@github.com/o/r.git`},
		{"url userinfo with an @ in the password", `git clone https://bob:p@ss@github.com/o/r`, `git clone https://bob:` + Mark + `@github.com/o/r`},
		{"sk- key", `run sk-abcdefghij0123456789`, `run ` + Mark},
		{"sk-ant key", `run sk-ant-api03-abcdefghij0123456789`, `run ` + Mark},
		{"ghp_ token", `run ghp_abcdefghij0123456789ab`, `run ` + Mark},
		{"gho_ token", `run gho_abcdefghij0123456789ab`, `run ` + Mark},
		{"ghs_ token", `run ghs_abcdefghij0123456789ab`, `run ` + Mark},
		{"github_pat_ token", `run github_pat_11ABCDEFG0abcdefghij_klmnop`, `run ` + Mark},
		{"slack token", `run xoxb-1234567890-abcdef`, `run ` + Mark},
		{"slack token p", `run xoxp-1234567890-abcdef`, `run ` + Mark},
		{"aws key id", `run AKIAIOSFODNN7EXAMPLE now`, `run ` + Mark + ` now`},
		{"jwt", `run eyJhbGciOi.eyJzdWIiOjE.SflKxwRJSMeKKF2QT4`, `run ` + Mark},
		{"slack webhook", `curl -d '{"text":"hi"}' https://hooks.slack.com/services/T0/B0/fake123; ls`, `curl -d '{"text":"hi"}' https://hooks.slack.com/services/` + Mark + `; ls`},
		{"slack workflow", `curl "https://hooks.slack.com/triggers/T0/1/fake" -s`, `curl "https://hooks.slack.com/triggers/` + Mark + `" -s`},
		{"discord webhook", `curl https://discord.com/api/webhooks/123/fake_T-k`, `curl https://discord.com/api/webhooks/123/` + Mark},
		{"discord webhook, old host and version", `curl https://discordapp.com/api/v10/webhooks/123/fake`, `curl https://discordapp.com/api/v10/webhooks/123/` + Mark},
		{"telegram bot", `curl https://api.telegram.org/bot123:FAKE-a_b/sendMessage`, `curl https://api.telegram.org/bot` + Mark + `/sendMessage`},
		{"teams webhook", `curl https://acme.webhook.office.com/webhookb2/fake@fake/IncomingWebhook/f/k`, `curl https://acme.webhook.office.com/webhookb2/` + Mark},
		{"zapier webhook", `curl https://hooks.zapier.com/hooks/catch/1/fake/`, `curl https://hooks.zapier.com/hooks/catch/` + Mark},
		{"ifttt webhook", `curl https://maker.ifttt.com/trigger/done/with/key/fake`, `curl https://maker.ifttt.com/trigger/done/with/key/` + Mark},
		{"X-API-Key", `curl -H "X-API-Key: fake" https://x.dev`, `curl -H "X-API-Key: ` + Mark + `" https://x.dev`},
		{"header in single quotes, no space", `curl -H 'x-api-key:fake'`, `curl -H 'x-api-key:` + Mark + `'`},
		{"header after joined short flags", `curl -sSH "X-Auth-Token: fake"`, `curl -sSH "X-Auth-Token: ` + Mark + `"`},
		{"--header equals", `wget --header="PRIVATE-TOKEN: fake" u`, `wget --header="PRIVATE-TOKEN: ` + Mark + `" u`},
		{"header with an apostrophe in the value", `curl -H "X-API-Key: fa'ke" u`, `curl -H "X-API-Key: ` + Mark + `" u`},
		{"header with a scheme", `curl -H "X-Auth: Bearer fake" u`, `curl -H "X-Auth: Bearer ` + Mark + `" u`},
		{"authorization with parts", `curl -H 'Authorization: Token token="fake", id=b' u`, `curl -H 'Authorization: Token ` + Mark + `' u`},
		{"cookie header", `curl -H "Cookie: sid=fake; b=2" u`, `curl -H "Cookie: ` + Mark + `" u`},
		{"header in escaped quotes", `bash -c "curl -H \"X-API-Key: fake\" u"`, `bash -c "curl -H \"X-API-Key: ` + Mark + `\" u"`},
		{"httpie header", `http x.dev X-API-Key:fake a=b`, `http x.dev X-API-Key:` + Mark + ` a=b`},
		{"header in json", `{"X-API-Key": "fake"}`, `{"X-API-Key": "` + Mark + `"}`},
		{"json member", `curl -d '{"api_key":"fa ke","a":"b"}' u`, `curl -d '{"api_key":"` + Mark + `","a":"b"}' u`},
		{"json member in escaped quotes", `curl -d "{\"routing_key\":\"fake\"}" u`, `curl -d "{\"routing_key\":\"` + Mark + `\"}" u`},
		{"query parameters", `curl "https://x.dev/n?api_key=fake&a=b&key=fake2#t"`, `curl "https://x.dev/n?api_key=` + Mark + `&a=b&key=` + Mark + `"`},
		{"signed url", `curl "https://x.dev/n?sv=1&sig=fake"`, `curl "https://x.dev/n?sv=1&sig=` + Mark + `"`},
		{"form fields", `curl -F "token=fake" -d 'user=u&password=fake2&x=1' u`, `curl -F "token=` + Mark + `" -d 'user=u&password=` + Mark + `&x=1' u`},
		{"camel case name", `run apiKey=fake accessToken=fake2`, `run apiKey=` + Mark + ` accessToken=` + Mark},
		{"flag with a prefix", `tool --client-secret fake --auth-token=fake2 go`, `tool --client-secret ` + Mark + ` --auth-token=` + Mark + ` go`},
		{"gitlab token", `run glpat-abcdefghij0123456789`, `run ` + Mark},
		{"slack app token", `run xapp-1-A0-fake012345`, `run ` + Mark},
		{"google api key", `run AIzaFAKEfakeFAKEfakeFAKEfakeFAKEfakeFAK`, `run ` + Mark},
	}
	for _, c := range cases {
		if got := Command(c.in); got != c.want {
			t.Errorf("%s:\n got  %q\n want %q", c.name, got, c.want)
		}
	}
}

func TestCommandKeepsHarmlessLookAlikes(t *testing.T) {
	for _, in := range []string{
		"npm test",
		`git commit -m "fix auth flow"`,
		"ls -la /tmp",
		"PATH=/usr/bin:$PATH run",
		"author=bob run",
		"monkey=banana",
		"tool --token-file ./t.txt",
		"tool --token $GITHUB_TOKEN",
		"tool --password=$PW",
		"tool --auth --verbose",
		"GITHUB_TOKEN=$TOKEN run",
		"curl -H 'Authorization: Bearer $TOKEN' x",
		"docker run -u 1000:1000 img",
		"curl -s https://x.dev/a?b=c",
		"git clone ssh://git@github.com:22/o/r.git",
		"git clone git@github.com:o/r.git",
		"curl http://localhost:3000/x@y",
		"pip install scikit-learn",
		"echo sk-short ghp_short AKIA123 eyJ.a.b",
		"the bearer of news",
		"cd /work/app-a && npm test",
		`curl -H "Content-Type: application/json" https://x.dev`,
		`curl -H "X-API-Key: $KEY" https://x.dev`,
		`curl -H 'X-API-Key: '"$KEY" https://x.dev`,
		`curl -H "X-Auth: Bearer $T" https://x.dev`,
		"curl https://hooks.slack.com/services/$SLACK_PATH",
		"curl https://api.telegram.org/bot$TOKEN/sendMessage",
		"curl https://discord.com/api/webhooks/123/$TOKEN",
		"SyntaxError: Unexpected token: foo",
		"error: missing key: name",
		"tool --max-tokens 100 --private-key ./k.pem",
		`{"max_tokens":"100","key":"Enter"}`,
		"if (token==x) run",
		"npm_config_cache=/tmp/c npm test",
		"~/.claude/hooks/check-token.sh --key id",
	} {
		if got := Command(in); got != in {
			t.Errorf("harmless text changed:\n got  %q\n want %q", got, in)
		}
	}
}

func TestCommandIsIdempotentAndHandlesEmpty(t *testing.T) {
	in := `curl -u a:b -H "Authorization: Bearer abc123" --token x A_KEY=1 https://u:p@h ghp_abcdefghij0123456789ab`
	in += ` -H "X-API-Key: k" -H "Cookie: a=b; c" https://hooks.slack.com/services/T/B/x?token=y {"secret":"z"} api_key=w`
	once := Command(in)
	if twice := Command(once); twice != once {
		t.Errorf("not idempotent:\n once  %q\n twice %q", once, twice)
	}
	if Command("") != "" {
		t.Error("empty text changed")
	}
}

func TestUserinfoMasksOnlyThePassword(t *testing.T) {
	for in, want := range map[string]string{
		"http://u:pw@proxy.corp:8080": "http://u:" + Mark + "@proxy.corp:8080",
		"TOKEN=abc":                   "TOKEN=abc",
		"ghp_abcdefghij0123456789ab":  "ghp_abcdefghij0123456789ab",
		"true":                        "true",
	} {
		if got := Userinfo(in); got != want {
			t.Errorf("Userinfo(%q) = %q, want %q", in, got, want)
		}
	}
}
