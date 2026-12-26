# 059: Better conversations

**Status:** approved by the user, in progress (EVRTWR-059-FEAT, 26 December 2026)

Marks: **[wish]** came through EverTower, **[call]** is my choice.

## What changes

### 1. "typing…" in conversations

In conversations, below the last message: the photo, the name and three moving dots while an agent works **[wish]**.

- EverTower knows that an agent is working, not whether it is writing to you. So the line says "Marina is working…", not "typing…" **[call]**.
- "Marina waits for you in the console" when a permission question is open there.
- It disappears when the agent is finished. With reduced motion switched on, the dots stand still.
- Not in Lanes.

### 2. Agents' messages in two parts

Now the start of a long message and its questions run together. They get a clear separation **[wish]**:

```
Marina R News                                   21:10
I compared four weather services. Two of them are
free for our number of requests…
Show more
─────────────────────────────────────────────────────
Shall I use Open-Meteo?
[Yes]  [No]  [Answer]
```

- Upper part: how the message starts, and "Show more".
- Lower part: the questions, or when there are none, the last paragraph.
- A short message stays in one piece.
- The full text is shown in its original order, without the separation.

### 3. Your line breaks

Your messages over 600 characters are shortened, and that turns every line break into a space. The agents do get the line breaks; only the page loses them. The short form will keep lines, lists and empty lines **[wish]**. It then ends after 12 lines or 600 characters, whichever comes first **[call]**.

### 4. Editing a message you sent

A sent message is with the agent at once, so it can't be called back. "Edit" therefore works like this **[wish]**:

1. You click **Edit**. The agents who got the message are told: "Wait, I am rewriting this message. Don't act on it until the new one comes."
2. The text is in the text box, and the old message shows "Being edited".
3. **Send** delivers the new text with the note that it replaces the old one. The page shows only the new one, marked "Edited".
4. **Cancel** tells them that the old message still counts.

- An agent who is busy sees the note only after its current step. The page says so, and doesn't claim that it is waiting.
- A message that wasn't sent is simply edited, without a note.
- Someone who is offline can't be told. The page says so before you start.
- Only your own messages, and only the last one to the same people **[call]**: with older ones, the work has usually moved on.

### 5. Photos in "New conversation"

The list shows photos already. The people you have chosen will also appear at the top with their photos, and the new conversation shows them in its heading and in the menu **[wish]**. If something else was meant, a screenshot helps.

### 6. To the end after sending

After you send, the conversation always goes to your new message **[wish]**. Now it can stay at an open question, or where you had scrolled to. This is only about your own sending: when agents write, the page still doesn't pull you away.

## Order

1. Line breaks, and to the end after sending
2. Two parts, "working…", and photos
3. Editing

Each step is merged separately, once all checks pass, and EverTower is restarted after it.

## Tests

Tests first. Shortening with lists, code, empty lines and hidden secrets; two parts with and without questions; working, waiting and finished; sending while scrolled up and at an open question. Editing: cancel, send, a busy agent, an offline one, two receivers with one offline, a restart in the middle. Browser tests for sending and editing. Editing is also checked with a real throwaway session.

## Not part of this

Editing agents' messages, and a history of old versions. Afterwards 061: OpenAI Codex.
