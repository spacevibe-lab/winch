// A synthetic home for tests, never under the real home (S-R1). Written by scripts/fixture-home.mjs.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { basename, join, resolve } from 'node:path'

export const REPO = resolve(__dirname, '..', '..')

export function coreBinary(): string {
  const bin = process.env.SPACEVIBE_CORE_BINARY ?? join(REPO, '.build', 'winch-core', 'winch')
  if (!existsSync(bin)) throw new Error(`No core binary at ${bin}; run scripts/build-core.sh ${bin}`)
  return bin
}

export interface FixtureHome {
  dir: string
  env: NodeJS.ProcessEnv
  remove(): void
}

// Chromium's own files (caches, local storage) of a test app. macOS finds that folder without HOME, so without this every
// test app shares the real `~/Library/Application Support/Electron`, and apps that run side by side replace each other's
// caches while they are in use.
export const userDataDir = (home: string) => join(home, 'Library', 'Application Support', 'Electron')

// A crash that test/headless.cjs kept from macOS must still fail the test: its dump moves to test-results.
function takeCrashes(home: string): string[] {
  const dir = join(userDataDir(home), 'Crashpad')
  if (!existsSync(dir)) return []
  const kept = join(REPO, 'app', 'test-results', 'crashes')
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.dmp'))
    .map((file) => {
      mkdirSync(kept, { recursive: true })
      copyFileSync(join(dir, file), join(kept, basename(file)))
      return join(kept, basename(file))
    })
}

// An empty program: Winch only looks whether it is there and never starts it (S-R4).
export function addProgram(home: string, name: string) {
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  writeFileSync(join(home, '.local', 'bin', name), '', { mode: 0o755 })
}

export function makeFixtureHome(): FixtureHome {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'winch-app-fixture-')))
  const realHome = userInfo().homedir
  if (dir === realHome || dir.startsWith(realHome + '/')) throw new Error(`refusing: ${dir} is under the real home`)
  execFileSync('node', [join(REPO, 'scripts', 'fixture-home.mjs'), dir], { stdio: 'ignore' })
  for (const name of ['claude', 'codex']) addProgram(dir, name)
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: dir,
    CLAUDE_CONFIG_DIR: join(dir, '.claude'),
    CODEX_HOME: join(dir, '.codex'),
    SPACEVIBE_HOME: join(dir, '.spacevibe'),
    SPACEVIBE_TEST: '1',
    SPACEVIBE_PROC_FIXTURE: join(dir, '.spacevibe', 'activity-proc.json'),
  }
  const remove = () => {
    const crashes = takeCrashes(dir)
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) // a helper process can still be writing its cache
    if (crashes.length > 0) throw new Error(`The app crashed: ${crashes.join(', ')}`)
  }
  return { dir, env, remove }
}
