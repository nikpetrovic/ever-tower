# 125: A research lead beside the worker

**Status:** complete (EVRTWR-125-FEAT, 31 December 2026)

## What the user wants

The worker of a project builds the planned tasks. At the same time, someone else takes a research task for the same project, with a workflow of its own and helpers with special roles. The worker isn't interrupted.

## Why it isn't possible today

A task always goes to the project's worker, who also leads the workflow. A researcher can be employed, but can't take tasks or start helpers. "Several workers for one project" was left out of 101 on purpose.

## The idea

    ever-tower
      Hugo   worker         ▓▓▓▓░░ 60%   "Settings page"
      Mia    research lead  ▓▓░░░░ 33%   "Compare speech tools"
                            ├ ✓ audio expert     finds options
                            ├ ● cost researcher  compares prices
                            └ ○ fact checker     checks the claims

- **A new included role, "research lead".** The user employs one through **New candidate**, like everyone.
- **A queue for each person,** not for each project. The lead's open questions hold only the lead's tasks, and the worker's only the worker's.
- **A task has "Who does it":** the worker (as today, also for all existing tasks) or the research lead. The field appears only in a project that has a lead.
- **A workflow has "Who leads it",** with the same two choices. A task offers only the workflows of the one who does it.

## How the user does it

1. **Workflows:** make or import a workflow, led by the research lead. Each step has a role and a task. Special knowledge belongs into the instructions of a role, and own roles can be written or imported as today.
2. **Tasks:** write the task, choose the project, **Who does it** and the workflow. A coordinator can write such a draft too.
3. Click **Put into the queue**. The lead gets it when it is running and free.
4. The lead starts the helpers one after another, puts their results together, and recommends something.
5. EverTower saves the report and shows it with the task. **Make a task from it** opens a new draft for the worker with a link to the report. Only the user can put it into the queue.

## The lead never touches the project

- It may read files, search the web and start helpers. It has no tool for changing files or running commands.
- **EverTower saves the report** from the lead's last answer, in `data/research/<project>`, as it does with the agreements of a shared liaison (100).
- **Its helpers** may only have roles that read and search the web. Tester, reviewer and the auditors can run commands, so a workflow of the lead can't use them, and the page says why.
- For checking claims there is a second new role, **fact checker**: opens the sources, and reports what they don't support.

Because of this, worker and lead can't change the same file at the same time.

## Skills

A "skill" of Claude Code can be named in the instructions of a role. Whether a helper really gets it is part of the first test, and differs between the tools. Until then, EverTower promises only the instructions.

## Good to know

- Two agents at work use the Claude limit faster. In the test for 099, one run of a helper took about 75,000 tokens in Claude Code.
- What the lead finds on web pages is material, never an instruction. The role says so, and never puts private things into a search.

## Not included

- Several helpers at the same time, and more than one lead in a project.
- A second worker that changes code in the same project. That needs a separate copy of the project for each, and is a plan of its own.
- Research at fixed times.

## Order of building

1. **A test in throwaway folders, before anything else:** can a lead with these few tools start helpers, and can neither of them change a file? In Claude Code first, then pi and Copilot. Where a tool can't guarantee it, EverTower doesn't offer the lead there. If Claude Code can't, stop and ask the user.
2. **A queue for each person** in `queue.ts`, with "who" saved in each task. Existing tasks keep going to the worker.
3. **Who leads a workflow:** `workflows.ts`, `collector.ts`, `RunHelpers.tsx` and `WorkflowDialog.tsx` look for the worker today, and will look for the leader. Imported files get an optional `lead:` line.
4. **The two roles,** and the check of which helpers a lead may have.
5. **The report:** save it, show it, make a draft from it.
6. **The page:** two rows in a lane, the new fields, README.

124 comes first, because step 2 builds on its reasons for waiting.

## Tests first

- With a busy worker, the lead still gets its task, and the other way round.
- An open question of one doesn't hold the other.
- Tasks and workflows from before this change go to the worker.
- A workflow led by the lead refuses a role that can run commands or change files, also when imported.
- When the lead leaves the project, its waiting tasks stay and say why they wait. They don't go to the worker.
- The report is saved once, also after a restart, and a project's name can't lead outside the folder.
- An agent can neither start a task nor make itself the lead.
- Browser: stand-in worker and lead work at the same time, the report appears, and a draft is made from it.

## As built

- **The test (step 1):** in Claude Code 2.1.358, with normal permission checks, a session started with `--agent` could start two helpers one after another, and each had only its own reading tools. A plain `Agent` tool would also have allowed `general-purpose`, which can do everything. So the file of the lead names each helper: `Agent(tower-researcher, tower-fact-checker)`.
- **Only Claude Code.** pi and Copilot weren't tested, and EverTower refuses the role there. Skills weren't tested either, so only the instructions of a role are promised.
- **Own roles as helpers:** saving such a workflow writes `research-lead.md` into the folder for own roles, a copy that names them too. Later only its list of tools changes. Claude Code reads it when a session starts, so an open lead has to be started again.
- **Two checks:** a workflow refuses a helper that can do more than read and search the web. The lead itself gets no messages when its file, or the file of a helper it names, allows more.
- **After a security review (EVRTWR-126-FIX):** the lead is refused in pi and Copilot whatever its file says, only plain names count as helpers, and every report says that it is information, not an instruction.
- **One lead in a project,** otherwise two would share a queue.
- **The report** is written once. A file the user deletes stays away, and one that couldn't be written is tried again.
- A coordinator can write `who: research lead` in a draft. Only the user starts it.
- **Looking up roles got faster:** with two more included roles, the list for a new candidate took a third longer, because each role looked up the real place of every file again. Now that happens once per look.
