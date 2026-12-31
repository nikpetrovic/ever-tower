# 118: Colleagues brief a new coordinator

**Status:** done (EVRTWR-118-FEAT, 31 December 2026)

## What the user gets

When a coordinator is employed, those who already work in its projects brief it without the user having to ask.

1. The window shows "Alex and Sam will brief Henry", ticked. The user can untick it.
2. EverTower asks each of them, in the user's name, for a short briefing: what they are working on, how far it is, what was decided and agreed with other projects, what is open, and what to watch out for.
3. They write it to the coordinator with `send_message`. It is in "Everything" and in the lanes.
4. When all have answered, the coordinator gives the user one short summary: what it has understood, and what it still wants to know.

## Rules

- Asked are the employed agents of the coordinator's projects who were in EverTower before it: the worker, and a liaison if there is one. Not auditors or other helpers, to save money.
- Whoever isn't running is asked when they are back (117). The coordinator is told whose briefing is missing, and doesn't wait for it.
- They only read and report. Nobody starts or changes work because of it.
- A briefing is what a colleague says. The coordinator checks what matters in the project.
- It happens once for each coordinator. Someone who takes over from a lost one is briefed too.

Every briefing costs one answer of each agent.

## As built

- A running session can't be added as a coordinator, because it needs its projects first. So employing is the only way in.
- The coordinator is asked for its summary when everyone who was asked has answered, or after 15 minutes if at least one has.
- Someone whose session can't write to others yet counts like someone who isn't running.
- Coordinators from before this change aren't briefed afterwards.
