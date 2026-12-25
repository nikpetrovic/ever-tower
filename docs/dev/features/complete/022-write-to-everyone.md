# 022: Write to everyone

**Status:** complete (EVRTWR-022-FEAT, 25 December 2026)

## Why

The user wants to write to all agents at once **[user]**:

| Written | Who gets it | Who replies |
|---|---|---|
| `@all …` | everyone running | everyone |
| no tag | everyone running | only agents affected by it |
| `@Name …` or "Answer" | those people, as before | as before |

## How agents know

The message starts with one extra line, after `URGENT` if it is urgent. The rules of the other repos don't change.

- `TO EVERYONE: please reply, even if this changes nothing for you.`
- `TO EVERYONE: reply only if this affects your work. Otherwise carry on and don’t reply.`

## Behaviour

- Before sending, the panel says how many agents get it, what is expected of them, and who isn't running.
- Shown as one message in every view, with "Read by 2 of 3" and, for `@all`, "No reply yet: …". A reply is anything the agent writes to the user after reading the message **[call]**.
- It answers no open question, unless it was written with "Answer" **[call]**.
- Someone with several sessions gets it where the work is; the user can choose another one **[call]**.
- A mistyped name such as `@nroa` stops the message, so that it never goes to everyone by accident **[call]**.
- "Write again" goes only to those who didn't get it.
- **Urgent** without a tag still ticks nobody. With `@all` it ticks everyone, and the user confirms as before.

## Cost

Every agent that gets the message uses tokens to read it, and Claude agents a few more for the delivery.
