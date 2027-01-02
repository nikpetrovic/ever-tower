# 173: Answer in "To you" instead of a window

**Status:** complete (EVRTWR-173-ENH, 2 January 2027). Replaces the window of 160.

**Asked for by the user:** the window for answering should go. It showed that the agent was working, but never its reply. The question should open in "To you" instead.

- **Answer**, in the list, the lanes and the windows, and **Show the message**, on the Tasks page, open "To you" at that message. It is marked, and the cursor is in the text box. Where only the console counts, the panel says so and no answer is started.
- On the Tasks page the panel is beside the tasks, in the place of the chat there. Closing it brings the chat back.
- A message between agents isn't for the user, so the panel shows it only while it is the one that was opened.
- After such an answer the panel goes to its end, where the reply appears, and says while the agent is working. Going through the questions in the panel works as before: after an answer comes the next question.
- **Answer** looks like a button in the list, because it was overlooked as a link. List, Windows and Lanes say what they show when the mouse is over them.

Code: `openMessage` in `src/web/App.tsx`, `src/web/ToYouPanel.tsx`.
