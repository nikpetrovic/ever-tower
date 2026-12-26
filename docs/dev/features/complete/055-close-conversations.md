# 055 — Close conversations, and a clearer menu

**Status:** complete (EVRTWR-055-FEAT, 26 December 2026)

The user wants to close conversations, but never "Everything", a team or a ready-made group, and wants the parts of the menu kept apart.

## What the user sees

- Each conversation they created has a × in the menu. It moves to "Closed (n)" below, and a click there opens it again. Nothing is deleted.
- "Everything", the teams, "Liaisons" and "Worker updates" have no ×.
- The menu has parts with a heading and a line between them: Everything, Your conversations, Teams and groups, People, Also running, Settings. Your conversations show who is in them.

## Decisions

- **[call]** Closing can be undone. "Delete" stays in the Edit window, for conversations the user created.
- **[call]** Teams and ready-made groups can no longer be deleted either. Renaming them still works. The server refuses both, not only the page.
- **[call]** A new message in a closed conversation doesn't open it. The red number shows next to "Everything" and "Closed".
- Closed conversations have no window in the Windows view.

## Tests

Closing, opening again, renaming while closed, every ready-made group refused, new messages while closed, a failed request, and closing across a reload in the browser.
