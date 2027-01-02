# 163: A trash for deleted things

**Status:** complete (EVRTWR-163-FEAT, 2 January 2027)

## Wish
Something deleted by mistake can be picked back for some days.

## What was built
- **Trash** in the menu, under Setup: what was deleted, when, and how many days are left, with **Restore**.
- It holds tasks, requests (one entry with all their tasks), workflows, roles, conversations and groups of connected projects, for 7 days.
- Before, tasks were only hidden, without a way back. Everything else was deleted from the database at once.

## Decisions
- **Nothing starts by being restored:** a task from the queue comes back as a draft. A conversation with Signal comes back closed, and opening it follows the usual rules.
- **As it was:** the same id, so the messages of a conversation and the agreement of a group are there again. A default workflow is the default again.
- **Same checks as for new things:** a name that is taken by now, or a role that a workflow needs and no longer exists, is refused with the reason. The entry stays.
- **Order in a request:** a task that needs another one in the trash says which to restore first.
- **After 7 days:** the entry goes, and the texts of its tasks are emptied. Their ids stay, because the same draft is still in an old reply and would come back. This is done at the start, and whenever the trash is used.
- **Not in the trash:** removed messages (their agents were told to ignore them), removed agents (they can be added again), and things deleted before this version.

## Code
`src/server/trash.ts` keeps the entries. Each part registers how its kind is put back (`trash.restores`). Page: `src/web/TrashDialog.tsx`.
