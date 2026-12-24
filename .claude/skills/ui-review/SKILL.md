---
name: ui-review
description: Review a built Winch page by evidence before the owner looks at it — pictures of every state, measurements read from the running app, pairs beside the approved mock, a reviewer that did not build the page, and a check of every finding. Use after a page or a visible change is built, before asking for the owner's eye, or when the owner asks for a UI review of a page, in any language. Reports only; fixes wait for a pick. Not for a mock (mock-review) or for logic (build-review).
argument-hint: "<page> [mock folder]"
---

# UI review

An agent that judges a picture praises too easily, misses small offsets, reports faults that are not there and answers differently the next time. So here numbers come from the app, a fresh agent judges only what numbers cannot say, and nobody reports a finding that was not checked twice. Taste and new screens stay with the owner (EP acceptance 4).

## 1. Collect

```bash
scripts/ui-review.sh <page> <new empty folder outside the repo> --mock <folder of the approved mock>
```

No window, a synthetic home per state (S-R1), under a minute. It writes `shots/` (2x), `pairs/` (mock left, app right, one quarter of the window each), `data/` and `measured.md`. The mock folders are named in the [equipment pages spec](../../../docs/specs/2026-12-22-equipment-pages.md#decisions).

- A page with no states yet: add `app/test/ui-review/<page>.states.ts` and register it in `states.ts`. Cover: the mock's own states at the mock's size and at 960 x 600, a wide window, each panel variant, hover, keyboard focus, menu, dialogs, toast, no match, very long names, nothing to list, unreadable files, still loading, core failed.
- `NOT CAPTURED`, `NOT CHECKED` or a mock that could not load is a gap in the report, never a pass.
- A visible change to a page adds or updates its state in the same pull request.

## 2. Review with a fresh agent

Dispatch one `read-only-reviewer`; never the session that built the page. Give it:

- the output folder: `measured.md` first, then the pairs, then every shot, zoomed where it matters;
- [checklist.md](checklist.md), the page's decision row and its "Inferred, not decided" lines in the spec, [DESIGN-LANGUAGE.md](../../../docs/DESIGN-LANGUAGE.md), and [PRODUCT.md](../../../PRODUCT.md);
- what is decided or already known, so it is not reported again;
- this frame, word for word: "Assume the page has faults and find them. For every checklist line answer pass, fail or cannot tell, with the state and where in the picture. A finding names the state, the element, what you see, what it should be and the source of that expectation. No praise. Do not estimate pixels, colours or contrast from a picture: quote `measured.md`, or write 'needs measuring'. Do not read `app/test/ui-review`."

## 3. Check every finding

The session that dispatched the review opens the picture, the number in `data/<state>.json` or the code for each finding, then marks it:

- **Confirmed**: seen again in the evidence. Only these are reported as faults.
- **Rejected**: not there, decided by the owner, or caused by the capture. Count them; many rejections mean the reviewer's other verdicts are weak too.
- **Owner's call**: true, but a matter of taste or of a decision.

A difference from the mock is a fault only when no later decision explains it (AT1 to AT6 changed the logos after the mocks were drawn).

## 4. Report

In plain words, worst first: what a person sees, in which state, with a crop. Then the owner's calls, then what was not checked (motion, speed, how it feels, the real window, any gap from step 1). Stop there; nothing is fixed before a pick.

## 5. Learn

- The owner names a fault the review missed, or rejects something it passed: add a line to [checklist.md](checklist.md) with the date and the owner's words, in the same pull request as the fix. When a number can decide it, add it to `probe.ts` with a test instead.
- The owner approves the page by eye: run step 1 again with `--approve` and commit the pictures. From then on a run says `changed` for each state that no longer looks like its approved picture. Never approve on the owner's behalf.
- After a change to the checklist, the brief or the reviewer's model, test the reviewer: `--plant` puts ten known faults into the page. Give a fresh reviewer only its `shots/` and `pairs/`, copied to a folder with a neutral name and no key beside it, without saying so. Compare its list with `<folder>.key.ts`. Report the score with the next review.
