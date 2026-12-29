# 068: Signal as a contact

**Status:** done; the test with the real account follows with the user after the merge. Approved by the user on 29 December 2026 (EVRTWR-068-FEAT), including the privacy exception and approvals from the phone

Marks: **[user]** was asked for, **[call]** is my choice, **[test]** has to be shown with the real account first.

## Goal

The user writes with their agents from the phone. Signal looks and behaves like one more agent in EverTower, but behind it is the user's own chat in the Signal app **[user]**.

## What the user sees

- **Signal** is under "People", with its own icon, and can be chosen in "New conversation" like an agent **[user]**. It has no role, no project and no "Working".
- **Only Signal in a conversation:** a plain chat between EverTower and the phone.
- **Signal together with agents:** what the agents write there also goes to the phone, as "Marina R News: ...". What the user writes on the phone appears in the conversation as the user's message, marked "from Signal", and goes to its agents.
- With several agents, a message from the phone goes to all of them. Replying to one message in Signal, or beginning with "@Marina", sends it only to that agent.
- Signal is in one conversation with agents at a time **[call]**. The phone has only one chat for all of it, so otherwise nobody could tell who a message is for. When the user chooses it for another one, the page says that it leaves the first, which stays with its agents.
- Messages go to the phone whole, in several parts when they are long. Nothing is shortened, because the user wants to see all of a message before saying yes.
- A message that doesn't get through says so. A note above the text box counts those that may be missing, with "Send again".

## Setting it up

1. The user updates Signal CLI once: `brew upgrade signal-cli`.
2. In EverTower: "Connect Signal". It finds the account that Signal CLI already has, and shows a code of six digits.
3. The user sends this code from the phone to that account. This phone is now the only one EverTower listens to.

No numbers or settings to type in. The code works once, for ten minutes and five tries.

## Safety

- **Privacy:** this needs an exception to the rule that agents' texts never leave this Mac. Messages of a conversation go to Signal only while Signal is a member of it, end-to-end encrypted, to the user's own account. Recognised passwords and keys are left out. Other conversations, notes and updates are never sent.
- **Who may write:** only the Signal account that sent the code, recognised by its account ID, not by its name or number. Everyone else is ignored, and their texts are neither stored nor shown. If its safety number changes, EverTower stops and asks for a new code.
- **Approvals:** Claude Code agents still need them in their console. For pi and Copilot agents, a message from the phone counts like one typed in EverTower, so it can approve a merge or a deletion. Whoever holds the unlocked phone can do that.
- No ready-made yes and no suggestions on the phone **[call]**.
- Attachments, stories, groups and calls are ignored.
- EverTower never registers, links, or deletes a Signal account.

## How it works

- `signal-cli jsonRpc` runs as a child process of EverTower and talks over its input and output, so no port is opened. It starts only after "Connect Signal".
- Signal CLI keeps the account in `~/.local/share/signal-cli` and writes there itself. EverTower doesn't touch these files.
- Two programs can't receive for the same account at once. If another one uses it, EverTower says so and doesn't start.
- Messages from the phone take the same way as those typed in EverTower (`outbox`), with the source "signal". Each is remembered by its time stamp, so that none is sent twice after a restart.
- After a pause (Mac asleep), messages from the phone are delivered late. Those older than one hour are shown but not passed on. The phone gets a note about each, and the user sends it again if it still holds **[call]**.

## Order of work

1. **[test]** With the real account, only after the user's yes: connect, send one message each way, reply to a message, restart in between.
2. Connection, code and the plain chat.
3. Signal together with agents.
4. Guide and README.

Tests use a stand-in for Signal CLI. Real messages go only to the user's phone, and only test texts.

## Not included

Several phones, Signal groups, pictures and voice messages, starting agents from the phone.
