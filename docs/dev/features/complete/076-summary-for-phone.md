# 076: Send the summary of an agent's work to the phone

**Status:** done (EVRTWR-076-FEAT), asked for by the user on 30 December 2026

The note of 075 only says that there is an answer in the session. The user wants to read in Signal what was done.

- An agent in the conversation with Signal ends its answer about work that the user gave it in its session with a line `FOR MY PHONE:` and a short summary below it. EverTower sends that part to the phone, with the agent's name. This is the only text from a session that goes through Signal, and the agent wrote it for that.
- Everything before that line stays in the session. Recognised passwords and keys are left out, as always.
- Agents learn this from the line that EverTower adds to messages from that conversation (071), so it works for every tool and needs no setting.
- Such a part is sent however quick the answer was, but once, and never when it is more than an hour old or from before Signal joined.
- Without such a part, the note of 075 is sent as before.
- A reply on the phone to the summary, or to the note, goes to that agent. It never counts as the answer to a question in the session, because the phone doesn't show the whole of it.
- The line has to stand at the beginning of a line in exactly this form, so that talking about it sends nothing.
