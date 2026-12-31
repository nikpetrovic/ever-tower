# 114: A menu that can be made wider

**Status:** done (EVRTWR-114-ENHANCEMENT, 31 December 2026)

The user found the menu on the left too narrow, with many line breaks, and asked for "Agents" instead of "People", because that is what they are.

- The right edge of the menu can be dragged, or moved with the arrow keys. A double click brings the normal width back. The browser remembers it.
- It is 290 px wide at first (before: 236 px), at least 200 px and at most 520 px. In a small window it gives way, so that the messages keep their room.
- `ResizeEdge` is the edge for both the menu and the panel on the right. `menuWidth.ts` has the limits of the menu, which are also in `styles.css`.
- The menu, the list for `@` tags, "New conversation" and the search in Roles say "agents".
