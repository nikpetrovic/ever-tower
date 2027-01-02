# 165: Results that the whole team can read

**Status:** complete (EVRTWR-165-FEAT, 2 January 2027)

## Problem
Researchers and coordinators can't write files, by design. Their plans and findings only existed in a reply to the user, so no colleague could read them.

## What was built
- An agent ends a finished result with the line `SAVE FOR THE TEAM: title`. EverTower saves the reply as `data/team/<project>/<title>-<first name>-<sign of the author>.md`, and shows the place below the reply.
- Every agent is told where the folder is, and to look there first. Those who can't write files are told how to save. Workers, liaisons and auditors aren't: they change the project, only answer, or have a folder of their own.

## Decisions
- **EverTower writes, not the agent.** So nobody needs the right to change files, which would also open the code to them.
- **Outside the projects:** nothing appears in a repository that the user hasn't asked for. Claude Code may ask once before an agent reads there.
- **The same title replaces the earlier version** of the same agent. Each reply is saved once, so a deleted file doesn't come back.
- **Only information:** each file says whose it is and that it is no approval. Keys are taken out, the part for the phone is left out, and names can't lead to another folder.
- Candidates can't save anything, and nothing is saved while messages between agents are paused. It is made up for afterwards.
- **Agents in pi aren't told about the folder (166).** pi asks nobody before it acts. A message from a colleague limits it to reading, but a file it reads doesn't. Limiting it there too would keep it from building after a plan the user gave it. So it reads a result when the user names the file.

## Code
`src/shared/result.ts` (the line), `src/server/results.ts` (the files), `src/server/introduction.ts` (what agents are told).

## Fixed along the way
- A message passed on to someone who wasn't open could wait forever when `claudeLinkDir` is not set. Every change of a status now looks at what waits.
- When a listener of the server caused another change, the page got the newer state first and the older one after it, and kept the older one. `src/server/inOrder.ts` now delivers events one after the other.
