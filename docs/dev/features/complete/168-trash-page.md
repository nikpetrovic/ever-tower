# 168: The trash as a page

**Status:** complete (EVRTWR-168-FEAT, 2 January 2027). Replaces the window from 163.

The window was hard to work with, and nothing could be deleted for good before its 7 days were over.

- **A page** with its own address (`#trash`), like Tasks and Settings.
- **A section for each kind of thing**, shown only when something is in it. A new kind needs its place in `SECTIONS` in `src/web/TrashPage.tsx`, a name in `TrashKind`, and a part of EverTower that restores it.
- **Delete forever** for one thing, and **Empty trash**. Both ask once more, in the same place. Emptying sends the ids that are on the page, so that something deleted in the meantime stays.
- The text of a task deleted forever is erased from the database. Its id stays, so that the same draft in an old reply doesn't come back.
