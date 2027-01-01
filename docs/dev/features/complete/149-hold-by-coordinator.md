# 149: A coordinator puts work on hold when the user asks

**Status:** complete (EVRTWR-149-FEAT, 1 January 2027)

The user wants to tell an agent to put work on hold, also from the phone **[user]**. They approved: coordinators can put it on hold, and only the user can bring it back.

- The coordinator writes a block "on hold" with the name of the request, or the project and title of a single task. The rule comes with its list of tasks, so it needs no new role file (`src/shared/rest.ts`).
- It counts only when all of this is true (`rest` in `src/server/queue.ts`): the author is a coordinator, covers every project of the request, and answers the user: the last thing its session read before the reply came from them. When that was a message of another agent, nothing happens.
- Each reply counts once. An old one never puts something on hold again that the user has brought back.
- A card in the conversation shows how it is now, with the button that fits. If nothing happened, the user can put it on hold there.
- "Bring back" changes nothing by itself. The card has the button **Put back into the queue**, and shows what each task is about.
- The card and the Tasks page say which coordinator did it.

**Limits:**
- EverTower checks whom the coordinator answers, not what the user meant. A misunderstanding only keeps work from starting, and one click undoes it.
- A worker can't do it, and passes the wish on to the coordinator. Then the coordinator answers an agent, so the user has to click or to tell the coordinator.
