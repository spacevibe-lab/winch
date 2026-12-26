# Winch design language

The look target is the approved page mocks (EP1 in the [equipment pages spec](specs/2026-12-22-equipment-pages.md), which says where they are). Where the app and a mock differ, the mock wins, except for LB1 to LB9 in the same spec, which are newer. PT4, PT7, PT8 and PT9 of the [dark mock port spec](specs/2026-12-05-dark-mock-to-swiftui.md) still hold. Colour meanings and copy rules are in [PRODUCT.md](../PRODUCT.md); how the app reaches the core is in [shell-data-flow.md](internals/shell-data-flow.md).

## Tokens

Every value lives in one file, [`globals.css`](../app/src/renderer/src/styles/globals.css): shadcn/ui's CSS variables carry the mocks' colours, and Tailwind classes read them. Screens use those classes, never a raw colour, size or radius. Nothing checks this automatically yet, so a review does.

- **Colour.** A dark grey canvas (`--background`, #0F0F0F, LB3), a sidebar one step above it (`--sidebar`, #171717), `--card` (#181818) for cards, a hovered or selected row and outline buttons, `--float` for a menu over the page, `--hint` for pointer hints (LB2), separation by white hairlines (`--border` 8%, `--input` 11%). `--primary` is cobalt (#346BF1), for actions, focus and selection only; `--accent` is shadcn's hover fill, not the accent colour. Text has two levels: `--foreground` and `--muted-foreground`. State has a dot colour and a text colour: `--ok`, `--warn`, `--destructive`, each with a `-text` pair. Usage meters are neutral grey (`--meter` on `--meter-track`, D43).
- **Type.** Inter is the only bundled typeface (OFL, from [`assets/`](../app/src/renderer/src/assets)). Commands, hook events, matchers, rule text and paths take the system monospace face, `font-mono`, at the size of their place; prose, labels and figures never do. Five sizes, each with its line height, under Tailwind's own names: `text-2xs` 11 (counters, group labels), `text-xs` 12 (metadata), `text-sm` 13 (body and labels), `text-lg` 16 (dialog, panel and group titles, LB6), `text-xl` 20 (the one primary datum). Never add a custom size name: `cn` takes `text-<name>` for a colour and drops it beside a text colour. Weights are 400 and 500 only: `font-semibold` and `font-bold` draw at 500.
- **Radii.** `rounded-xs` 2 (chart bars), `rounded-sm` 4 (kbd, checkbox), `md` 6 (fields, tiles), `lg` 8 (buttons, nav rows), `xl` 12 (cards, menus), `2xl` 16 (dialogs).
- **Dark only (PT4).** The values sit on `:root` and `<html>` carries `dark`; there is no light theme and no theme control.

## Components

The kit is shadcn/ui on Base UI, in [`components/ui`](../app/src/renderer/src/components/ui). A component carries the theme as soon as it is added, but its stock heights, radii and fills are shadcn's, not the mocks': it is reshaped to them before a page uses it, and a page never restyles it locally. Reshaped so far: Button (heights 28, 32 and 24), Input group (28, radius 6; `size="lg"` is 36, radius 8, for the field over a list), Tooltip (light, LB2), Dropdown menu (lighter than a card, blurred, no edge, LB2), Alert dialog (the page behind it is blurred, LB2), the toast, and Sidebar (256 wide, 32 px items 2 px apart, 11 px group labels without a rule). `Chip` is this repo's own: the 28 px filter chip, its count a quiet badge (`size="lg"` is 36 px, beside a field), with a chevron that turns when it opens a menu (`menu`). Colours change in 75 ms on a chip and a list row. `Segmented` is this repo's own too: one choice of a few in one frame, made of buttons, because an arrow key must not write. `AgentToggle` in [`equipment/`](../app/src/renderer/src/equipment/AgentTile.tsx) is the one control for whether an agent has an item, on every page (AT1): bright on a filled square when it has it, dim when not (LB9), an outline in place of the fill when it is turned off or waits for approval. A `?` means the agent's files could not be read, and a short line that Winch does not look there. What a click does, or why it does nothing, is in the hint. `AgentTile` is the same logo without the click. A page that needs something the kit lacks gets a new shared component first.

Icons are Lucide through `lucide-react` (1.87.0, the set the mock uses; PT8), drawn at stroke 1.75. No other icon set is used.

## Rules a screen keeps

- A list has no card and no lines between rows; only the selected row has a frame (LB1). Every equipment page is built so, from the shared row and cells in [`cells.tsx`](../app/src/renderer/src/equipment/cells.tsx) (LB5).
- Rows are grouped by what there is to do: what an agent lacks first, what is read-only last (LB3, Skills and Subagents); Hooks are grouped by event, Rules by file, Activity by state and Storage by whether it can be moved. A group's name is `GROUP_TITLE`, one size above the row names (LB6). An action on a row shows under the pointer; the detail panel is its keyboard path.
- Agents never get a column each: one "Agents" column holds every logo, in the same order in every row (LB8, LB9). `AgentStrip` draws it: the logos overlap by 4 px at rest and stand 6 px apart (3 px for more than six) while the pointer is on the row, in a width kept free for that, so that nothing beside them moves. Their figures are added up in a column of their own, and whose they are is in its hint.
- What is text, icon, figure, tab, button or field follows LB4 in the [equipment pages spec](specs/2026-12-22-equipment-pages.md). `MetricTabs` is the strip of figures that is also a page's main filter.
- Page content is at most 1040 px wide and centred (LB1).
- Green, amber and red mean state only (`--ok`, `--warn`, `--destructive`); category and CLI identity never reuse them ([PRODUCT.md](../PRODUCT.md)). An agent's colour is its brand's (`--agent-claude`, `--agent-codex`), and only its mark uses it (AT2).
- Stop is the one red action, and its confirmation is the only red confirming button (PT9). Stop has no Undo; every other write answers with one toast whose Undo calls `journal.undo` on the entry the write returned, except Put Files Back, which only finishes a move that was cut short and has no entry.
- Giving an item to an agent is **Add** everywhere on screen (buttons, hints, dialogs, toasts, figures), never Copy (LB4). "Copy" is the word of the CLI and the core for that write; [`core-text.ts`](../app/src/renderer/src/core-text.ts) changes it in the core's sentences. On screen it only names a duplicate ("2 copies go") or a backup.
- Button labels are Title Case; other copy is sentence case (PT9).
- Settings is a page of the main window, with no hero row (PT7).

## Checking the look

`scripts/dev-fixture.sh --shots <dir>` writes one headless 1440 x 900 PNG per page (`<page>.png`) on a synthetic home; `SPACEVIBE_SHOT_SCREEN` takes a comma list of page keys. A headless shot proves neither keyboard behaviour nor the owner's approval.

Before the owner looks at a built page, an agent reviews it with the [`ui-review` skill](../.claude/skills/ui-review/SKILL.md). `scripts/ui-review.sh <page> <dir>` takes 2x pictures of every state of the page, puts them beside the approved mock and reads sizes, colours, contrast, corners and cut text from the running app, so a reviewer never estimates them from a picture. What the owner says about a page goes into its [checklist](../.claude/skills/ui-review/checklist.md).
