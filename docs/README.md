# Docs map

One current document per topic. When two documents disagree, the one named here wins, and the other is fixed or frozen. Rules for writing them are the owner's global D-rules (`~/.claude/rules/core/docs.md`); what is specific to this repo is on this page.

## Where each topic lives

| Topic | Current document |
| --- | --- |
| Purpose, users, jobs in priority order, UX principles | [PRODUCT.md](../PRODUCT.md) |
| Vocabulary: one word, one meaning | [GLOSSARY.md](../GLOSSARY.md) |
| Rules for agents: commands, toolchain rules (B), boundary rules (S-R) | [AGENTS.md](../AGENTS.md) |
| What the repository is and how to build it | [README.md](../README.md) |
| Licence (SV18), brand, how to contribute, how to report a vulnerability | [LICENSE](../LICENSE), [TRADEMARK.md](../TRADEMARK.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [SECURITY.md](../SECURITY.md) |
| The interface: tokens, components, page conventions | [DESIGN-LANGUAGE.md](DESIGN-LANGUAGE.md) |
| Interface requirements and acceptance | [Electron shell spec](specs/2026-12-12-electron-shell.md), the [equipment pages spec](specs/2026-12-22-equipment-pages.md) for the look and the pages, with the decisions of the [dark mock port spec](specs/2026-12-05-dark-mock-to-swiftui.md) and the [redesign spec](specs/2026-11-20-spacevibe-redesign.md) it carries over (the v5 spec is historical) |
| Interface and vocabulary decisions (`D<n>`) | [Linear identity ledger](specs/2026-11-06-spacevibe-linear-identity-decisions.md) |
| Core, rename, distribution and licence decisions (`SV<n>`) | [SV ledger](specs/2026-11-07-core-port-and-spacevibe-identity-decisions.md) |
| Product requirements, acceptance criteria AC1 to AC10, SV traceability | [product spec](specs/2026-11-02-spacevibe.md) |
| The Go core, one page per subsystem, and the shell-to-core protocol | [internals index](internals/README.md) |
| How much review a pull request needs and how to run it; what a review flags | [review guide](operations/review.md); [REVIEW.md](../REVIEW.md) |
| Releasing (no release path yet) | [release runbook](operations/release.md) |
| The public site | [site/README.md](../site/README.md); requirements and deploy gates in the [landing spec](specs/2026-11-05-spacevibe-landing.md) |
| Backlog of proposals, one section per domain ("backlog landing" means its Landing section) | [BACKLOG.md](BACKLOG.md) |

[DESIGN-LANGUAGE.md](DESIGN-LANGUAGE.md) is this repo's `DESIGN.md` under the owner's global FE-rules (`~/.claude/rules/frontend.md`, skill `kyant-ui-rules`). Where it or [PRODUCT.md](../PRODUCT.md) differs from them, this repo wins; the icon sets were one such case (D72), until PT8 moved the frame to the one library Lucide ([port spec](specs/2026-12-05-dark-mock-to-swiftui.md)), which the Electron shell draws through `lucide-react`.

## Specs and plans

A spec owns requirements and acceptance; a plan owns tasks, progress, verification and handoff, and links to its spec instead of copying it. Each record's own `Status` line is the truth; this table only says where to look. Paths are not renamed; the one exception was 2026-11-22, when the former product name left every file name (SV9).

| Feature or track | Spec | Plan | State |
| --- | --- | --- | --- |
| Go core, protocol, rename, release gates | [product spec](specs/2026-11-02-spacevibe.md), [SV ledger](specs/2026-11-07-core-port-and-spacevibe-identity-decisions.md) | [go-core](plans/2026-11-07-go-core-and-spacevibe-identity.md) | active: built, the owner's checks and gates open |
| Interface v5 | [v5 spec](specs/2026-11-06-spacevibe-design-language-v5.md) | [UI v5 build](plans/2026-11-07-spacevibe-ui-v5-build.md) | historical: the v5 shell was deleted on 2026-11-30 (RB-X1); the frame replaced it |
| Settings | [spec](specs/2026-11-04-spacevibe-settings.md) | [plan](plans/2026-11-04-spacevibe-settings.md) | built in SwiftUI, deleted with that shell on 2026-12-12 (EL3); the Electron page is in the equipment pages spec |
| Session glance widget | [spec](specs/2026-11-19-session-glance-widget.md) | [plan](plans/2026-11-19-session-glance-widget.md) | active: the SwiftUI widget was deleted 2026-12-12; to be rebuilt as an Electron window (EL5) |
| Limit reset countdown | [spec](specs/2026-11-19-limit-reset-countdown.md) | the widget plan (its task GL-T13) | active |
| App-wide redesign (macOS frame, v2) | [spec](specs/2026-11-20-spacevibe-redesign.md) | [build plan](plans/2026-11-21-spacevibe-redesign-build.md) | built in SwiftUI and deleted with that shell on 2026-12-12 (EL3); its decisions carry into the Electron shell; wire cleanup open as BL-CUT-5 and BL-CUT-6 |
| Support for ten CLIs | [spec](specs/2026-11-19-multi-cli.md) | [plan](plans/2026-11-19-multi-cli.md) | decided 2026-11-19; the first build (PR #5) was closed unmerged, being ported onto `cliregistry`, next MC-P0 |
| Skills and Subagents rework, and the base rules it brings (Tag, chip, blocks; its "no SF Mono" does not hold for the Electron app) | [spec](specs/2026-11-24-skills-subagents-rework.md) | none yet; the mock's history is in the redesign build plan | decided 2026-11-24 on the mock; nothing built |
| Equipment pages in the new look (EP, SF, SB, SA, HK, RL, MS, LB, LM, US) | [spec](specs/2026-12-22-equipment-pages.md) | none (status in the spec) | active: the frame and every page are built |
| Electron shell replacing SwiftUI (EL1–EL6) | [spec](specs/2026-12-12-electron-shell.md) | none (status in the spec) | decided 2026-12-12; on `main`: layer 1 (the `app/` scaffold, core client, preload bridge, frame skeleton), shadcn themed to the dark mock, and layer 2 (SwiftUI shell deleted, scripts moved onto `app/`), then the pages of the equipment pages spec |
| Redesign fixes before the owner's eye pass (backlog BL4, BL1, BL3, BL2) | the [redesign spec](specs/2026-11-20-spacevibe-redesign.md) | [eye-readiness plan](plans/2026-11-23-redesign-eye-readiness.md) | built in SwiftUI (merged 2026-12-04) and deleted with that shell on 2026-12-12 |
| Port of the approved dark mock set to SwiftUI (2026-12-05) | [spec](specs/2026-12-05-dark-mock-to-swiftui.md) | none (plans retired; status in the spec) | SwiftUI build superseded by the Electron shell spec on 2026-12-12; its look decisions (PT…) still apply |
| Design system of the redesign | [spec](specs/2026-11-21-spacevibe-design-system.md) | the redesign build plan (RB-S1, RB-S4) | built in SwiftUI and deleted with that shell on 2026-12-12; the Electron tokens live in `app/src/renderer/src/styles/globals.css` |
| Clean | [spec](specs/2026-11-18-clean.md), absorbed by the redesign spec | none | draft |
| Tokens page | [product spec, "Tab: Tokens"](specs/2026-11-02-spacevibe.md#tab-tokens) | [plan](plans/2026-11-03-spacevibe-tokens.md) | core and page built as US1 in the equipment pages spec; T7 (parity on real logs) and T8 open |
| Landing page | [spec](specs/2026-11-05-spacevibe-landing.md) | none | built 2026-11-22, backlog round built 2026-11-23 and approved by eye on its review 2026-11-24; LP-A6 beside the app and the deploy gates open |
| Internals pages | none | [plan](plans/2026-11-07-spacevibe-internals-docs.md) | active: the owner's check open |
| Agents settings panels | [spec](specs/2026-11-05-spacevibe-agents.md) | [plan](plans/2026-11-05-spacevibe-agents.md) | on hold, partly superseded, not built |
| Product record rewrite (PRODUCT.md, GLOSSARY.md) | [spec](specs/2026-12-14-product-rewrite.md) | none | decided 2026-12-14; the docs are rewritten and every page is built; installing equipment, choosing agents and reading more than Claude Code and Codex are not |

Frozen and historical records were removed from the tree on 2026-11-22 and live in git history (last present at `a5b36cc`): the 2026-11-03 design-language spec (superseded by v5, D73) and the plans Electron, SwiftUI, design language v2 to v4, Limits, site landing, launch, review fixes, Swift review fixes and docs normalization. A link to one of them from a remaining record is plain text marked "record removed".

## Templates

A new spec, in `docs/specs/YYYY-MM-DD-<slug>.md`:

```markdown
# Winch: <topic>

Date: YYYY-MM-DD
Status: <draft | decided | built | frozen>, YYYY-MM-DD. <What is and is not built or accepted; for a frozen spec, what replaced it.>
Parent: <PRODUCT.md job or parent spec>. Plan: <link, once one exists>.

## Intent
## Decisions              | ID | Decision | Owner's words |
## Requirements           <PREFIX>-R1 …, each naming the decision IDs it serves
## Acceptance             | Check | Requirement |
## Traceability (W20)     | Decision, quoted | Requirement | Acceptance check |
## Inferred, not decided  lines with no owner decision behind them, each with its source
## Out of scope
```

A new plan, in `docs/plans/YYYY-MM-DD-<slug>.md`:

```markdown
# Winch: <topic>, build plan

Started YYYY-MM-DD. Status: <in progress | waiting for … | historical: completed YYYY-MM-DD, commits …>.
Spec: <link> (<IDs>). This plan does not repeat the requirements.
Checkout: `spacevibe-reins` on `main`, shared with other sessions; commit with `git commit -- <paths>` only.

## Approach
## Tasks          each task names the requirement IDs it serves and the backlog ids (`BL-…`) it closes (AGENTS.md, B10); the owner's eye approval is one final task
## Verification
## Handoff        dated entries: progress, commits, observed verification, what is left

/goal <one line built from the acceptance criteria>
```

The status is two lines at most, the date line and the `Status` line, and it is rewritten when the state changes, not appended to. A record that is superseded says so in its `Status` line with a link to what replaced it; it is never deleted.

## ID namespaces

Short ids repeat across documents. Cite an id together with its document unless it is in the first three rows.

| Id | Owner |
| --- | --- |
| `D<n>` (no hyphen), from `D1` | [Linear identity ledger](specs/2026-11-06-spacevibe-linear-identity-decisions.md) |
| `SV<n>` | [SV ledger](specs/2026-11-07-core-port-and-spacevibe-identity-decisions.md) |
| `B<n>`, `S-R<n>` | [AGENTS.md](../AGENTS.md) |
| `D-<n>` (with a hyphen) | open owner decisions of the [go-core plan](plans/2026-11-07-go-core-and-spacevibe-identity.md) |
| `AC<n>`, `RQ-SV<n>` | [product spec](specs/2026-11-02-spacevibe.md) |
| `V5-R<n>`, `V5-A<n>`, and inside it `S<n>` (mock substitutions), `C<n>` (conflicts), `G<n>` (data gaps) | [v5 spec](specs/2026-11-06-spacevibe-design-language-v5.md) |
| `ST<n>`, `AG<n>`, `CL-…`, `GW…`, `LC…`, `DL<n>` | the Settings, Agents, Clean, glance widget, countdown and frozen design-language specs |
| `RD<n>`, `RD-R<n>`, `RD-A<n>` | [redesign spec](specs/2026-11-20-spacevibe-redesign.md) |
| `SK<n>`, `SK-R<n>`, `SK-A<n>` | [Skills and Subagents rework spec](specs/2026-11-24-skills-subagents-rework.md) |
| `PT<n>`, `PT-R<n>`, `PT-A<n>` | [dark mock port spec](specs/2026-12-05-dark-mock-to-swiftui.md); it cites the scratch mock ledger as "mock D<n>" |
| `BL-<DOMAIN>-<n>` (before 2026-11-23: `BL<n>`, `M<n>`) | [backlog](BACKLOG.md) |
| `MC<n>`, `MC-R<n>`, `MC-T<n>`, `MC-P<n>`, `W-T<n>` | the [multi-CLI spec](specs/2026-11-19-multi-cli.md) and its plan |
| `PD<n>`, `PD-R<n>` | [product record rewrite](specs/2026-12-14-product-rewrite.md) |
| `L<n>` | three owners: the landing spec's ledger, the launch plan's tasks, the Limits plan's tasks |
| `C1` to `C3` | three owners: v5 conflicts, go-core conflicts, the review-fixes plan's owner calls |
| `X1` | three owners: the UI v5 cut-over, the go-core cross-platform task, the workspace rule "one session, one repo" |
| `G1` | two owners: a v5 data gap, a go-core phase |
| `FE-…`, `W<n>`, `F<n>`, and `D0` to `D15` written as "D-rule" | the owner's global rules in `~/.claude`, not this repo |

Write "v5 C1", "go-core plan D-1", "launch plan L8". The global doc rules share the letter D with the ledger: in this repo a bare `D<n>` is always a ledger decision, and a global rule is cited as "D-rule D9" or by its file.
