# 050: Chat with selected agents

**Status:** complete (EVRTWR-050-FEAT, 25 December 2026)

A conversation the user creates is a regular chat over the whole page, without the "To you" panel **[user]**. The ready-made conversations keep List and Lanes.

- **To all members:** no tag is needed **[user]**. Offline members wake up, and are named before sending. A member who can't be woken is named too, and the others still get the message.
- **What is in it:** the user's messages there, and what each agent says to the user from then on, until the user writes to that session somewhere else **[call]**. An answer from the "To you" panel stays in the conversation of its question.
- **Each agent gets its own copy** and doesn't see the other answers. The first line of the message names the others, so that they can write to each other. Passing every answer on would use much more of the user's limit.
- **Yes and No** go only to the agent who asked **[call]**. "Write again" goes only to those who didn't get the message.
- **Questions:** a message to several agents settles only what was asked in the same conversation, and only once that agent has replied **[call]**.
- **Red numbers** count messages to the user that haven't been on the screen, for "Everything" and each chat **[user]**. The browser remembers them for a day; older ones count as read. On the first visit nothing is new. A message counts as seen when its panel or chat is open in a visible window, also when it is further down; the marker there says how many are below **[call]**.
- **Earlier messages** to the members aren't in the chat. They are in "Everything".
