# Connected projects and a shared liaison

**Status:** done (EVRTWR-100-FEAT, 30 December 2026)

## The problem

With one liaison per project, most messages stayed inside a project. On 23 to 25 December about 225 of 280 messages were between a liaison and its own worker, and only about 55 went to another project.

## What changes

1. **Connected projects:** the user makes a group, for example ever-admin and ever-news. Only projects in the same group can ask each other or send requests.
2. **A question** ("which fields does this API return?"): the worker starts a short-lived helper that reads the other project and answers. Nobody there is interrupted.
3. **A request** ("please add this field"): becomes a task in the other project's queue (101). It waits there until the user approves it, because an agent's request is never the user's approval.
4. **A shared liaison**, only when the user adds one: for a time in which several projects change together. It is shown under the group.

## The shared liaison

- Created with "Add shared liaison" in the group, with a name and photo like everyone else.
- Runs in a folder of its own, `data/groups/<group>/`, and can read all projects of the group. It has no tool for changing files or running commands.
- The agreement between the projects is a document in that folder. The liaison proposes the text, and EverTower saves it, so that the liaison needs no right to write. Lasting agreements are copied into a project by its worker.
- When it is ended, the agreement stays for the next one.

## What the test showed

In Claude Code, a liaison in a separate folder with access to two test projects found the planted mismatch: one sent `displayName`, the other read `name`. It named file and line on both sides and changed nothing. Access to one search across both projects at once was refused, so it searched them one by one.

With the finished role file, a real shared liaison wrote the request and the agreement in the exact form that EverTower reads.

**Workers of connected projects**, one short question and one request each:

- pi read the other project and wrote the request.
- Claude Code did both once it could read the folder. Before, it said that it couldn't, and still wrote the request.
- Copilot wrote the request. It couldn't ask for access in this test, because nobody was there to answer.

Not tried: Copilot with access to the other project, a shared liaison in pi or Copilot, and one employed in the real EverTower.

## Different from the plan

- The shared liaison runs in Claude Code only, like every candidate.
- A worker may look a question up itself instead of starting a helper. That is up to the worker.
- The projects of a group can't change while its shared liaison is running, because its session can only read the folders it was started with.

## What stays

Liaisons of a single project keep working. Nora and Robin stay as they are until the user decides.
