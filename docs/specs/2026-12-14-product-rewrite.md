# Winch: product record rewrite

Date: 2026-12-14
Status: decided 2026-12-14. PRODUCT.md, GLOSSARY.md, AGENTS.md (S-R5), README.md, the docs map and ledger rows D38, D39, D43 and D46 are rewritten to these decisions; every page is built since 2026-12-25; installing equipment, choosing agents and reading more than Claude Code and Codex are not (see Consequences).
Parent: [PRODUCT.md](../../PRODUCT.md), which this record replaces in full.

## Intent

- **Outcome:** PRODUCT.md describes the product the owner now means: one control panel for every coding agent on the Mac, not a two-CLI cleanup tool.
- **Why:** the owner said the old record was unclear and that an agent designing from it misread the app ("phần PRODUCT của tôi chưa rõ ràng nên bạn chưa hiểu được app"). Later decisions (mock D16, D20, D25, D29; MC4) had never reached it.
- **How it was settled:** a one-question-at-a-time interview on 2026-12-14, asked because the owner said "interview tôi từng câu hỏi 1 để replace lại hoàn toàn PRODUCT.md". Each answer below is the option the owner picked or the words they typed.

"mock D<n>" cites the owner decisions of the scratch mock ledger `~/scratch/spacevibe-reins/2026-11-27-kanu-redesign/decisions.md`, as the [dark mock port spec](2026-12-05-dark-mock-to-swiftui.md#reference) does; a bare `D<n>` is the [Linear identity ledger](2026-11-06-spacevibe-linear-identity-decisions.md).

## Decisions

| ID | Decision | Owner's words |
| --- | --- | --- |
| PD1 | Winch is one control panel for every coding agent on the Mac: what equipment each has, what it may do, what it did and how much usage limit is left. | "Bảng điều khiển agent (Recommended)" |
| PD2 | The product covers the ten agents of MC4; the main pages show at most five pinned agents (found, tracked, pinned as in mock D20). The record says that today the core reads only Claude Code and Codex. The word is "agent", not "CLI" (mock D16). | "10 agent, pin 5 (Recommended)" |
| PD3 | The user is a developer or vibe coder who uses two or more agents daily and installs equipment from GitHub. Winch is open source and the owner is its first user, so the first launch and empty pages must explain themselves. | "Dev dùng nhiều agent (Recommended)" |
| PD4 | The main window is opened per job (after installing, when a session is slow or noisy, when tidying up). The home page is a to-do list (Inbox); the daily glance belongs to the session glance widget. | "Thỉnh thoảng, theo việc (Recommended)" |
| PD5 | Jobs in priority order: 1. Control, 2. Balance, 3. Watch, 4. Clean up. This replaces the order that put Clean up first. | "Kiểm soát, Cân bằng, Theo dõi, Dọn" |
| PD6 | Token and estimated cost history gets its own Usage page, separate from Limits. | "Có trang Usage riêng" |
| PD7 | Equipment is added from a GitHub link, by copying from another agent, or from a folder on the Mac. | "từ github, copy giữ các agent, từ folder trên máy" |
| PD8 | A GitHub install starts only from a link the person pastes. The core downloads that repository or folder once over HTTPS without git and shows the files, bundled scripts and hook commands before installing. Nothing runs, Undo applies, and S-R5 gains exactly this one kind of request; S-R4 is unchanged. | "Dán link, xem trước rồi cài (Recommended)" |
| PD9 | MCP servers are shown and writable: turned on or off, removed, copied between agents, with Undo. Secrets in their environment travel with a copy but are never shown. This replaces "MCP servers are never written". | "MCP hiện và ghi được" |
| PD10 | The voice is neutral: facts and figures, no advice; the person decides. This replaces "Direct, tidy, a little opinionated". | "Trung tính, chỉ báo" |
| PD11 | A row reports state; its fix shows on hover or click of that row. No standing call to action such as an always-visible "Review 9". | "Hiện khi hover hoặc click (Recommended)" |
| PD12 | The page that moves old session logs and caches to the Trash is named Storage; "Clean up" names only job 4. | "Đổi trang thành \"Storage\" (Recommended)" |
| PD13 | The draft as a whole, in one change with GLOSSARY.md, AGENTS.md S-R5 and these ids. It includes the lines listed to the owner as carried over from the old record (usage is evidence, cost is an estimate, nothing is executed, colour and datum rules, anti-references, read-only plugin items, Trash not delete, masked secrets, accessibility, distribution) and as derived by the agent: the job-to-page map, Inbox in job order, no GitHub catalog, permission rules stay Claude Code's, model settings, `CLAUDE.md` and `AGENTS.md` are never written, and an agent has an item when it can read it (mock D25). | "ok gom hết vào một PR đi" |

## Requirements

- PD-R1. PRODUCT.md is replaced by a record built from PD1 to PD13 and cites them.
- PD-R2. GLOSSARY.md uses "agent" for Claude Code, Codex and the others, defines found, tracked, pinned, equipment, MCP server, Inbox, Usage, Storage and Clean up, and redefines Missing by PD13 (PD2, PD6, PD9, PD12, PD13).
- PD-R3. AGENTS.md S-R5 names the GitHub link download as the second planned request (PD8), and the AGENTS.md and README.md summaries no longer say two CLIs only or "never writes MCP servers" (PD2, PD9).
- PD-R4. The identity ledger marks D38 superseded by PD5, and D39, D43 and D46 superseded where PD2 and PD13 change the word "agent" and the Agents page.

## Acceptance

| Check | Requirement |
| --- | --- |
| `bash ~/.claude/scripts/docs-anchors.sh <repo>` reports no new failure | PD-R1 to PD-R4 |
| `scripts/check-english.sh` passes on PRODUCT.md, GLOSSARY.md and the changed lines of AGENTS.md and README.md | PD-R1 to PD-R3 |
| No living doc outside specs and internals still states the old job order, "two CLIs only" as the product, or "never writes MCP servers" (grep) | PD-R1, PD-R3 |

## Consequences, not built

Each needs its own spec or backlog item before code:

- The core reads eight more agents (MC4, the multi-CLI plan) and learns found, tracked and pinned.
- MCP servers in the core: read, write, copy with hidden secrets, journaled Undo (PD9).
- Install from a GitHub link and from a folder, with the preview (PD7, PD8); the network boundary in the shell's Content-Security-Policy and the core.
- A Usage page (PD6); the sidebar's Clean becomes Storage (PD12); an MCP page or section (PD13 map).
- The Stitch drafts of 2026-12-14 (Inbox, Review, Skills) lead with "never ran" and an always-visible cobalt "Review 9"; they no longer match PD5 and PD11 and are redrawn before any approval.
- The internals pages keep describing the two agents the core reads today; they change with the code.
- SECURITY.md describes what counts as a vulnerability in the app as built; its write and network lines change when MCP writes (PD9) and the GitHub download (PD8) ship.

## Out of scope

- App and core code, the site, and the internals pages.
- Specs and plans that cite the old job order: they are task records and keep their own history.
