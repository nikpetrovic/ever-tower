# 137: Clearer menu, and what each agent waits for

**Status:** done (EVRTWR-137-ENH, 1 January 2027)

**[user]** marks what the user asked for, **[call]** what I decided.

## The menu

- From the top: Home, Tasks, your conversations, agents, teams and groups **[user]**. Candidates, other running sessions, setup and help follow as before.
- "Everything" is called "Home" now **[user: "dashboard or home"]**, because it is where the messages are, and nothing like a dashboard with numbers **[call]**. Its ID in the database stays `everything`. The name is changed once at the start.

## Who is waiting

The reasons were already there, but spread over the lanes of the projects, and a click on "“B” waits for “A”" opened B.

- A list at the top of Tasks names every agent who can't go on, with the reason and one button to what the progress depends on **[user]**. Those who wait for the user come first.
- It covers tasks that need the user, queues that stand still, open questions, and messages without an answer while a task is under way. An agent who has asked someone but is still working isn't listed **[call]**.
- When several tasks wait for each other, the button leads to the first one the user can do something about.
- A closed lane no longer repeats what the list says **[call]**.

`src/shared/waits.ts` decides who is listed, `src/web/Waits.tsx` shows it.

## Limits

EverTower sees that nobody has written back, but not whether an answer is expected.
