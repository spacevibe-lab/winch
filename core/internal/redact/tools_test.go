package redact

import (
	"regexp"
	"strings"
	"testing"
)

var marked = regexp.MustCompile(`‹[^›]*›`)

// ‹ and › mark the fake value in each command: it is run without them and must come back with the value masked.
func TestCommandMasksPasswordArguments(t *testing.T) {
	for _, in := range []string{
		`mysql -uroot -p‹fake› db`,
		`mysql -u root -p‹fake›`,
		`/opt/homebrew/bin/mysqldump --all-databases -p‹fake› > /tmp/x.sql`,
		`mysql -p‹'fa ke'› -e "select 1"`,
		`mysql -p‹"fa ke"› db`,
		`mysql -p‹"fa\"ke"› db`,
		`mysql -p‹fa\ ke› db`,
		`mysql -p‹fa"k"e› db`,
		`mysql "-p‹fa ke›" db`,
		`mysql '-p‹fake›' db`,
		`mysql -e "select 1; select 2" -p‹fake›`,
		`mysql -Np‹fake› db`,
		"mysql \\\n  -p‹fake› db",
		`mysqldump -p‹fake› a | mysql -p‹fake2› b`,
		`docker exec db mariadb-dump -p‹fake› a`,
		`bash -c "mysql -p‹fake›"`,
		`bash -c "mysql -p‹fake›" && echo "a b"`,
		`bash -c "mysql -p‹\"fa ke\"› db"`,
		`bash -c 'mysql -p‹'\''fa ke'\''› db'`,
		`bash -c 'mysql -p‹'"'"'fa ke'"'"'› db'`,
		`out=$(mysql -p‹fake›)`,
		`mycli -p ‹fake› db`,
		`sshpass -p ‹fake› ssh -p 22 u@h`,
		`sshpass -p‹fake› ssh u@h`,
		`sshpass -v -P "word:" -p ‹'fa ke'› scp a u@h:`,
		`/usr/bin/sshpass -p ‹"fake"› rsync -a a h:`,
		`mongosh -u a -p ‹fake› --quiet`,
		`mongodump -p=‹fake›`,
		`mongodump -p‹fake›`,
		`redis-cli -h h -a ‹fake› ping`,
		`redis-cli --pass ‹fake› ping`,
		`redis-cli -u redis://:‹fake›@h:6379`,
		`sqlcmd -S h -U sa -P ‹fake› -Q "x"`,
		`sqlcmd -P‹fake›`,
		`ldapsearch -x -D cn=a -w ‹fake› -b dc=x`,
		`zip -r -P ‹fake› a.zip d`,
		`unzip -P‹fake› a.zip`,
		`7z a -p‹fake› a.7z d`,
		`rar a -hp‹fake› a.rar d`,
		`mosquitto_pub -h h -u a -P ‹fake› -t x`,
		`plink -pw ‹fake› u@h`,
		`ssh-keygen -t ed25519 -N ‹fake› -f k`,
		`openssl enc -aes-256-cbc -k ‹fake› -in a`,
		`openssl rsa -passin pass:‹fake› -in k`,
		`security unlock-keychain -p ‹fake› login.keychain`,
		`security set-key-partition-list -S apple: -k ‹fake› login.keychain`,
		`security import c.p12 -P ‹fake› -k login.keychain`,
		`security add-generic-password -s a -w ‹fake›`,
		`docker login -u a -p ‹fake› ghcr.io`,
		`docker login -p‹fake›`,
		`helm registry login h -u a -p ‹fake›`,
		`az login -u a -p ‹fake›`,
		`htpasswd -b .htpasswd bob ‹fake›`,
		`htpasswd -nb bob ‹fake›`,
		`curl -ualice:‹fake› https://x.dev`,
		`curl -su alice:‹fake› https://x.dev`,
		`curl -u "alice:‹fa ke›" https://x.dev`,
		`curl -u alice:‹'fa ke'› https://x.dev`,
		`curl "https://x.dev/?a=1&b=2" -u alice:‹fake›`,
		`curl -x p:1 -U alice:‹fake› https://x.dev`,
		`curl --proxy-user alice:‹fake› https://x.dev`,
		`curl --oauth2-bearer ‹fake› https://x.dev`,
		`http -a alice:‹fake› x.dev`,
		`smbclient //h/s -U 'corp\alice%‹fake›'`,
		`lftp -u alice,‹fake› h`,
		`echo ‹fake› | sudo -S reboot`,
		`echo ‹'fa|ke'› | sudo -kS reboot`,
		`printf ‹'%s\n' fake› | docker login -u a --password-stdin`,
		`echo ‹"root:fake"› | sudo chpasswd`,
		`echo ‹fake› | gh auth login --with-token`,
		`sudo -S reboot <<< ‹"fake"›`,
		`gpg --batch --passphrase ‹fake› -d f`,
		`keytool -list -storepass ‹fake›`,
		`tool -password ‹fake›`,
		`tool -token=‹fake›`,
		`tool --password ‹"fa\"ke"› go`,
		`MYSQL_PWD=‹fake› mysql db`,
		`SSHPASS=‹fake› sshpass -e ssh h`,
		`DB_PASS=‹fake› run`,
		`GPG_PASSPHRASE=‹fake› run`,
		`curl -d 'user=u&pass=‹fake›&x=1' u`,
		`curl -d '{"pass":"‹fake›","db_pass":"‹fake2›"}' u`,
		`sqltool "Server=h;Uid=u;Pwd=‹fake›;Db=x"`,
		`TOKEN=‹${TOKEN:-fake}› run`,
		`curl https://chat.x.dev/hooks/‹abcdefghij0123456789abcdef›`,
		`curl -d a=b "http://mattermost:8065/hooks/‹abcdefghij0123456789abcdef›" -s`,
		`curl https://chat.x.dev/hooks/‹abcdefghij0123456/fakefakefakefake01234›`,
		`curl https://x.dev/n8n/webhook/‹01234567-89ab-cdef-0123-456789abcdef›?a=b`,
		`curl https://ha.x.dev/api/webhook/‹-abcdefghij0123456789›`,
		`curl https://open.larksuite.com/open-apis/bot/v2/hook/‹01234567-89ab-cdef-0123-456789abcdef›`,
		`curl https://hook.eu1.make.com/‹abcdefghij0123456789›`,
	} {
		raw, want := strings.NewReplacer("‹", "", "›", "").Replace(in), marked.ReplaceAllLiteralString(in, Mark)
		if raw == in {
			t.Fatalf("no value marked in %q", in)
		}
		if got := Command(raw); got != want {
			t.Errorf("in   %q\n got  %q\n want %q", raw, got, want)
		} else if twice := Command(got); twice != got {
			t.Errorf("not idempotent:\n once  %q\n twice %q", got, twice)
		}
	}
}

func TestCommandKeepsArgumentsThatLookLikePasswords(t *testing.T) {
	for _, in := range []string{
		"mysql -u root -p db",
		`mysql -p"$PW" db`,
		"mysql -p$PW db",
		"mysql -P 3306 -h prod db",
		"mysql -uapp db",
		"mysqldump --port 3306 --protocol tcp db",
		"docker run --name mysql -p3306:3306 mysql",
		"docker run --name mongo -p 27017:27017 mongo",
		"docker run --name mongo -p 127.0.0.1:27017:27017/tcp mongo",
		"docker login ghcr.io && docker run -p 8080 img",
		"docker login -u a --password-stdin",
		"sshpass -e ssh -p 22 u@h",
		"sshpass -f ./pw ssh -p 22 u@h",
		"sshpass -p $PW ssh u@h",
		"sshpass -p *",
		"ssh -p 22 u@h",
		"mkdir -p a/b",
		"cp -p a b",
		"zip -r a.zip d",
		"gzip -P a",
		"unzip -p a.zip x",
		"redis-cli -h h ping",
		`ssh-keygen -t ed25519 -N "" -f k`,
		"openssl enc -pass env:PW -in a",
		"openssl req -keyout k.pem",
		"security find-generic-password -s a -w",
		"security find-generic-password -w -s a",
		"htpasswd -c .htpasswd bob",
		"curl -u alice https://x.dev",
		`curl -u "$USER:$PW" https://x.dev`,
		"curl -sS -o /dev/null https://x.dev",
		"echo a | tee b",
		"echo done | sudo tee /etc/x",
		`echo "$PW" | sudo -S reboot`,
		"PWD=/tmp OLDPWD=/a run",
		"TOKEN=${TOKEN:-} run",
		"TOKEN=${TOKEN:-$OTHER} run",
		"compass=north run",
		"curl https://x.dev/webhooks/list",
		"curl https://raw.githubusercontent.com/o/r/main/hooks/install-everything-now.sh",
		"~/.claude/hooks/a-rather-long-script-name",
		`curl "$URL/hooks/$HOOK_ID"`,
	} {
		if got := Command(in); got != in {
			t.Errorf("harmless text changed:\n got  %q\n want %q", got, in)
		}
	}
}
