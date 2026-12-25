# 031: Ready-made answers, and the next question above the text box

**Status:** complete (EVRTWR-031-FEAT, 25 December 2026)

## Ready-made answers

- When an agent asks for an approval, a confirmation or an OK, its open message in "To you" has buttons with ready-made answers. One click sends the answer, and nothing has to be written **[user]**.
- "Yes" and "No", or "Yes to all" and "No to all" for several questions **[call]**. The question is quoted with the answer. What the user is writing at that moment stays.
- They are recognised by the wording, without tokens. Questions with "which", "what", "or" and similar have no buttons, because yes or no would not answer them **[call]**.
- No buttons when the agent can't get the answer (closed session, a question open on its screen), when it asks for an answer in its session, or when an answer is already on its way.
- An approval that only the console can give keeps its hint. The buttons are there all the same: a "No" is enough, and a "Yes" tells the agent the wish **[call]**.
- With several open sessions the answer goes to the text box, where the user chooses one. A second click within 0.6 seconds is ignored, because the next question may have moved under the pointer **[call]**.
- Buttons appear only when every question is visible in full. If the message is shortened and something is missing, or the question points to something further up ("Shall I go ahead?"), the user opens it with "Show all" first (032).

## After an answer

- The panel goes to the next open question below and stops when the lower edge of the message is at the upper edge of the text box **[user]**. It stays there when the text box changes its height, until the user scrolls or clicks in the list.
- Opening the panel, and a question that arrives while following, work as before.
