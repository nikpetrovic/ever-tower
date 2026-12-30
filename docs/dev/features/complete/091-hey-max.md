# Hey Max

**Status:** done (EVRTWR-091-FEAT, approved on 30 December 2026)

From the phone, a message that begins with an agent's name speaks to that agent, who answers it. "Talk to Max" only changes the conversation.

- **What counts:** a greeting and a name ("Hey Max", "Hi Max how is it going?"), or a name followed by a punctuation mark or nothing ("Max, how is it going?"). A name later in the text, or "Max is wrong", is only a mention.
- **Already in the conversation:** only this agent gets the message.
- **Not in it:** Signal moves to the conversation with this agent and takes the whole message along. If the agent can't be reached, nothing changes and the phone is told.
- **Not clear:** a whole name always wins. When two agents share the first name, those in the conversation come first; otherwise EverTower asks.
- A reply to a message is still for the agent who wrote it, and old messages never move anything.
