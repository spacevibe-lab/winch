# Contributing

Thanks for helping with Winch. The code is [GPL-3.0-only](LICENSE); the Winch name and icon
are covered by the [trademark policy](TRADEMARK.md). By opening a pull request you agree that your
contribution is licensed under the same terms.

Winch is pre-release and built by one maintainer. Before a large change, open an issue or a
discussion first: the interface follows recorded decisions ([docs map](docs/README.md)), and a pull
request that goes against one cannot be merged however good the code is.

## Set up

macOS 13 or later, Go 1.26 and Node.js with npm. The Xcode Command Line Tools are needed only to
package the app (Xcode itself is not needed).

```bash
scripts/test.sh          # Go tests, then the app's typecheck, unit tests and Playwright tests
scripts/dev.sh           # build the core and run the app with hot reload
scripts/dev-fixture.sh   # the same app on a synthetic home
```

`scripts/dev.sh` reads your real `~/.claude` and `~/.codex`. To try a change that writes, use
`scripts/dev-fixture.sh`, or point the app at a temporary folder first: set `HOME`,
`CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `SPACEVIBE_HOME`.
Every other command is in [AGENTS.md](AGENTS.md).

## Rules that a pull request must keep

They are stated in full in [AGENTS.md](AGENTS.md); these are the ones contributors meet first.

- **Use `scripts/test.sh`** (B2). The output must show Vitest's `Tests N passed` with N above 0
  and Playwright's `N passed`.
- **Tests never touch a real configuration** (S-R1). Go tests use `t.TempDir()` or the fixture
  home; app tests write a synthetic home with `app/test/fixture.ts`.
- **No real data in a commit** (S-R2): no real skill, project, user or path names in fixtures,
  goldens, screenshots or docs. Fixtures come from `scripts/fixture-home.mjs`.
- **The app executes nothing and calls nothing** (S-R4, S-R5): no new process, signal, listener or
  network request, and no Node access in the renderer.
- **Screens compose shared components and tokens**: the shadcn components in
  `app/src/renderer/src/components/ui` and the tokens in `globals.css`, never a raw font, colour,
  radius or spacing value. No test enforces this yet, so review does; the rules are in the
  [design language](docs/DESIGN-LANGUAGE.md).
- **Words have one meaning.** Labels, comments and docs use the terms in [GLOSSARY.md](GLOSSARY.md).
- **A change to documented behavior updates its page in the same pull request.** The
  [docs map](docs/README.md) names the one current document per topic.

Code, comments and tests are English.

## Commits and pull requests

- Write commit messages, pull request titles and bodies, and issues in English (B11). The
  [`english`](.github/workflows/english.yml) check fails a pull request whose title, body or commits
  are not; turn on the local hook once with `git config core.hooksPath scripts/git-hooks` to catch it
  before you push.
- [Conventional Commits](https://www.conventionalcommits.org) with a scope:
  `fix(core): skip a rollout that cannot be read`. One commit is one complete piece of work.
- One concern per pull request. Say what changed and why, and paste the test output.
- A change to the interface includes a before and an after screenshot taken on the fixture home,
  never on a real configuration.

## Reporting

- A bug or an idea: [open an issue](https://github.com/spacevibe-lab/winch/issues/new/choose).
- A question: [Discussions](https://github.com/spacevibe-lab/winch/discussions).
- A security problem: privately, as the [security policy](SECURITY.md) describes.
