# Backlog

Candidate UI/UX improvements, bug fixes, refactors and feature upgrades for Winch, grounded in the Electron shell (`app/`), the Go core (`core/`) and the public page (`site/`). Items here are **uncommitted proposals**, not promises or release dates. Move an approved item into a spec under `docs/specs/` (or a task in the owning plan under `docs/plans/`) before building. The commit that ships an item ticks it here and names it in a `Backlog:` line of its message ([AGENTS.md](../AGENTS.md), B10); a ticked item stays in the file, so its number is not taken again.

Many items were written for the SwiftUI shell, which was deleted on 2026-12-12 (EL3). On 2026-12-25 the open items of Frame, Components, Skills and Subagents, Hooks, Rules, Limits, Undo and Journal, Glance, Store and performance, Cut-over and wire, and Landing were checked against the code on `main`. A Swift file named in an item is in git history only.

## How this file is organised

- **One section per domain.** A domain is a page of the app ([GLOSSARY.md](../GLOSSARY.md) names), a shared layer, or a part of the repo. A request such as "backlog landing" or "check backlog rules" means every open item of that section, and nothing outside it. The table under "Domains" lists each section and the other names it answers to.
- **One item is one change.** It ships and is checked alone, in one PR. An item that needs "and" in its title is two items.
- **Where an item goes.** Under the domain where the user sees the change. A shared building block goes under Components; a change nobody sees goes under Store and performance or Cut-over and wire.
- **Ids are `BL-<DOMAIN>-<n>`.** A number is never reused or renumbered; a new item takes the next number of its section. `from BL4` or `from M1` names the bundle the item was cut from on 2026-11-23, when the file was split by domain.
- **Tags, in this order:** priority, size when it is not small, type, then `decision` or `blocked`.
  - Priority: `P1` quick win, `P2` core upgrade, `P3` big bet, `P4` later or not ranked. The priorities of the Landing section and of every `refactor` item cut from the old housekeeping list are the splitting agent's proposal, not an owner decision.
  - Size: an item is small unless it says `M` or `L`.
  - Type: `bug`, `ui`, `feature`, `copy`, `a11y`, `perf`, `seo`, `test`, `refactor`.
  - `decision`: the owner settles it before anyone builds; the line names the decision id it touches. `blocked`: it waits for the named item or gate.
- **An item has two lines.** The title line, then what is wrong today and, after `→`, what to do. "The audit recorded the fix only" means nobody wrote down what is wrong: confirm it in the code before building.

## Rules for items here

- Follow Winch's core principles in [PRODUCT.md](../PRODUCT.md), [GLOSSARY.md](../GLOSSARY.md) and [AGENTS.md](../AGENTS.md) (`S-R1`–`S-R6`): local-only data, honest numbers (never `0` for `Unmeasurable`), nothing executed, Undo on every write (except `Stop`), and the shell owns presentation while the Go core owns reads, writes and locks.
- Do not duplicate work already shipped on `main`. When an item changes an earlier decision (`D<n>`, `RD<n>`, `DS-R<n>`) or overlaps with an open issue (such as [#8](https://github.com/spacevibe-lab/winch/issues/8)), tag it `decision` so the owner decides before implementation.

## Domains

| Section | Ids | Also called | Covers |
| --- | --- | --- | --- |
| [Frame](#frame) | `BL-FRAME` | shell, toolbar, sidebar, keyboard | The window frame, sidebar, keyboard focus and menu commands |
| [Components](#components) | `BL-COMP` | design system, surfaces, controls | Shared controls, surfaces and tokens in `app/src/renderer/src/components` and `styles` |
| [Inbox](#inbox) | `BL-INBOX` | findings | The Inbox page and its inspector |
| [Skills and Subagents](#skills-and-subagents) | `BL-SKILLS` | equip, subagents, usage | The two list pages, their inspector, and usage evidence |
| [Hooks](#hooks) | `BL-HOOKS` | | The Hooks page and its inspector |
| [Rules](#rules) | `BL-RULES` | permissions | The Rules page, its grid, sheet and read-only Codex page |
| [Clean](#clean) | `BL-CLEAN` | | The Clean page |
| [Limits](#limits) | `BL-LIMITS` | windows, status line | The Limits page |
| [Activity](#activity) | `BL-ACT` | sessions, failures | The Activity page, sessions and failures |
| [Settings](#settings) | `BL-SET` | | The Settings page and the Journal window |
| [Undo and Journal](#undo-and-journal) | `BL-UNDO` | journal | Undo, the write toast and the Journal |
| [Glance](#glance) | `BL-GLANCE` | widget | The glance widget; deleted with the SwiftUI shell, to be rebuilt (EL5) |
| [Tokens](#tokens) | `BL-TOKENS` | cost history | The token and estimated cost history |
| [Instructions](#instructions) | `BL-INSTR` | `CLAUDE.md`, `AGENTS.md` | Showing instruction files, read-only; not built yet |
| [Store and performance](#store-and-performance) | `BL-PERF` | perf, RPC | The shell's reads, the core connection and wasted work in the core |
| [Cut-over and wire](#cut-over-and-wire) | `BL-CUT` | v5 removal, `RB-X1` | Cleaning what the deleted v5 shell left in the wire schema |
| [Landing](#landing) | `BL-LAND` | landing page, site, `winch.spacevibe.dev` | The public page in `site/` |

---

## Frame

- [x] **BL-FRAME-1** Toolbar spans the full width right of the sidebar (`RD57`) · `P1` `ui` · from BL1
  - Superseded 2026-12-05 by the dark mock's skeleton (PT-R3): the toolbar is gone; the page header sits in the main column and the panel starts under it in `AppFrame.swift`.
- [x] **BL-FRAME-2** Inspector button has its own glyph · `P1` `ui` · from BL1
  - Superseded 2026-12-05 by PT-R3: the inspector button is gone; the panel is docked from 1100 pt and a sheet with its own close button below.
- [ ] **BL-FRAME-3** List keeps keyboard focus after a page switch or a closed overlay · `P1` `bug` · from BL3
  - No page takes the focus when it opens ([App.tsx](../app/src/renderer/src/App.tsx)), so after `⌘1` to `⌘9` or a click in the sidebar `↑/↓` do nothing until the list has the focus. → Give the focus to the list of the page that opens, and check that a closed dialog gives it back.
- [x] **BL-FRAME-4** Selected row scrolls into view · `P1` `bug` · from BL3
  - None of the 8 redesign pages wraps its list in `ScrollViewReader`, so arrow traversal and glance widget deep links never bring the selected row into view. → Add `ScrollViewReader` with `scrollTo(selection)` to all 8 lists. Shipped with the Electron pages ([#22](https://github.com/spacevibe-lab/winch/pull/22), [#28](https://github.com/spacevibe-lab/winch/pull/28), [#36](https://github.com/spacevibe-lab/winch/pull/36), [#42](https://github.com/spacevibe-lab/winch/pull/42), [#49](https://github.com/spacevibe-lab/winch/pull/49)): the lists of Skills, Subagents, Hooks, Rules, Activity and MCP servers scroll the selected row into view.
- [x] **BL-FRAME-5** Glass sidebar cutout animates with the sidebar on `⌃⌘S` · `P1` `ui` · from BL2
  - The audit recorded the fix only. → Sync the Glass sidebar cutout animation with the sidebar toggle. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); the Electron sidebar is one solid column that does not collapse.
- [ ] **BL-FRAME-6** No traffic-light clearance in full screen · `P1` `ui` · from BL2
  - [Sidebar.tsx](../app/src/renderer/src/Sidebar.tsx) always keeps its 28 px row for the window buttons, also in full screen, where macOS hides them. → Drop the row in full screen.
- [ ] **BL-FRAME-7** Sidebar items show their shortcut, and the Inbox count says what it means · `P2` `ui` · from BL7
  - `⌘1` to `⌘9` open the pages ([App.tsx](../app/src/renderer/src/App.tsx)), but nothing in [Sidebar.tsx](../app/src/renderer/src/Sidebar.tsx) shows them, and the Inbox count has no hint. → Add a hint per item with its shortcut, and say what the count is.
- [ ] **BL-FRAME-8** Hide `0` counts in the sidebar · `P2` `ui` `decision` (`RD10`) · from BL7
  - In the Electron sidebar only the Inbox carries a count, and it is hidden at 0 ([Sidebar.tsx](../app/src/renderer/src/Sidebar.tsx)); no recorded decision says so. → Owner call: keep it that way and close the item, or show the 0.
- [ ] **BL-FRAME-9** `⌘K`: a Command Palette or nothing · `P2` `feature` `decision` (`RD39`, [GLOSSARY.md](../GLOSSARY.md)) · from BL7
  - The Electron app has no Command Palette, and `⌘K` does nothing in it; Inbox `Keep` is a button. → Owner call: build a Command Palette on `⌘K`, or drop the idea for good.
- [x] **BL-FRAME-10** Window button observer is released · `P4` `refactor` · from housekeeping
  - The audit recorded the fix only. → Add `deinit { stopObserving() }` to `FrameWindowButtons.swift`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and `FrameWindowButtons.swift` with it.

## Components

- [x] **BL-COMP-1** One `PageHeader`, aligned to the top (`RD58`) · `P1` `ui` · from BL1
  - Superseded by the dark mock port (PT-R4): every page's hero row is `HeroTileRow`, aligned to the top, and `PageHeader` is deleted.
- [x] **BL-COMP-2** Hero line height and gap · `P1` `ui` · from BL1
  - The audit recorded the fix only. → Raise `TypeRole.hero` line height from `44` to `48` in `TypeRole.swift` and the `PageHero` gap from `step2` to `step4`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); the text sizes are the tokens of [globals.css](../app/src/renderer/src/styles/globals.css).
- [x] **BL-COMP-3** One surface per popover · `P1` `ui` · from BL2
  - Shipped with the overlays of the dark mock port (layer 4a): every menu is a `MenuCard` placed by `.anchoredOverlay(...)`, so no system popover adds its own chrome.
- [x] **BL-COMP-4** Solid inspector stands on `groupSurface` (`DS-R1`) · `P1` `ui` · from BL2
  - `FrameSurfaces.swift` paints the Solid-look inspector with `canvasSurface`, so `tileLogoDisc` and `tileCheckDisc` read as mismatched stickers. → Use `ColorRole.groupSurface`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); the panel has one ground, and there is no Solid or Glass look.
- [x] **BL-COMP-5** Glass stays on the sidebar, toolbar and overlays (`DS-R8`) · `P1` `ui` · from BL2
  - `PushButtonStyle.swift` and `FrameSegmentedControl.swift` gate `.glassEffect` on control size only, which leaks Glass into `DialogSheet`, `PerCLISheet` and `SettingsPanes`. → Add `@Environment(\.controlSurface)` (`.toolbar` or `.content`, default `.content`; only `FrameToolbar` sets `.toolbar`) and make `FrameGlassSurface` paint `solid` when `when: false`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); the Electron app has no Glass.
- [ ] **BL-COMP-6** Cards have a stronger edge under Increase Contrast · `P1` `a11y` · from BL2
  - [globals.css](../app/src/renderer/src/styles/globals.css) has no `prefers-contrast` rule, so a card keeps its 8% hairline under Increase Contrast. → Give the hairline tokens a stronger value there.
- [x] **BL-COMP-7** Sticky group headers have a bottom hairline · `P1` `ui` · from BL2
  - The audit recorded the fix only. → Add a bottom hairline to sticky `RowGroup` headers. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); no group header is sticky in the Electron lists.
- [ ] **BL-COMP-8** Search field has a clear button · `P1` `ui` · from BL3
  - The search fields of the list pages have no `×`, and `Esc` in one does not clear it. → Add the `×` and clear on `Esc`.
- [x] **BL-COMP-9** Focus bar fits round controls · `P1` `ui` · from BL3
  - `FocusBar.swift` clips the 3 pt bar into a thin crescent on `.capsule` and circular buttons. → Adjust the `FocusBarMark` geometry for those shapes. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); focus is a ring that follows the corner of its control.
- [x] **BL-COMP-10** Switch reaches the minimum hit height (`DS-R5`) · `P1` `a11y` · from BL3
  - `FrameSwitch.swift` is `20 pt` tall; the minimum is `24 pt`. → Wrap it in a `28 pt` hit cell with hover and press states. Closed with the Electron [switch](../app/src/renderer/src/components/ui/switch.tsx): it is drawn 18.4 px tall and its hit area reaches 8 px further above and below.
- [ ] **BL-COMP-11** `StatusBadge` primitive · `P2` `M` `ui` `decision` ([#8](https://github.com/spacevibe-lab/winch/issues/8), `RD15`, `RD-R2`, `RD-R12`, `RD48`, `DS-R10`) · from BL6
  - The SwiftUI files are gone, and LB4 in the [equipment pages spec](specs/2026-12-22-equipment-pages.md) now draws a state on a row as an icon with one short word; issue #8 is still open and describes the deleted shell. → Owner call: close the item together with the issue, or say what a badge should still do.
- [x] **BL-COMP-12** Per-CLI inspector rows replace the boxed tiles · `P2` `M` `ui` `decision` (`RD53`, [#8](https://github.com/spacevibe-lab/winch/issues/8)) · from BL6
  - `CLITileGrid.swift` packs 5 overlapping layers into `72×60 pt` boxes with `2 pt` padding and clips large counts. → Compact rows, `[Logo 16] Name | ShareMeter + full count | Switch/Toggle`, in line with the bar comparison in [PRODUCT.md](../PRODUCT.md). Shipped with the Electron panel ([#22](https://github.com/spacevibe-lab/winch/pull/22), [#37](https://github.com/spacevibe-lab/winch/pull/37)): one line per agent with its logo, name and folder, a bar with the full count, and Add.
- [x] **BL-COMP-13** `CLILegend` explains every mark · `P2` `ui` · from BL9
  - `CLILegend` in `PopoverPanel.swift` explains only `via` and `Unmeasurable`. → Add the amber `Never ran` dot, the read-only lock, the `Not supported` dash, the dimmed `Off` state and the `Last copy` note. Superseded by LB1: there is no legend, and the pointer hint of each logo and lock says what it means.
- [x] **BL-COMP-14** CLI toggle strip grows with its lines · `P3` `ui` · from BL13
  - `CLILogoToggle.swift` was deleted with the Skills body of the dark mock port; the row's agent strip is now `AgentLogoStrip` in a fixed 40 pt row. → Check that strip at 11 or more agents, or close the item. Closed by LB8 ([#48](https://github.com/spacevibe-lab/winch/pull/48)): the agents that do not fit are "+N", with their names and figures in its hint.
- [x] **BL-COMP-15** One icon renderer · `P4` `refactor` · from housekeeping
  - `FrameGlyph.swift` duplicates the icon rendering. → Collapse it into `WinchIcon(frame:size:)` and restore `.accessibilityAddTraits(.isImage)`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); every icon is Lucide through `lucide-react`.
- [x] **BL-COMP-16** `FrameRowAction` carries a loading state · `P4` `refactor` · from housekeeping
  - `HooksRowActionButtons` duplicates `FrameRowActions.swift`, and the Activity row `Stop…` gives no loading feedback. → Add `isLoading: Bool = false` to `FrameRowAction`, delete the two duplicates, and use it on `Stop…`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3). `RowAction` in [cells.tsx](../app/src/renderer/src/equipment/cells.tsx) is the one row action of the equipment lists and is off while a write runs; Stop is off while one runs.
- [ ] **BL-COMP-17** One line for a failed refresh, with `Try Again` · `P4` `refactor` · from housekeeping
  - A failed first read shares `Note`, but the line "may be out of date" with its Try Again is written again on Limits, Activity, Usage, Inbox and in `Notices` of [page-parts.tsx](../app/src/renderer/src/equipment/page-parts.tsx). → Make it one component.
- [ ] **BL-COMP-18** One helper that words an age · `P4` `refactor` · from housekeeping
  - Copying and paths have one helper each (`copyText`, `shortPath`), but an age is worded by several: in [activity-rows.ts](../app/src/renderer/src/activity/activity-rows.ts), [limit-rows.ts](../app/src/renderer/src/limits/limit-rows.ts), [item-rows.ts](../app/src/renderer/src/equipment/item-rows.ts), [usage-rows.ts](../app/src/renderer/src/usage/usage-rows.ts), the Inbox and the sidebar. → Share one where the wording is the same.
- [x] **BL-COMP-19** `CleanWording.sentence` lives in shared wording · `P4` `refactor` · from housekeeping
  - The audit recorded the fix only. → Move it out of `Clean/` into the shared wording. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and `CleanWording` with it.
- [x] **BL-COMP-20** `RowTableHead` on Skills, Subagents, Hooks and Rules · `P4` `refactor` · from housekeeping
  - The audit recorded the fix only. → Adopt `RowTableHead` on those lists. Shipped with the Electron lists ([#22](https://github.com/spacevibe-lab/winch/pull/22), [#28](https://github.com/spacevibe-lab/winch/pull/28), [#36](https://github.com/spacevibe-lab/winch/pull/36)): each has a row of column names.
- [x] **BL-COMP-21** Same `.rowStripe` parity on every list · `P4` `ui` · from housekeeping
  - Activity stripes differ from Skills, Hooks and Rules. → Normalize the parity. Superseded by LB1: no list has stripes.
- [x] **BL-COMP-22** `.pending` looks the same in both usage cells · `P4` `ui` · from housekeeping
  - `SessionsCell.swift` was deleted with the Skills body of the dark mock port; Skills and Subagents draw `.pending` as skeleton rows, and `RunsCell` rendered it differently. → Align them. Shipped with the Hooks body of the dark mock port: `RunsCell` is deleted and a Hook row draws `.pending` as a skeleton block too.
- [x] **BL-COMP-23** Pace tick lives in `ShareMeter` · `P4` `refactor` · from housekeeping
  - `WindowMeter` draws its own pace tick. → Merge it into `ShareMeter.swift`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); only the bar on Limits has a tick, drawn in [LimitList.tsx](../app/src/renderer/src/limits/LimitList.tsx).
- [x] **BL-COMP-24** Button size reaches the label through the environment · `P4` `refactor` · from housekeeping
  - The audit recorded the fix only. → Propagate `PushButtonStyle.Size` into `PushButtonLabel` via `@Environment`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); a button and its label are one component.
- [x] **BL-COMP-25** `StatusBanner` surface and progress · `P4` `bug` · from housekeeping
  - `StatusBanner.swift` mishandles `.groupSurface()` and `progress: nil`. → Fix both. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and the component with it.
- [x] **BL-COMP-26** `InspectorFact.id` is unique · `P4` `bug` · from housekeeping
  - The audit recorded the fix only. → Make `InspectorFact.id` unique. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and the component with it.
- [x] **BL-COMP-27** `InspectorTitle` aligns to the top · `P4` `ui` · from housekeeping
  - The audit recorded the fix only. → Align `InspectorTitle` to `.top`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); the panel title is one line that is cut at the end.
- [x] **BL-COMP-28** Text input takes its corner from the look · `P4` `refactor` · from housekeeping
  - The audit recorded the fix only. → Use `RadiusRole.controlCorner(look)` in `TextInputField.swift`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and the component with it.

## Inbox

- [x] **BL-INBOX-1** Keeping the first Balance finding no longer hides the rest · `P1` `bug` · from BL4
  - One Balance finding was picked before the kept ones were filtered out, so keeping it hid every other gap. Shipped 2026-12-25: one finding for each kind an agent lacks, each kept on its own.
- [x] **BL-INBOX-2** Selected row does not draw `Keep` over the evidence · `P1` `bug` · from BL4
  - A selected row in `FindingRowContent.swift` drew a transparent `Keep` over the `evidence` column. Shipped 2026-12-05: the dark mock's Inbox rows carry no buttons; Keep sits in the panel.
- [x] **BL-INBOX-3** `Remove` selects the next row · `P1` `bug` · from BL4
  - `Remove` jumped back to the first row. Shipped 2026-12-25: after Keep or Remove the focus goes to the row that takes the place of the one that left.
- [ ] **BL-INBOX-4** Inbox and Skills share one inspector · `P2` `M` `refactor` · from BL9
  - `InboxPanel.swift` now draws Skills' agent rows (`EquipPanelFacts.agents`) and offers Keep and Remove on every kind, but it still drops `SharedFileConfirmation` ("Copy first, then remove") and spins every agent row of the item on one click. → Share one tile-toggle handler with `EquipPanel.swift`.
- [ ] **BL-INBOX-5** `Balance is off` opens Settings · `P2` `ui` · from BL9
  - `InboxListCard.swift` says nothing when Balance is off (fewer than two pins), so the owner cannot tell why no Balance group shows. → Add an `Open Settings › CLIs` line.
- [ ] **BL-INBOX-6** Remove dead `InboxWording.removableMembers` · `P4` `refactor` · from housekeeping
  - Nothing calls it. → Delete it.

## Skills and Subagents

- [x] **BL-SKILLS-1** `Space` ticks a row · `P1` `bug` · from BL3
  - `EquipListCard.swift` now ticks the selected row on `Space` in select mode, as Inbox and Clean do.
- [x] **BL-SKILLS-2** `Clear Selection` is reachable · `P1` `bug` · from BL4
  - Ticking now happens in select mode (`EquipListCard.swift`); the header's `Done` and the review's `Cancel` leave it, but no control clears the ticks while staying in select mode. → Decide whether `Done` covers it, or add a clear control to the review panel. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); the Electron pages have no select mode, so there are no ticks to clear.
- [x] **BL-SKILLS-3** Empty `Never ran` filter says the right thing · `P1` `copy` · from BL4
  - With no row under `Never ran`, `EquipListModel.swift` states "No Skill is loaded by these CLIs." → Say that every item of that kind has run. Closed with the Electron page ([#37](https://github.com/spacevibe-lab/winch/pull/37)): the sentence is gone, and a figure of 0 cannot be opened.
- [x] **BL-SKILLS-4** `Never ran` count shows once · `P2` `ui` `decision` ([#8](https://github.com/spacevibe-lab/winch/issues/8), `RD15`, `RD-R2`, `RD-R12`, `RD48`) · from BL6
  - Skills and Subagents stack about 234 pt of chrome before row 1, repeat `N never ran` in `PageHero` and in `GroupHead` (against "a number shows once" in [PRODUCT.md](../PRODUCT.md)), and put `Never ran N` right above the most used rows in `All`. → Remove the repeated count on list pages; the 40 pt hero stays on Clean and Limits. Closed by LB4 and LB5 ([#37](https://github.com/spacevibe-lab/winch/pull/37)): the count stands once, in the strip of figures, and the list is grouped by what is missing.
- [ ] **BL-SKILLS-5** Figures follow the search · `P2` `bug` · from BL6
  - LB4 made the figures the filter, so they no longer combine with an agent. They still ignore the search: with a word typed, a figure is not the number of rows a click on it lists ([ItemPage.tsx](../app/src/renderer/src/equipment/ItemPage.tsx)). → Count within the search.
- [ ] **BL-SKILLS-6** The log scan shows its progress · `P2` `ui` · from BL8
  - The core sends `usage/progress`, but no page listens to it; the subtitle says only "Scanning session logs…" ([ItemPage.tsx](../app/src/renderer/src/equipment/ItemPage.tsx)). → Show `done / total` there.
- [x] **BL-SKILLS-7** `Never ran` names its evidence window · `P2` `ui` · from BL8
  - `FrameStore` discards `UsageResult` (`sessions`, `windows.oldest/newest`, `files`), so the user cannot see what `Never ran` was counted across. → Show a quiet footnote, for example "Counted across 1,240 sessions since Oct 2025". Shipped with the Electron page ([#22](https://github.com/spacevibe-lab/winch/pull/22)): the subtitle says "Usage from logs since <day> · N sessions scanned".
- [ ] **BL-SKILLS-8** Daily usage sparkline in the inspector · `P2` `ui` · from BL8
  - [cli-cells.go](../core/internal/inventory/cli-cells.go) already sends `cliCells[].days`; [DetailPanel.tsx](../app/src/renderer/src/equipment/DetailPanel.tsx) shows the sessions per agent and never the days. → Add a compact chart, as the Hooks panel has. No core change.
- [ ] **BL-SKILLS-9** `Show in Finder` per file · `P2` `ui` · from BL9
  - The Electron app cannot show a file in Finder at all; the panel only writes the folder of each agent. → Add it to the main process and offer it for each file.
- [ ] **BL-SKILLS-10** Read-only preview of `SKILL.md` and subagent files · `P2` `M` `feature` · from BL9
  - The user cannot read a skill or subagent file from the app. → Open `item.file`, and add a collapsible local read-only markdown preview.
- [x] **BL-SKILLS-11** `Missing in pinned` filter · `P3` `feature` `decision` (`RD22`) · from BL13
  - At 100 or more items and 3 to 10 CLIs, Balance is hard to scan: Inbox shows one Balance finding and the lists have no such filter. → Add "Missing in pinned" (or "Missing in <CLI>"). Shipped with the Electron page ([#22](https://github.com/spacevibe-lab/winch/pull/22), [#37](https://github.com/spacevibe-lab/winch/pull/37)): the strip has "Missing in <agent>" for each agent that lacks something.
- [x] **BL-SKILLS-12** Sortable column heads · `P3` `feature` `decision` (`RD22`) · from BL13
  - The `Sessions ▾` head looks sortable and does nothing. → Make `Sessions`, `Last ran` and `Name` sort on click. Shipped with the Electron page ([#22](https://github.com/spacevibe-lab/winch/pull/22)): Name, Agents (sessions) and Last used sort on a click.
- [ ] **BL-SKILLS-13** Hide read-only rows under `Never ran` · `P3` `feature` · from BL13
  - Read-only plugin and project rows stand in a group of their own at the end, but still count and show under `Never ran`, and the Where menu cannot be combined with that figure. → Add an optional toggle that hides them.

## Hooks

- [x] **BL-HOOKS-1** Lifecycle strip follows the CLI filter · `P1` `bug` · from BL4
  - `HooksListModel` computed the `LifecycleStrip` nodes across every CLI whatever the filter. → Filter the nodes by the active CLI. Closed by the dark mock port: the strip is gone; the list groups by event under the agent pick.
- [x] **BL-HOOKS-2** An event with no hook does not open a blank list · `P1` `bug` · from BL4
  - A `count == 0` node can be clicked into a blank header with no empty state and no way out. → Disable `0` nodes, or render an empty state with `Show All Events`. Closed by the dark mock port: no strip; a pill or agent pick that leaves no row says so in the list.
- [x] **BL-HOOKS-3** `Script missing` wins over 7-day errors · `P1` `bug` · from BL4
  - `statusLine` let `errorsLastWeek` hide a `dead` hook. → Check `.dead` first. Shipped: a dead Hook carries the missing-script marker in the list and the panel checks dead before failing.
- [x] **BL-HOOKS-4** Sidebar severity matches the rows · `P1` `bug` · from BL4
  - `FrameWorld.swift` marked the sidebar Hooks item `.critical` when the rows were only `neverRan`. → Use `.attention` when no hook is dead. Shipped: the Hooks figure is the dead Hooks (the page's hero), critical only when one is dead.
- [x] **BL-HOOKS-5** 7-day runs and errors sparkline in the inspector · `P2` `ui` · from BL8
  - `cliCells[].last7Days` is on the wire; the Hooks panel (`HooksPanel.swift`) shows only its error total. → Add a compact neutral-bar sparkline. No core change. Shipped with the Electron Hooks page: a 7-day bar chart, errors in amber.
- [ ] **BL-HOOKS-6** Reveal a hook's script in Finder · `P2` `ui` · from BL9
  - The panel names a script only when it is missing ([HookPanel.tsx](../app/src/renderer/src/hooks/HookPanel.tsx)), and the app cannot show a file in Finder. → Show the script paths and reveal the script (needs BL-SKILLS-9).
- [ ] **BL-HOOKS-7** Panels show `timeout`, `async` and `skillOverride` · `P2` `ui` · from BL9
  - The panel says read-only and why, but not `timeout` or `async`, which the core sends ([types.go](../core/internal/inventory/types.go)). The core also sends `skillOverride`, which belongs to a skill, and no page shows it. → Show the first two here and `skillOverride` in the Skills panel.
- [x] **BL-HOOKS-8** List cleans up when it leaves · `P4` `refactor` · from housekeeping
  - `HooksList` had no `.onDisappear` cleanup. → Add it. Shipped: the list card closes the agent menu when it leaves.

## Rules

- [x] **BL-RULES-1** Projects with the same folder name are reachable · `P1` `bug` · from BL4
  - The Project menu matched projects by basename, so `~/work/web` and `~/personal/web` collided. → Each file row of `RulesListCard.swift` is keyed by its full `dir` path.
- [x] **BL-RULES-2** Capabilities grid stays on an empty scope · `P2` `ui` `decision` (`RD-R13`) · from BL10
  - The old list hid the grid when a writable project scope had 0 rules. → `RulesPanel.swift` shows "What this file permits" for every readable file.
- [ ] **BL-RULES-3** A capability row filters the rules behind it · `P2` `M` `feature` · from BL10
  - A `Mixed` capability says only that it has rules for specific paths or commands ([FilePanel.tsx](../app/src/renderer/src/rules/FilePanel.tsx)), and does not show which. → Clicking it filters or highlights its rules.
- [x] **BL-RULES-4** Add sheet warns before a whole-tool `Allow` · `P2` `ui` · from BL10
  - The add sheet did not warn before the write. → [RuleDialogs.tsx](../app/src/renderer/src/rules/RuleDialogs.tsx) shows "Whole tool, no prompt." while the rule is typed, with examples to click.
- [x] **BL-RULES-5** Header CLI summary lines are links · `P2` `ui` · from BL10
  - The `Codex` summary in the header could not be clicked. → Codex is a row of the file list that opens its read-only summary.
- [x] **BL-RULES-6** Project menu flags a project with a wide allow · `P2` `ui` · from BL10
  - "1 in a project" did not say which project. → Each file row shows its wide allows in amber.
- [ ] **BL-RULES-7** Change or remove several rules at once · `P2` `M` `feature` · from BL10
  - The core has `rules.changeVerdicts` and `rules.removeMany`, but the Rules page changes and removes one rule at a time. → Let several rules be picked: one Journal entry, one Undo.
- [ ] **BL-RULES-8** Codex card shows the full settings · `P2` `ui` · from BL10
  - [codex.go](../core/internal/rules/codex.go) returns `profiles`, `granular`, `writableRoots` and `projects`; [CodexCard.tsx](../app/src/renderer/src/rules/CodexCard.tsx) shows the default profile, two counts and no writable folder. → Render them in full.
- [x] **BL-RULES-9** `toggleAll` keeps ticks outside the search · `P4` `bug` · from housekeeping
  - `toggleAll` dropped the ticks the search hid. → It went with the old rule table; `RulesPageState.swift` ticks one rule at a time.

## Clean

- [ ] **BL-CLEAN-1** Lock popover leads to Activity · `P2` `ui` · from BL9
  - Storage shows the core's sentence on every locked row and `Show Sessions` beside the locked caches, which opens Activity unfiltered. → Open Activity with the holding session selected, or list the sessions when there are several (capped at 5).
- [x] **BL-CLEAN-2** `⌘F` search · `P3` `feature` · from BL13
  - Clean has no search. → Enable `⌘F`.
- [x] **BL-CLEAN-3** Equipment rows sort by size · `P3` `ui` · from BL13
  - Rows are not ordered by what they free. → Sort by bytes, descending.
- [x] **BL-CLEAN-4** Clicking a row ticks it · `P3` `ui` · from BL13
  - Only the checkbox ticks. → Let the row body tick too.
- [ ] **BL-CLEAN-5** Log age choice is remembered · `P3` `feature` · from BL13
  - A tick on an agent's logs always starts at 90 days. → Remember the last age picked for each agent.
- [x] **BL-CLEAN-6** Hero is not `0 B` when only dead hooks remain · `P3` `copy` · from BL13
  - With `cleanable == 0 && hooks > 0` the hero reads `0 B`. → Storage lists logs and caches only, so no figure on it counts hooks.
- [x] **BL-CLEAN-7** One log age is text, not a control · `P3` `ui` · from BL13
  - With a single age bucket the page still drew a segmented control with one option. → Every age has its own column on Storage, and an age with no logs shows a dash.
- [x] **BL-CLEAN-8** An interrupted move is said on Storage · `P2` `bug` · from the review of the Storage page
  - A core that dies while it moves files leaves them in `<data>/clean/<slot>` until the next write puts them back; until then the page shows fewer files and no reason, and a move of what is left answers "Nothing is left to move" without putting them back. → `clean.scan` names that folder when no move runs, with a way to put the files back.
- [ ] **BL-CLEAN-9** A moved cache is counted in files · `P3` `copy` · from the review of the Storage page
  - The journal label counts the entries directly in a cache folder, so a cache listed with 400 files can read "Moved 1 file". → Count the files inside, as the scan does.
- [x] **BL-CLEAN-10** An Undo that was cut short can be finished · `P2` `bug` · from the second review of the Storage page
  - A core that dies during the Undo of a move leaves an entry whose next Undo puts the files back but answers that they are no longer in the Trash, each time. → When every listed file is back in its place, mark the entry undone and say so.
- [x] **BL-CLEAN-11** A log written during a move stays · `P2` `bug` · from the second review of the Storage page
  - The age of a log is checked before its usage is saved, and the file is compared only with that later reading, so an old session resumed in between can lose its fresh log to the Trash (Undo brings it back); the `.jsonl.zst` twin of a changed rollout moves alone. → Compare with the size and time of the plan just before each rename.
- [x] **BL-CLEAN-12** A log moved twice keeps its newer usage · `P2` `bug` · from the review of BL-CLEAN-8
  - A log put back by hand from the Trash, resumed and moved again keeps its first archive record, so the usage written since is lost. → Replace a record whose stamp differs, and let Undo and a rollback bring the older one back.
- [x] **BL-CLEAN-13** A cache entry is checked again before it moves · `P3` `bug` · from the review of BL-CLEAN-8
  - A `memory` folder or SQLite file made inside a cache entry after the plan goes to the Trash with it (Undo brings it back). → Run `holdsKeptOut` just before the rename.
- [x] **BL-CLEAN-14** A twin newer than its rollout counts · `P3` `bug` · from the review of BL-CLEAN-8
  - Only the plain rollout's age is read, and a `.jsonl.zst` made after the plan is not seen, so it can be left alone. → Take the age of the newest of the pair and look for both twin names before the rename.
- [ ] **BL-CLEAN-15** A cut-short Undo with a file gone since can be finished · `P3` `bug` · from the review of BL-CLEAN-10
  - The recovery asks only whether something is at each listed path: a restored log its CLI deleted before the next write leaves the entry not undone for good, and a new file at the path of one missing from the Trash folder counts as put back. → Record in the list that the Undo found every file, and trust that instead.
- [ ] **BL-CLEAN-16** Archived usage survives odd files and a change of form · `P3` `bug` · from the review of BL-CLEAN-12
  - The recovery drops the record of a log whose place an unreadable file took; a log moved as `.jsonl` and later as `.jsonl.zst` keeps two records, and the token history reads the older; a record of an older parser is kept when the same log moves again. → Let only a log that can be read stand for its record, and key the records by session form.

## Limits

- [ ] **BL-LIMITS-1** The status-line install command is in the app · `P2` `ui` · from BL11
  - No page offers the status-line install command any more; [SettingsPage.tsx](../app/src/renderer/src/settings/SettingsPage.tsx) copies only the remove command. → Show the install command as text with a copy button; it stays copy-only (`S-R4`, `RD24`).
- [x] **BL-LIMITS-2** Stale readings do not read `Unmeasurable` · `P2` `ui` `decision` (`RD-R2`, `RD30`) · from BL11
  - When every window is stale (over 6 h) the hero tile shows `?` and `Unmeasurable` right above readable rows. → Show "Last reading Nh ago" and the `/usage` refresh hint.
- [x] **BL-LIMITS-3** Countdown and pace note agree · `P2` `bug` · from BL11
  - The 1 s countdown (`41:05`) and the 60 s `isBehind` note (`Faster than time · 42m`) duplicate and drift. → Omit the span from the note while the countdown is active.
- [x] **BL-LIMITS-4** Meter tooltip gives pace figures · `P2` `ui` · from BL11
  - The audit recorded the fix only. → Add concrete pace figures to the meter tooltip.

## Activity

- [x] **BL-ACT-1** `Show Terminal` on a session row · `P1` `bug` · from BL4
  - `ActivityPage.swift` omits `Show Terminal` (`⇧⌘T`) from `actions(for: ActivitySessionRow)`, so the destructive `Stop…` is the only row, context, Item and overlay action on a `Waiting` session. → Add it, first on `Waiting`.
- [x] **BL-ACT-2** No blank line under a tool with no target · `P1` `bug` · from BL4
  - `toolBlock` in `ActivityPageData.swift` appends an empty line when `target` is empty. → Drop it.
- [x] **BL-ACT-3** Failure rows have a tooltip and `Dismiss` in their menus · `P1` `ui` · from BL4
  - The old `ActivityFailuresList.swift` had no hover tooltip and no `Dismiss` in the context and Item menus. → Add `.help` and the action.
- [ ] **BL-ACT-4** A hook failure links to Hooks · `P2` `ui` · from BL9
  - A failed hook in Activity is dead text. → Add `Show in Hooks`. `RD46` stands: no `Show in Limits` on Window findings.
- [x] **BL-ACT-5** Failures has a table head and tab counts · `P2` `ui` `decision` (`RD46`) · from BL11
  - The tab pills now carry their counts (dark mock port, PT-R4); Failures still has no `RowTableHead`, which the dark mock does not draw either. → Decide whether a head is still wanted, or close the item.
- [ ] **BL-ACT-6** Dismissed failures can be restored · `P2` `feature` · from BL11
  - Once the toast expires a dismissed failure is gone. → Add an "N dismissed · Restore" footer.
- [x] **BL-ACT-7** `Copy Command` is honest about a cut command · `P2` `bug` · from BL11
  - The Activity page offers no `Copy Command`, because the core reports a command normalised (a leading `cd` and line breaks dropped), masked and cut at 120 characters. → Have the core say whether the text is the whole command, and offer the button only then.
- [x] **BL-ACT-8** Narrow Activity keeps `Current tool` · `P2` `ui` · from BL11
  - The column disappears at narrow widths. → Fold it under the row instead.
- [x] **BL-ACT-9** Stop alert uses the singular for one session · `P2` `copy` · from BL11
  - `StopAlert.swift` used plural copy for 1 session. → Add the singular.
- [x] **BL-ACT-10** A log folder that cannot be read is said · `P3` `bug` · from the last review of the Agents page
  - `usage.scan` takes an unreadable `~/.codex/sessions` or `~/.claude/projects` for an empty one, so Agents says 0 sessions. → Name the folder in the scan's answer, and show "?".

## Settings

- [ ] **BL-SET-1** CLIs pane shows a skeleton while loading · `P2` `ui` · from BL11
  - `SettingsPanes.swift` flashes "No CLIs yet" before the data arrives. → Show loading skeletons.
- [ ] **BL-SET-2** Disabled `Show` and `Balance` switches say why · `P2` `ui` · from BL11
  - They have no tooltip. → Add one.
- [ ] **BL-SET-3** Copy toast names what was copied · `P2` `copy` · from BL11
  - Install and Remove both answer "Copied to the clipboard". → Name the command in each.
- [ ] **BL-SET-4** `←/→` switch panes · `P2` `a11y` · from BL11
  - Settings is a page now: its panes are list rows that `↑/↓` select. → Decide whether `←/→` should also move between them.
- [ ] **BL-SET-5** Settings and Journal windows drag by their background · `P4` `ui` · from housekeeping
  - Settings is now a page of the main window, which drags by its background. → Add `.windowBackgroundDragBehavior(.enabled)` to the Journal window.
- [x] **BL-SET-6** Remove dialogs know the Undo on Settings · `P2` `copy` · from trying the pages by hand
  - The Remove dialogs of Hooks and Rules say that Undo is there for 10 seconds and that Winch cannot bring the item back after that, but Settings lists the change with its Undo. → Say what is true for each, also when the Undo is refused because the file changed.
- [ ] **BL-SET-7** A figure on Agents opens what it counts · `P2` `ui` `decision` · from trying the pages by hand
  - "4 skills" of Codex opens Skills with all 11, and "146 sessions" opens Activity with the open ones only. → Open the page filtered by the agent; the sessions figure needs the owner's choice.

## Undo and Journal

- [x] **BL-UNDO-1** Toasts in the Journal window keep their width · `P1` `bug` · from BL1
  - `JournalWindow.swift` uses the default `windowMargin: 160` inside a `660 pt` window, which crushes toasts to `340 pt`. → Pass `BlockRole.settingsToastWindowMargin` to `FrameToastHost`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and the Journal window with it.
- [ ] **BL-UNDO-2** `Edit › Undo` undoes the newest write and names it · `P2` `ui` · from BL7
  - The Electron app has only the default menu, so `Edit › Undo` and `⌘Z` undo typing, never a write. → Show "Undo: <label>" there for the newest write, disabled when there is none.
- [x] **BL-UNDO-3** Write toast shows the shortcut (`RD39`) · `P2` `ui` · from BL7
  - Shipped with the toast card of the dark mock port (layer 4a): Undo carries its `⌘Z` hint (`FrameToastHost.swift`).
- [x] **BL-UNDO-4** Journal has a menu item · `P2` `ui` · from BL7
  - Journal is three clicks deep in Settings › Data. → Add `Window/Edit › Journal…` (`⇧⌘J`). Superseded by LB7 ([#44](https://github.com/spacevibe-lab/winch/pull/44)): the Journal is the Changes list of Settings, one click away.
- [x] **BL-UNDO-5** Journal times stay current · `P2` `bug` · from BL7
  - The timestamps freeze while the window is open. → Wrap `JournalWindow` in a 60 s `TimelineView`. Closed with the Electron Settings page ([#44](https://github.com/spacevibe-lab/winch/pull/44)): the ages move on every 30 seconds.

## Glance

- [ ] **BL-GLANCE-1** Empty strip is clickable and has a menu · `P2` `ui` `blocked` (the EL5 rebuild) · from BL11
  - The widget was deleted with the SwiftUI shell and is to be rebuilt as an Electron window (EL5). In the old one the empty strip could not be clicked and had no right-click menu. → In the rebuild it opens the app, with a menu of `Open Winch`, `Settings…`, `Hide`.
- [x] **BL-GLANCE-2** Glance icon is Phosphor Bold · `P2` `ui` · from BL11
  - `GlanceListParts.swift` draws a v5 Duotone icon. → Use the Bold set. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); icons are Lucide (PT8).
- [x] **BL-GLANCE-3** Router is bound at launch · `P2` `bug` · from BL11
  - Glance binds to `model.router` lazily in `AppFrame.onAppear`. → Bind eagerly in `WinchFrameApp.init`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and the widget and its router with it.

## Tokens

[PRODUCT.md](../PRODUCT.md) promises a local token and estimated cost history for Claude Code and Codex. About 60% of the core foundation exists (`pricing.EstimateCost` in [pricing.go](../core/internal/pricing/pricing.go), `activity.LogTokens` in [log-tokens.go](../core/internal/activity/log-tokens.go), token totals kept in `usage-archive.json` by [archive.go](../core/internal/usage/archive.go)) and a plan is approved ([Tokens plan](plans/2026-11-03-spacevibe-tokens.md)), yet no RPC or page ships in the redesign.

- [x] **BL-TOKENS-1** Core reads token history · `P3` `L` `feature` · from BL12
  - No `tokens.*` method exists. → Implement `core/internal/tokens/` (`tokens.scan`, `tokens.query`) over the active logs and `usage-archive.json`, so Clean never erases cost history.
- [x] **BL-TOKENS-2** Tokens page in the redesign · `P3` `L` `feature` `blocked` (BL-TOKENS-1) · from BL12
  - No page shows the history. → Build it under the honesty rules: labelled `Estimated cost`, a model without a price is `Unmeasurable`, never `0`.

## Instructions

- [ ] **BL-INSTR-1** Show which instruction files each CLI loads · `P4` `M` `feature` · from BL15
  - The app does not show `CLAUDE.md` or `AGENTS.md`. → Surface the read-only path and size of the global and project files, with `Show in Finder`; never written ([PRODUCT.md](../PRODUCT.md), `S-R3`). Core (`inventory`) and shell.

## Store and performance

- [x] **BL-PERF-1** `FrameWorld` is memoized · `P1` `perf` · from BL5
  - `FrameStore.swift` builds a fresh `FrameWorld` on every `world(now:)` call, 4 to 7 times per render pass across Skills, Hooks, Rules and Activity. → Memoize by `(snapshotGen, factsGen, minuteBucket)`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and `FrameStore` with it.
- [x] **BL-PERF-2** Item lookups are O(N) · `P1` `perf` · from BL5
  - `ItemReaders.swift` scans `loadout.items + extraItems` per row on the main thread: about 540k iterations per search keystroke with 152 skills. → Build `foldersByPath` and `itemsByRealPath` once and pass derived list models from the page containers. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); the Electron pages build their rows once per read, not on a keystroke.
- [x] **BL-PERF-3** Formatters and calendars are cached · `P1` `perf` · from BL5
  - `ActivityFormat.swift`, `LimitsClockWording.swift` and `EquipListModel.utc` allocate them inside hot loops. → Keep `DateFormatter`, `ISO8601DateFormatter` and `Calendar` as statics. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and these files with it.
- [x] **BL-PERF-4** Host app lookup leaves `body` · `P1` `perf` · from BL5
  - The old `ActivityInspector.swift` called `HostAppResolver.hostApp(of:)` synchronously in `body`. → Cache the lookup by `pid`.
- [x] **BL-PERF-5** Drop the unused `inventory.read` · `P1` `perf` · from BL5
  - `FrameStore` and `FrameWrites` fetch it on every launch and 10 s activation refresh and use nothing from it. → Remove the calls. Closed with the Electron shell: it reads `loadout.rows` and never calls `inventory.read`.
- [ ] **BL-PERF-6** Fewer `rules.snapshot` calls · `P1` `perf` · from BL5
  - [use-rules.ts](../app/src/renderer/src/rules/use-rules.ts) asks for one `rules.snapshot` per file, `1 + 2 × P` for `P` projects, after every read of the equipment. The Inbox does so on every page, and the Rules page once more, and each call re-parses the global Claude and Codex configs in [service.go](../core/internal/rules/service.go). → Share one read, and batch or slim the per-project calls. App and core.
- [x] **BL-PERF-7** No cache write on a full cache hit · `P1` `perf` · from BL5
  - [scanner.go](../core/internal/usage/scanner.go) `fsync`s `usage-cache.json` even when no log file changed. → Skip `saveCache` then. Core. Shipped on 2026-12-05: `usage.scan` writes the cache only when a log was parsed again or an entry was dropped.
- [x] **BL-PERF-8** Store is split by domain · `P1` `M` `perf` · from BL5
  - One `FrameSnapshot` makes every 20 s `activity/report` tick invalidate Skills, Hooks and Rules. → Split the `@Observable` fields: `loadout`, `activity`, `limits`, `rules`, `clean`, `journal`. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3); in the Electron app Activity, Limits, Rules and Storage each hold their own state, apart from the shared loadout.
- [ ] **BL-PERF-9** No `Report.Files` work on polls · `P4` `perf` · from BL16
  - `D70` retired the Activity Files tab and no page reads the list, yet [report.go](../core/internal/activity/report.go) still allows 300 modified files and [engine.go](../core/internal/activity/engine.go) computes them for every report. → Skip it, and show a quiet note when `report.stats.truncated > 0`. Core and shell.
- [x] **BL-PERF-10** Live sessions return without an extra `Task` · `P4` `refactor` · from housekeeping
  - `CoreConnection.swift` wraps the live sessions in a new `Task`. → Return them directly. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and `CoreConnection.swift` with it.

## Cut-over and wire

The v5 shell was deleted on 2026-11-30 (`RB-X1`, owner's yes) and the rest of the SwiftUI shell on 2026-12-12 (EL3). What is left is the wire v5 used.

- [x] **BL-CUT-1** Redesign app boots without `ShellModel` · `P3` `M` `refactor` · from BL14
  - `WinchApp.swift` booted an unused v5 `ShellModel`. → Gone: the app holds an `AppearanceStore` and the frame's router.
- [x] **BL-CUT-2** Glance reads limits from the store · `P3` `refactor` · from BL14
  - `GlanceLimitsFeed.swift` runs a second 60 s `limits.read` poll. → Share the `FrameStore` limits data. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3), and the glance widget with it; the rebuild (EL5) reads limits its own way.
- [x] **BL-CUT-3** `StatuslineCommand.capture` leaves the v5 file · `P3` `refactor` · from BL14
  - It lived in v5 `LimitsCanvas.swift`. → Extracted to `StatuslineCommand.swift`.
- [x] **BL-CUT-4** Delete the v5 shell (`RB-X1`) · `P3` `L` `refactor` `decision` (`RB-A1`, `RB-X1`) · from BL14
  - v5 and the redesign shipped side by side. → Deleted the v5-only files, `LaunchMode.Surface` / `SPACEVIBE_REDESIGN` and the v5 shot runs; `StyleBoundaryTests.v5Files` shrank to the files the frame still builds on (they keep the v5 tokens until moved onto the design-system tokens).
- [x] **BL-CUT-7** Move the leftover v5-era files onto the design-system tokens or delete them · `P3` `L` `refactor` · from RB-X1
  - About 60 files in `StyleBoundaryTests.v5Files` still use the v5 tokens; some have no caller left in `Sources` (`Tile`, `StatFigures`, `VerdictGlyph`, `ActivityModel`, `RulesPage`, `PickFilter` and their tests). → Delete what nothing calls, move the rest onto `ColorRole`, `TypeRole` and the other roles, then delete `Tokens/Palette.swift`, `Metrics.swift`, `WinchType.swift`, `TypeScale.swift` and the list. Obsolete: the SwiftUI shell was deleted on 2026-12-12 (EL3): all of `Sources` and `Tests` went.
- [ ] **BL-CUT-8** Font size setting after the cut-over · `P3` `decision` · from RB-X1
  - The deleted shell had a Font size choice (`AppearanceStore.fontSize`); the Electron app has neither the control nor the preference. → Owner call: add a font size to Settings, or drop the idea.
- [ ] **BL-CUT-5** One item list and one cell field on the wire · `P3` `M` `refactor` · from BL14
  - `loadout.rows` keeps both `cells` and `cliCells` and splits `~/.agents/skills` into `extraItems`. → Merge `extraItems` into `items` and drop the v5 field.
- [ ] **BL-CUT-6** Retire the v5-only RPCs · `P3` `refactor` · from BL14
  - `loadout.removeItem` and `loadout.removeDeadHooks` have no caller in the app; the Hooks page copies a hook with `loadout.copyToOther`. → Remove the first two, and the skill and subagent half of the third.

## Landing

The public page for `winch.spacevibe.dev`, grounded in the [landing spec](specs/2026-11-05-spacevibe-landing.md) (`L1–L16`, `LP-R1–LP-R7`, `LP-A1–LP-A8`), [PRODUCT.md](../PRODUCT.md) and [GLOSSARY.md](../GLOSSARY.md). Nothing deploys before the gates `WEB0` (eye approval at 1440 and 390) and `WEB0b` (`REL1` replacing the deprecated `v0.1.0` at `releases/latest`).

Checked on 2026-11-23 against the code and the built page (`site/out`, measured from 320 to 1440 px). Four claims of the old bundles did not hold and are not items: the footer nav does not overflow at 320 px; `--color-ink-2` sits only on `bg` and `void`, where it reaches at least 4.68:1; the FAQ line about Gemini CLI is true, since Limits reports it as not measurable ([limits.go](../core/internal/limits/limits.go)); and "coding agents" in the headline was decided by the owner on 2026-11-22 (landing spec, "Hero round"). Items tagged `unmeasured` name an effect nobody has measured yet.

Checked a second time on 2026-11-23, every item against the code, the captures and the page built from `153fafa` in Chromium (320 to 1440 px). BL-LAND-2, 6, 10, 11, 17, 35, 42, 50, 52, 54, 55 and 58 carry what that check changed; the other items held as written. Not checked again: that the redesigned Limits and Activity pages do not render in a headless capture (BL-LAND-14, BL-LAND-15), and `REL1` (BL-LAND-41).

Built on 2026-11-23: the owner approved the before/after review of this section (landing spec, L17 to L20), and the 36 items it showed, with BL-LAND-22, are in `site/`, one commit each. BL-LAND-37 shipped in part and stays open. BL-LAND-20, 55, 57, 58 and 59 were re-read against the page after that build and say what is true now. A code review of that build found four faults, fixed the same day in commits of their own (two band icons clipped by their view box, a Clean sentence that put the cache under the age filter, two `figcaption` in one `figure`, the 404 page under the home page's title); what it found unused is in BL-LAND-57 and BL-LAND-58.

### Layout and responsive

- [x] **BL-LAND-1** Page does not scroll sideways at 768 px · `P1` `bug` · from M1
  - [site-header.tsx](../site/components/landing/site-header.tsx) overflows its frame from 768 to about 860 px; at 768 the page is 813 px wide (`LP-A3` covers only 1440 and 390). → Show the desktop nav from `lg:`.
- [x] **BL-LAND-2** Narrow bands keep the reason column · `P1` `bug` · from M1
  - Since the redesign (spec L21–L39, 2026-11-27) the bands are in [bands.tsx](../site/components/landing/bands.tsx), which has no Limits or Activity band (L39) and stacks every band below `xl:`; what follows describes the removed `cli-bands.tsx`. In the Limits and Activity bands of `cli-bands.tsx` the third `Ledger` column is 0 px wide at 768 to 820 px (Limits) and 768 to 900 px (Activity), so the reason is drawn one word per line and spills out of the panel over the capture (Limits at 768: 440 px tall, 89 px past its column). Limits is 9 px at 860 and 49 px at 900; at 960 the two are 109 and 44 px. → Split those bands in two columns from `lg:`. At 1024 the reason column is then 173 px (Limits) and 108 px (Activity): check it reads before closing.
- [x] **BL-LAND-3** Header button stays inside the gutter at 320 px · `P2` `ui` · from M1
  - The download button runs 16 px past the frame at 320 px; the page does not scroll. → Shorten the label or the padding on phones.
- [x] **BL-LAND-4** Hero reading labels have room at 320 px · `P2` `ui` · from M1
  - The label column of layout B in [hero.tsx](../site/components/landing/hero.tsx) is 62 px wide at 320 px. → Give the row a phone layout.
- [x] **BL-LAND-5** One breakpoint · `P2` `refactor` · from M1
  - Media queries use `720 px` (`scene.tsx`), `760 px` ([globals.css](../site/app/globals.css), `scene.css`) and `768 px` (Tailwind `md:`). → Align on `768 px`, with a tablet `--gutter: 28px`. The redesign (spec L21–L39, 2026-11-27) removed `scene.tsx` and `scene.css` with the planet scene; the media queries of [globals.css](../site/app/globals.css) break at `1024 px` (the `28px` gutter) and `768 px` only.
- [x] **BL-LAND-6** FAQ question has vertical padding · `P2` `ui` · from M1
  - `<summary>` in [faq-section.tsx](../site/components/landing/faq-section.tsx) has a minimum height and no vertical padding. At 320 px two questions wrap to two lines and sit 6 px from the row's edges, where a one-line question has 18 px; no question wraps to three lines today. → Add `py-3.5`.
- [x] **BL-LAND-7** Phone shows the part of a screen that matters · `P2` `ui` `decision` (landing spec, "Inferred, not decided") · from M4
  - `app-window.tsx` shows a capture at `190%` width on phones and cuts its right 47%: byte totals, session bars, the `Allow / Ask / Deny` pickers and the action buttons of `clean.webp`, `skills.webp` and `rules.webp`. → Owner call: horizontal pan (`max-md:overflow-x-auto`, a right-edge fade, "Swipe to inspect · demo data"), or dedicated `srcMobile` crops. The redesign (spec L21–L39, 2026-11-27) removed `app-window.tsx` and the captures; [stage-window.tsx](../site/components/landing/app-stage/stage-window.tsx) draws each screen at 1x and pans it sideways where the page is narrower, with a right-edge fade below `md:`.

### Colour and focus

- [x] **BL-LAND-8** Button hover keeps 4.5:1 · `P1` `a11y` · from M1
  - `--color-accent-hover` `#5274f1` gives white text 4.10:1. → Use a darker hover step, as the app does (`DS2`: `#0A66D2`, 5.46:1).
- [x] **BL-LAND-9** Focus outline reaches 3:1 · `P1` `a11y` · from M1
  - `:focus-visible` in [globals.css](../site/app/globals.css) is the accent at 75%, 2.57 to 2.73:1 on the page's surfaces (WCAG 1.4.11), and sets a radius on every element that has none. → A 3:1 outline that keeps each element's own corner.
- [x] **BL-LAND-10** Accent is the app's primary · `P2` `ui` · from M1
  - The page uses the v5 blue `#4164ed`; the redesigned app in the captures uses `primaryAction` `#0B6FE4`. → Adopt the redesign value. Four places copy the blue as a raw `rgb(65 100 237)` and a token change misses them: `::selection` and `:focus-visible` in [globals.css](../site/app/globals.css), `--scene-core-shadow` and `--scene-orbit-wash` in `scene.css`. The redesign (spec L21–L39, 2026-11-27) removed `scene.css`, made the accent the new app's violet `#7256F6` (L35), and has `::selection` and `:focus-visible` in [globals.css](../site/app/globals.css) read `--color-accent` instead of a raw copy.
- [x] **BL-LAND-11** Surfaces are Graphite, no hue cast (`RD9`) · `P2` `ui` · from M1
  - The page's surfaces are cool-tinted (`#0d0f12`, `#111318`, `#15181d`); the app's are `canvasSurface` `#111214`, `groupSurface` `#191A1D`, `sidebarSurface` `#141518`. → Take the values from `DS-R1`. The old bundle proposed four hex values; only `#111214` is an app token. `--color-glass` in [globals.css](../site/app/globals.css) and the header background in [site-header.tsx](../site/components/landing/site-header.tsx) copy `--color-s1` as a raw `rgb(13 15 18)`, and `themeColor` in [layout.tsx](../site/app/layout.tsx) copies `--color-bg`: change them with the tokens.

### Captures and Open Graph

- [x] **BL-LAND-12** Re-shoot `rules.webp` · `P2` `ui` · from M2
  - Obsolete: the redesign (spec L21–L39, 2026-11-27) removed the capture `rules.webp`; the Rules band is drawn as HTML.
- [x] **BL-LAND-13** Re-shoot `skills.webp` · `P2` `ui` · from M2
  - Obsolete: the redesign (spec L21–L39, 2026-11-27) removed the capture `skills.webp`; the Skills band is drawn as HTML.
- [x] **BL-LAND-14** Whole-page Limits capture (`LP-R4`) · `P2` `ui` `blocked` (the redesigned Limits page does not render in a headless capture) · from M2
  - Obsolete: the redesign (spec L21–L39, 2026-11-27) removed the Limits band and its capture; the page shows Skills, Subagents, Hooks and Rules (L39).
- [x] **BL-LAND-15** Whole-page Activity capture (`LP-R4`) · `P2` `ui` `blocked` (the redesigned Activity page does not render in a headless capture) · from M2
  - Obsolete: the redesign (spec L21–L39, 2026-11-27) removed the Activity band and its capture; the page shows Skills, Subagents, Hooks and Rules (L39).
- [x] **BL-LAND-16** Activity `alt` describes what the image shows · `P1` `a11y` · from M2
  - The `alt` in `shots.ts` names `Show Terminal` and `Copy Session Id`, which the image does not show. → Describe the image as it is, until BL-LAND-15. The redesign (spec L21–L39, 2026-11-27) removed `shots.ts`, the Activity band and `activity.webp` (L39), as BL-LAND-15 records.
- [x] **BL-LAND-17** Hero `77%` has the app's colour · `P1` `bug` · from M2
  - Layout B shows "77% left in the Codex 5-hour window" in green (`tone: "ok"` in [content.ts](../site/components/landing/content.ts)); `limits.webp` shows that window's bar in amber. → Match the app. The meter fill in [hero.tsx](../site/components/landing/hero.tsx) is `bg-ok` whatever the tone, so the tone alone does not recolour the bar.
- [x] **BL-LAND-18** Hero icons carry no state colour · `P2` `ui` · from M2
  - The readings in [hero.tsx](../site/components/landing/hero.tsx) put the state colour on the page icon ([PRODUCT.md](../PRODUCT.md), Colour). → Put the state on the figure or a state mark, and keep the page icon neutral.
- [x] **BL-LAND-19** `og.jpg` `alt` matches the image · `P1` `a11y` · from M2
  - `SITE.ogImage.alt` describes the retired hero ("Which of your skills actually run?" above the Inbox); the image shows layout B. → Rewrite it.
- [ ] **BL-LAND-20** `og.jpg` names Winch · `P2` `ui` · from M2
  - The image carries no Winch name or mark, and its line under the headline still says "SpaceVibe counts, from your own session logs…", a name the page no longer uses. → Retake it from the built page with the brand visible and a clean bottom edge, and rewrite its `alt` with it.

### Hero

- [x] **BL-LAND-21** Pick the hero layout and headline · `P1` `decision` (landing spec, "Hero round") · from M3
  - `/` shows layout B with the second headline, the spec's recommendation; it shows no pixel of the real app above the fold. The audit behind the old bundle proposed layout C instead: a sharp Inbox crop with `Clean up`, `Control`, `Watch` and `Remove` in light window chrome, legible at 1440 and 390, under an action-led headline. → Owner picks on `/hero-lab`. Picked 2026-11-23: layout B with the second headline (landing spec, L17).
- [x] **BL-LAND-22** Delete the review route and the unpicked options (`LP-A1`) · `P1` `refactor` `blocked` (BL-LAND-21) · from M3
  - `site/app/hero-lab/page.tsx`, `site/components/landing/hero-lab.tsx`, the unpicked layouts and headlines, and the captures only they use still export into `site/out/`, as the spec allows until the pick. → Delete them so `npm run build` lists `/` and `/_not-found` only.
- [x] **BL-LAND-23** Lede names Winch · `P2` `copy` · from M3
  - On layout B the lede opens with "It counts…". → Name the app in it.
- [x] **BL-LAND-24** Lede does not promise an Inbox the page never shows · `P2` `copy` · from M3
  - The lede says "one inbox"; `/` has no Inbox band and, on layout B, no Inbox screen. → Show the Inbox or change the sentence.
- [x] **BL-LAND-25** "Free" sits beside the first download button · `P2` `copy` · from M3
  - The hero note says "macOS 15 or later · Apple silicon"; "Free" first appears in the FAQ. → Add it to the note, in the wording of `LP-R6`.
- [x] **BL-LAND-26** GitHub link on phones · `P2` `ui` · from M3
  - The header hides the GitHub link below `sm:`. → Keep a GitHub link visible in the first viewport on a phone.

### Scene and bands

- [x] **BL-LAND-27** Idle loops in the scene · `P2` `ui` `decision` (`FE-M1` against `L2`; landing spec, "Inferred, not decided") · from M5
  - `scene.css` runs 5 infinite animations while the page is idle (`scene-drift`, `star-drift`, `star-twinkle`, `orbit-run`, `scene-breathe` over blurred circles). → Owner call: static, or subtle motion; the audit proposed dropping `scene-breathe` and `scene-drift`. The redesign (spec L21–L39, 2026-11-27) removed the scene and `scene.css` (L24); each effect of [motion.tsx](../site/components/landing/motion.tsx) runs once and nothing moves while the page is idle (L26).
- [x] **BL-LAND-28** Planet fades into the first band · `P2` `ui` · from M5
  - The hero's planet arc is cut hard at the bottom edge of `#top`. → Add a 140 px bottom fade from `.scene[data-variant="hero"]` into `--color-bg`.
- [x] **BL-LAND-29** Download band has a centred backdrop · `P2` `ui` · from M5
  - `download-band.tsx` draws a dot grid and a veil biased to the left behind centred copy. → Remove the dot grid and use a centred radial veil. The redesign (spec L21–L39, 2026-11-27) replaced the download band with the two ending cards of [ending.tsx](../site/components/landing/ending.tsx) (L29), on the reference's dot grid (L24).
- [x] **BL-LAND-30** Band icons are Winch's own page icons (`RD23`) · `P2` `ui` · from M5
  - `band-icon.ts` used Lucide icons; it is now [band-icon.tsx](../site/components/landing/band-icon.tsx). → Inline the 5 Bold page icons from the app's `Resources/PageIcons.json` (deleted with PT8 on 2026-12-05, when the app moved to Lucide; in git history).
- [x] **BL-LAND-31** Ledger rows carry the CLI marks · `P2` `ui` · from M5
  - `Ledger` names each CLI with an 8 px dot and has no row dividers. → Use the 14 px brand marks and `divide-y divide-edge`.

### Copy and FAQ

- [x] **BL-LAND-32** "subagent", not "agent" · `P1` `copy` · from M6
  - The privacy panel in [content.ts](../site/components/landing/content.ts) says "the skill, agent, hook and permission locations". → Say "subagent" ([GLOSSARY.md](../GLOSSARY.md)).
- [x] **BL-LAND-33** Skills verdict does not say "run" · `P1` `copy` · from M6
  - The Claude Code verdict of the Skills band is "Every run counted"; `Runs` is for hooks only, skills and subagents count `Sessions`. → Reword the verdict.
- [x] **BL-LAND-34** One wording for what cannot be measured · `P1` `copy` · from M6
  - The cost FAQ says "not measured"; the rest of the page says "not measurable"; the glossary term is `Unmeasurable`. → Use one wording.
- [x] **BL-LAND-35** "Codex", not "Codex CLI" · `P2` `copy` · from M6
  - The lede and the FAQ say "Codex CLI"; the glossary names the CLI "Codex". On `/` only the FAQ shows it: the long lede is drawn by layout `now` alone, on `/hero-lab`. → Use the glossary name.
- [x] **BL-LAND-36** No "dead" in an `alt` · `P2` `copy` · from M6
  - The Clean `alt` in `shots.ts` says "never-ran or dead skills"; the glossary avoids "dead". → Reword it. The redesign (spec L21–L39, 2026-11-27) removed `shots.ts`, the captures and the Clean band (L39).
- [ ] **BL-LAND-37** Clean ledger says what differs per CLI · `P2` `copy` `blocked` (the Clean render, L39) · from M6
  - The Clean band went with the redesign (L39) and comes back once its render exists. Its Codex row read "Moved, .jsonl.zst too", the one difference [clean.md](internals/clean.md) backs. → When the band returns, find a second true per-CLI difference for the Claude Code row, or close the item.
- [x] **BL-LAND-38** Limits ledger says what differs per CLI · `P2` `copy` · from M6
  - Both rows read "Read locally". → For example "Usage cache / status line" against "Last turn, with age".
- [x] **BL-LAND-39** Skills band shows Balance and Hooks · `P2` `copy` · from M6
  - Balance (job 2 in [PRODUCT.md](../PRODUCT.md)) and Hooks get one clause each. → Surface both in the band.
- [x] **BL-LAND-40** Activity band separates session cost from Tokens · `P2` `copy` · from M6
  - The band mentions estimated cost without saying it is per session, while Tokens history is "In development". → Say which is which.
- [ ] **BL-LAND-41** FAQ covers install and signing · `P2` `copy` `blocked` (`REL1`) · from M6
  - No answer covers installing a notarized build. → Add it once `REL1` has shipped.
- [x] **BL-LAND-42** FAQ covers what Clean keeps and Undo · `P2` `copy` · from M6
  - No answer says that Clean keeps usage totals. Undo is already in the Clean band ("Undo brings it back", "Moved, with Undo") and in the privacy panel, and the FAQ holds only what those do not answer. → Add the answer about usage totals.
- [x] **BL-LAND-43** Update check is said once · `P2` `copy` · from M6
  - The privacy panel, the FAQ and `DOWNLOAD.body` each state the daily update check. → Drop it from `DOWNLOAD.body`.

### SEO, loading and tests

- [ ] **BL-LAND-44** Security headers · `P2` `seo` · from M7
  - [vercel.json](../site/vercel.json) holds redirects only. → Add the security headers.
- [ ] **BL-LAND-45** Cache headers for static files · `P2` `perf` · from M7
  - No `Cache-Control` is set for `/landing/**`, `/icon.svg` and `/og.jpg`. → Add it.
- [ ] **BL-LAND-46** Canonical link and touch icon · `P2` `seo` · from M7
  - [layout.tsx](../site/app/layout.tsx) sets neither `canonical` nor `apple-touch-icon`. → Add both.
- [ ] **BL-LAND-47** `robots.txt` and `sitemap.xml` · `P2` `seo` · from M7
  - Neither exists. → Add both.
- [ ] **BL-LAND-48** JSON-LD · `P2` `seo` · from M7
  - The page has no structured data. → Add `SoftwareApplication` and `FAQPage`.
- [x] **BL-LAND-49** Dark 404 page · `P2` `ui` · from M7
  - There is no `not-found.tsx`. → Add a dark-only one.
- [x] **BL-LAND-50** Heading paints at once · `P4` `perf` · from M7
  - Obsolete: the redesign (spec L21–L39, 2026-11-27) removed the planet scene and its raster, which the item measured against. The hero now rises in steps on purpose (the headline after 120 ms, L26), so the item no longer describes a defect.
- [ ] **BL-LAND-51** Hero CLI marks load eagerly · `P2` `perf` · from M7
  - The two brand SVGs under the heading render with `loading="lazy"`. → Load them eagerly.
- [x] **BL-LAND-52** Content already in view is visible at once on a mid-page load · `P4` `perf` · from M7
  - Done 2026-11-27 with the redesign: [motion.tsx](../site/components/landing/motion.tsx) marks every `[data-mask]`, `[data-slide]` and `[data-reveal]` node that is in or above the viewport `.in`, and lights the manifesto words already passed, before it sets `data-motion-ready`, so a reload mid-page or a restored scroll position never hides what the reader can see.
- [ ] **BL-LAND-53** Plain `<img>` for unoptimized images · `P4` `refactor` · from M7
  - `next/image` runs with `unoptimized: true`. → Replace the wrappers with `<img>`.
- [ ] **BL-LAND-54** "opens in a new tab" reads as separate words · `P4` `a11y` `unmeasured` · from M7
  - The screen-reader span in [button-link.tsx](../site/components/landing/button-link.tsx) and [site-footer.tsx](../site/components/landing/site-footer.tsx) has no leading space. Chromium's accessibility tree already names the links with the space ("Download for macOS (opens in a new tab)", "GitHub (opens in a new tab)"); Safari with VoiceOver is not measured. → Add one.
- [ ] **BL-LAND-55** Tests assert `LP-A1`, `LP-A4` and `LP-A5` · `P2` `test` · from M7
  - [landing-facts.test.mjs](../site/tests/landing-facts.test.mjs) checks none of the three. All three hold today: BL-LAND-22 removed `/hero-lab`, so `npm run build` lists `/` and `/_not-found` only. → Add them.
- [ ] **BL-LAND-56** Tests cover the remaining files and redirects · `P2` `test` · from M7
  - The drawings and `og.jpg` are checked, the brand marks are not; [redirects.test.mjs](../site/tests/redirects.test.mjs) checks `/vi/live` and `/vi/deck`, not `/vi/free-tier`, `/vi/vote` and `/vi/vote/privacy`. → Add the missing cases.

### Dead code

- [x] **BL-LAND-57** Remove the unused `AppWindow` props · `P4` `refactor` · from housekeeping
  - Done 2026-11-27 with the redesign (`6633a16`): `app-window.tsx`, `cli-bands.tsx` and `shots.ts` went with the captures, and with them `AppWindow`, its unused props, the `LIGHTS` list, `phoneShift` and the `--phone-offset` shift. The three `--color-light-*` tokens in [globals.css](../site/app/globals.css) stay: the title bar of [stage-window.tsx](../site/components/landing/app-stage/stage-window.tsx) and [app-stage.css](../site/components/landing/app-stage/app-stage.css) read them.
- [x] **BL-LAND-58** Remove unused tokens · `P4` `refactor` · from housekeeping
  - Done 2026-11-27 with the redesign: removed `--font-mono`, `--color-danger`, `--color-claude`, `--color-codex`, `--radius-card` and `--color-stage-inset` (with its `--inset`) from [globals.css](../site/app/globals.css), and the "two CLI identities" sentence of the token comment. `--shadow-lift`, `--color-accent-text` and `--text-h1` stay: the redesign reads them.
- [ ] **BL-LAND-59** Tidy the header markup · `P4` `refactor` · from housekeeping
  - [site-header.tsx](../site/components/landing/site-header.tsx) has a redundant `aria-label` / `aria-hidden` pair on the brand link. → Remove it. The `sm:contents` wrapper went with BL-LAND-1.
- [ ] **BL-LAND-60** Remove the `start` script · `P4` `refactor` · from housekeeping
  - `"start": "next start"` in [package.json](../site/package.json) cannot serve an `output: "export"` build. → Remove it.
- [ ] **BL-LAND-61** Fix stale comments · `P4` `refactor` · from housekeeping
  - Comments in [globals.css](../site/app/globals.css) still name `ColorRole.swift` and the captures, which are gone. → Bring them up to date.
