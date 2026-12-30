# Import workflows, with their roles

**Status:** done (EVRTWR-103-FEAT, approved and built on 30 December 2026)

## What the user wants

Write a workflow outside EverTower, then import it or put it into a folder that EverTower reads. EverTower checks it, suggests adjustments, creates the agents it describes, and lets the user refine them.

## One file for a workflow

A Markdown file. The top says who does what and when. Below it, each new role has its instructions. Roles that already exist only need their name.

    ---
    name: Weekly market report
    steps:
      - role: market researcher
        task: Find this week's prices, with sources.
        when: every task
        then: next step
      - role: worker
        task: Make the Excel sheet and the PDF.
    ---
    ## Role: market researcher
    description: Finds market prices, with sources.
    tools: Read, Grep, Glob, WebSearch, WebFetch

    You find market prices. Name the source of every number.

## Two ways in

- **Import** in the Workflows window: choose a file, or paste the text.
- **A folder:** `workflows/` in EverTower's `data` folder, or one the user chooses. New files appear in the Workflows window as "Found". Nothing is used by itself.

EverTower watches the folder while it runs. A new, changed or deleted file shows up within a few seconds, also in an open Workflows window: no reload, reopening or restart. Files added while EverTower was off are found at the next start. A half-written file is checked again once it is complete.

A changed file never changes a workflow that is already in use. It shows "The file has changed", with what is different and an "Update" button. Deleting the file doesn't delete the workflow.

An "Example file" button gives a file to start from. Any AI can write one from it.

## The check

Always, without AI:

- **Must be fixed:** the file can't be read, a role has no instructions, a tool doesn't exist, a step has no task.
- **Suggestions**, each with a button that applies it: no worker step, a reviewer before the work is done, a role that is very similar to an existing one, a helper with more tools than its task needs, a missing "when".

On a click, "Ask for suggestions" also lets an AI look at whether the roles and tasks fit together. It uses an AI tool that is already set up on this computer, and says so before.

## Choosing the agents

The file is read at once, and the window lists every agent in it, with its steps, instructions and tools. For each one the user chooses:

- **Create new:** saved as a new role. With a name that is taken, it needs another one.
- **Use an existing one:** the steps then use that role, and the one from the file isn't saved.
- **Replace an existing one:** its instructions become those of the file. Only for the user's own roles, never for those that come with EverTower. The window shows the differences and which workflows and people use the role. The version before is kept.
- **Merge:** with an existing role, or with another one from the file. The result is one role, see below.
- **Leave out:** its steps are removed from the workflow.

EverTower compares names, descriptions and tools with the existing roles, says why two are similar, and preselects a suggestion. Replacing and merging are never preselected. Without a similar role, "Create new" is preselected. "Ask for suggestions" can also compare the instructions.

Nothing is saved until the user has seen the instructions and tools, can edit them, and clicks "Save".

- Roles are saved in the folder for own roles.
- Then the workflow opens in the editor, for a project the user chooses.
- Helpers don’t need a name or photo. To talk to one, the user meets the saved role with "New candidate", which gives it a session of its own.

## Merging two roles

- The result is either **a new role**, and both others stay as they are, or **the existing role**, which then changes everywhere it is used. The version before is kept. A role that comes with EverTower can only be merged into a new one.
- An AI writes one set of instructions from both, without repetition, and lists where they contradict each other. It uses an AI tool that is already set up on this computer, and only after a click. Without one, both texts are put below each other for the user to edit.
- The user sees both originals beside the result, and can change its name, description, instructions and tools before saving.
- Tools: those that both have are chosen. Those that only one has are listed, and the user adds them. So merging never gives a role more rights unnoticed.
- The steps of the imported workflow then use the merged role.
- Also in the Roles window, for two roles that are already there.

Only roles are merged. People keep their name, photo and history.

## Getting better over time

- **Edit instructions** in the Roles window, for own roles. The version before is kept, and can be brought back.
- **Export** a workflow with its roles as one file, for another computer.

## What the tests showed

- **Open sessions and new roles:** Claude Code uses a new or changed role at once. Copilot uses changed instructions at once, but finds a new role only after the session is closed and continued. The window says so when the project's worker is open in Copilot. pi gets the instructions from EverTower.
- **Merging with an AI** worked in Claude Code, pi and Copilot, each in under 15 seconds. All three named the planted contradiction, but didn't always keep the same side. So the user has to read the result.
- **An AI's suggestions** were tried in Claude Code. It noticed a report that was sent before it was checked.
- **A file written by an AI** from the example was read, apart from one unknown word that EverTower named. AIs put the file into a code block, so that is accepted.

Not tried: a real workflow imported into the user's EverTower and run from start to end, and a new role in an open pi session.

## Different from the plan

- "Update" is the entry marked "Has changed" and then "Save", because the steps are looked at once more. The steps of the file replace those in the workflow, also those changed in EverTower.
- Meeting a role from the file as a candidate happens after it is saved, with "New candidate".
- When an AI tool gives no usable answer, the next one on the computer is asked.

## Risks

- A file from someone else can contain harmful instructions. That is why nothing runs or is saved before the user has seen it, and tools that can change files or run commands are marked.

## Not included

- A shop or list of workflows from the internet
- Changing a role without the user
