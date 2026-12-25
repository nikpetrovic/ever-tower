# 020: pi agents in EverTower

**Status:** complete (EVRTWR-020-FEAT, 25 December 2026)

## Why

The user also works with pi and wants it in EverTower. They start every pi session themselves; EverTower only connects to open ones and never starts or closes any **[user]**.

## What was tested (25 December 2026, pi 1.11.0, a separate test session)

| Test | Result |
|---|---|
| Message with two lines, quotes and special letters | saved in pi exactly as sent |
| Message while pi was busy | waited until the work was finished |
| Urgent message while pi was busy | went in after the current step, before the waiting message |
| Same message sent twice | delivered once |
| Dangerous command asked for in a message | the `safe-guard` add-on asked in the console first |
| `/reload` and `/new` | reconnected by itself; `/new` gives a new session ID and no name |
| `/quit` | connection file removed |

## The add-on: `pi/ever-tower.ts`

- One file, copied to `~/.pi/agent/extensions/`. Only with the user's approval.
- Listens on `~/.ever-tower/pi/<pid>.sock`, in a folder only the user can open. No network.
- Answers two requests: `status` (session, folder, name, busy) and `message` (session, id, text, urgent). A message for another session than the open one is refused.
- Sends nothing by itself and saves nothing.

## In EverTower

- **Person:** Max W Eversoft, a worker, with a man's photo **[user]**. The settings get an optional `pi` part: the pi folder, the connection folder, and which project folder belongs to which person. A pi person has no liaison.
- **Which sessions:** only sessions started in `eversoft` itself, not in the projects below it **[call]**.
- **Closing replies:** read from `~/.pi/agent/sessions`, read-only. The text of an assistant message with `stopReason: "stop"`. Same labels, short form and secret masking as for the others.
- **Status:** Working or Idle from the add-on. Without the add-on EverTower can't see that a session is open, so it shows Offline. A stale connection file counts as closed.
- **Sending:** straight to the add-on, without a helper session, so it uses no tokens for delivery. Normal messages wait until pi is finished; urgent ones go in after the current step, still only after the user confirms. "Read" when the text is in pi's file.
- **Where to answer:** pi takes a message from EverTower as typed by the user, so approvals can be given here too. A question on pi's screen still needs the console.
- **Lanes, filters, profile:** as for everyone else.

- **Names:** a session without a name is called "eversoft worker", with the end of its ID when there are several **[call]**.
- **Forks:** what a forked session has copied from its parent isn't shown again **[call]**.

## Limits

- While pi waits for an answer on its screen, such as from `safe-guard`, it counts as Working.
- Messages between pi and Claude agents are not included.

## Steps, tests first

1. Settings: the `pi` part and people without a liaison.
2. Reading pi's session files.
3. Connection: status, stale files, time limits.
4. Sending through the right channel for each person.
5. Page: photo, console help, where to answer.
6. Tests of the add-on itself, and a browser test with a stand-in for pi.
7. A last check with a separate pi session, then the add-on is installed (approved by the user).
