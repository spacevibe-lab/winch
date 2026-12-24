# UI review checklist

What the reviewer answers line by line. Numbers (contrast, type, corners, targets, cut text, drift from the mock) are already in `measured.md`; these lines need an eye. A line with a date came from the owner.

## Against the mock

1. Same blocks in the same order, same grouping, same emphasis. Name everything that is in the app and not in the mock, and the other way round, unless the spec explains it. (Owner, 2026-11-23: additions nobody named reached the app.)
2. Same component for the same job: chip, tile, panel, dialog, menu. Same icon and icon size.
3. Selected, hovered, focused and disabled look different from rest and from each other.

## Weight and order

4. The first thing the eye meets is the page's one primary datum; the second is the list.
5. No line, border or fill is louder than the content it separates. (Owner, 2026-11-25: heavy grey dividers passed a review that only checked numbers.)
6. Things that belong together sit closer than things that do not; no two groups touch; nothing is crowded while a large area beside it is empty.
7. Edges line up: headings with their columns, rows with each other across groups, both sides of a panel.
8. No figure or word stands alone without a label or a block that says what it is. (Owner, 2026-11-22.)

## Words

9. Every title, label, chip, hint and button says what it counts or does without the rest of the page. (Owner, 2026-11-22: names, titles and labels must be easy to understand.)
10. The same thing has one name everywhere on the page and matches GLOSSARY.md; numbers in the title, chips and list agree.
11. Buttons in Title Case, the rest in sentence case; no advice, no alarm (PD10).

## Colour

12. Green, amber and red mean state only; blue means action, focus or selection only; an agent's colour is only on its mark.
13. Nothing essential is said by colour alone.

## States

14. Empty, no match, loading and failed each say what happened and what to do next; none looks like another.
15. A long name keeps the row's height and columns, and its full text can be reached.
16. The smallest window keeps every action reachable; a panel over the list leaves a clear way back.
17. A dialog names what goes and from which agent; the safe choice is as easy to find as the other one.
18. A toast or menu covers nothing the person needs at that moment.

## Not judged here

Motion, speed, how a click feels, the traffic lights and the real window: list them as not checked. Whether the page is beautiful is the owner's.
