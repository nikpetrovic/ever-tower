# 134: An answer from the phone never reaches the wrong agent

**Status:** done (EVRTWR-134-FIX, 1 January 2027)

Found by an automatic security review of 133. After a question from another conversation, a message that wasn't a reply could still go to the agents of Signal's conversation, who might take a "yes" as an approval:

- **After a restart,** because the last message on the phone was only kept in memory. It now comes from the database, and includes messages that may have arrived.
- **When the one who asked was one of several in that conversation.** Only when nobody else is in it does the message go through without a reply. Otherwise the phone is told to reply.
- **When it was longer than 20 characters.** The length no longer counts.

**Order (EVRTWR-135-FIX):** what counts is when a message was last sent, not when it was made, so one that is sent again is in its right place. A message of Signal's conversation counts only when it has certainly arrived, and one from elsewhere also when it only may have.

When it isn't known who wrote last, the message is held back. A reply to a message of the conversation, a name or `@all` always says who is meant.
