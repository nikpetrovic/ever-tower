# 140: Chat from the Tasks page

**Status:** complete (EVRTWR-140-FEAT, 1 January 2027)

**Why:** the user wants to talk with an agent while looking at its tasks, either beside them or in the whole conversation.

**What changed**

- **Chat here**, next to the worker and the research lead of each project and next to every participant, opens a pane on the right. It is the same chat as in the menu, with the same draft. If there is none yet, it is created; a closed one is opened again.
- **Open chat** leaves the page for the whole conversation.
- **Chat** at the top of the page opens and closes the pane. It begins with the worker of the open project, otherwise with the last one chosen.
- The pane uses `ResizablePanel`, so it has the same width as "To you" and the profile. The browser remembers the width, and whether the pane was open. A profile takes its place until it is closed.
- The columns of the page follow the width of the page itself instead of the window, because the pane takes room too.

**Where:** `src/web/TaskChatPane.tsx`, `src/web/ChatButton.tsx`, `readyChat` and `chatBesideTasks` in `src/web/App.tsx`.
