# 117: Whoever comes back gets what they missed

**Status:** done (EVRTWR-117-FIX, 31 December 2026)

## The problem

The user wrote to three agents in one conversation. One of them couldn't start. After that was fixed, he took part again, but never got the earlier messages.

The cause: in a conversation with several agents, EverTower only sends to those who are running with an active role. The page says who "won't get this", but **nothing is saved for them**, so there is nothing to deliver later. They also never see what the others answered, because everyone only gets the user's messages.

Found in the code. It happened on another computer, so its data wasn't looked at.

## What changes

- A message to someone who can't be reached is saved as **waiting for them**. The page says "Sam gets this when he is back" instead of "won't get this".
- When their session runs again and their role is active, EverTower delivers everything in **one** message:
  - what the user wrote in the meantime, with the times
  - what the others in the conversation answered, marked as theirs and not the user's
  - "This is older. Read all of it first. Don't do what has been settled or is out of date, and ask if you aren't sure."
- **No button: it always happens by itself**, as the user asked. This includes messages missed before this change: EverTower finds conversations of the last 7 days in which a member has no copy of a message.
- After catching up, the agent says in the conversation, in a few sentences, where it thinks things stand and what it does next. If anything is unclear, it asks before it goes on.
- For messages from before this change, EverTower can't tell whether someone was left out on purpose ("Only to …"). So only those that went to several agents, and to nobody by name, are passed on, and they are marked as background, and the agent asks before it acts on them. From now on, "Only to …" is saved, and nobody gets those later.
- The user can take back a waiting message like any other.

## Limits

- Everyone gets each message once, also after a restart of EverTower.
- A long conversation is shortened to its newest part, and the message says so.
- Urgent messages are never delivered late. The page says that they didn't arrive.
- Nobody is started or woken for it.
- Recognised secrets in the answers of others are removed.
- Works in Claude Code, pi and Copilot.

## Tests

The user's case from beginning to end: three agents, one can't start, messages and answers, he comes back, gets everything once and in the right order. Also with a role that isn't active, a restart of EverTower, a message taken back, and someone who left the conversation.
