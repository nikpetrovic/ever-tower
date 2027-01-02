# 164: Pass on what an agent couldn't send

**Status:** complete (EVRTWR-164-FEAT, 2 January 2027)

## Problem
A researcher wrote a request to two colleagues in a reply to the user, because the file of its role names no tools for messages. Nobody got it. EverTower knew that, but only said so in the profile.

## What was built
- A closing reply that addresses a colleague with @ shows "… didn't get this" with the reason, and **Pass on to …**. Only when the role of one of the two allows no messages: everyone else writes themselves.
- After the click: "On its way", then "Passed on" once it is in the colleague's session.
- Agents without the tools are told to write this way, and to say that nothing has been sent.

## Decisions
- **Only on a click.** The user decides, so it also reaches someone whose own role allows no messages.
- **Still a colleague's message:** the usual frame says that it is no approval and no new work. In pi the read-only limit applies. Keys are taken out, and the switch for messages between agents counts.
- **The way back:** the receiver is asked to answer in a reply that begins with @ and the sender's name, so the same button brings the answer back.
- **Once per receiver.** One that failed can be tried again.
- What was already passed on in the conversation with a candidate isn't shown as missed.

## Code
`src/server/missed.ts` (who is addressed, and who has it), `passReply` in `src/server/post.ts`, `src/web/Missed.tsx`.
