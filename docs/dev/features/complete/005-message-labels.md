# 005: Labels with icons and colours

**Status:** complete (EVRTWR-005-FEAT, 24 December 2026)

Every message shows at a glance what it is **[user]**. Before, a finished note to the user simply had no label, and an update looked like a message to nobody.

| Label | Colour | When |
|---|---|---|
| For you | solid orange, star | a note or answer that still waits for the user |
| Question | purple, question mark | the message asks something; can stand next to "For you" |
| Done | green, tick | marked done, taken off the list for the user, or answered |
| Replaced | grey, circle arrow | the agent rewrote the note later |
| Info | blue, i | a note that is only for information |
| Note, Edited note | grey, pencil | any other note between the agents |
| Update | yellow, pulse | an automatic summary of a worker's session, shown as "about their work" |
| Urgent | solid red, exclamation mark | an urgent message from the user |

## Details

- Only what needs attention is solid. Everything else is soft, so that the star stands out **[call]**.
- Labels come from the text and the inbox section. No tokens are used.
- "Question" looks only at the summary or first sentence of a long message **[call]**: nearly every long message has a question mark somewhere. A question without a question mark, such as "Please confirm", gets no such label.
- Other messages between agents have no label.
