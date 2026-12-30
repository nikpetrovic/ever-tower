# Workflows and helpers

**Status:** done (EVRTWR-099-FEAT, 30 December 2026)

## Goal

The user decides for each project who takes part, who does what, and when. Nothing is given: a project may have only a worker. It works for software as well as for research, web pages, spreadsheets and documents.

## A workflow

A workflow is a list of steps, led by the project's worker. A worker with a tester is simply a short one. Each step has:

| Setting | Choices |
|---|---|
| Who | the worker, or a helper with any role, included or the user's own |
| What | the task of this step in the user's words, for example "find the open jobs and save them in data/jobs.csv" |
| When | every task, every few tasks (a number), once a day, only when asked |
| Result | goes to the next step, back to the worker to fix, or to the user first |

- Steps run one after another. Each gets the result of the step before.
- **A new project has no workflow and no helpers.** The user adds steps, or starts from a template and changes it.
- A workflow can be saved under a name and used in other projects. Each project has its own copy, so a change in one doesn't affect the others.
- Several workflows per project are possible. One is the default, which counts when the user says nothing.

Templates, only as a start:

| Template | Steps |
|---|---|
| Software | worker builds, tester, reviewer; security auditor once a day |
| Research and report | researcher gathers, writer writes, reviewer checks the facts |
| Data to document | researcher gathers, worker makes the page, spreadsheet or PDF |

## Saying otherwise

- **In the chat, in normal words:** "run all checks", "only the tester this time", "no checks for this one", "do a security audit now". It counts for that task only. The settings stay.
- **With a button:** "Run now" beside each helper, and "Run all".
- **Another workflow:** "use the report workflow for this".
- **Nothing said:** the default workflow of the project counts.

## How it works

1. EverTower keeps the settings, and counts finished tasks and the last run of each helper.
2. With a message to the worker, it adds one short line saying which steps are due for this task. Nothing is added when none is due.
3. The worker decides whether it was a real change. A question or a plan needs no check.
4. The worker starts the helpers one after another, in the order of the steps. They never work at the same time as the worker.
5. The worker handles the findings as set. A helper runs again at most once per task, so that they can't go back and forth.
6. The worker's answer says which helpers ran and what they found. Full audit reports are saved in `data/audits`.

"Once a day" means after the first finished task of a day. Without work, nothing runs and nothing is spent.

## Rules that stay

- A helper's role is real: its own instructions and tool limits. Where a tool can't guarantee this, EverTower doesn't offer it.
- A helper may do what its role allows. A checking role only reports; a role that may change files can produce something, such as a table. Only one agent works at a time, so two never change the same file at once.
- EverTower shows with each step what its role may do, and a step that wouldn't work in the worker's tool can't be added.
- A run counts only when EverTower sees it in the session, not because the worker says so.

## New role: tester

The included "test auditor" looks for gaps in all the tests from time to time. For every task, a tester is needed that runs the tests, tries what has changed, and reports what fails.

## What the test showed

Tested on 30 December 2026 in throwaway projects: a small function with a test, then a tester and a reviewer.

| Question | Claude Code | Copilot | pi |
|---|---|---|---|
| Can the worker start a helper with the role's instructions? | yes | yes | only with an addition to EverTower's add-on, tried as a small version |
| Did a helper with only "Read" stay unable to write a file? | yes, even with all permissions given | yes, even with all tools allowed | not tried; the helper is started with a list of allowed tools |
| Can EverTower see that a helper ran, and which role? | yes, in the session's files | yes, in the session's events | yes, the add-on starts it |
| Did they run one after another, at most twice each? | yes | yes | yes |
| Time for the whole task | 114 s | 95 s | 55 s |

- In all three, the helpers found a real mistake with rounding, which the worker then fixed.
- For a plain question the worker skipped both helpers (tried in Claude Code).
- **Tokens in Claude Code:** about 75,000 per run of a helper, two thirds of them reused from the cache. By estimate, the three runs were a bit more than a third of the cost of this small task. In pi a run took 3,000 to 9,000.

Not tried in that first test: a long conversation and a large project. The rest was tried while building:

| Tried with the finished feature | Result |
|---|---|
| A writer that makes a file, then the worker, then a tester (pi and Copilot) | works, one after another, with the result handed on |
| EverTower reads the runs from the real session files | right in both, also which agent it was |
| Copilot's own role while a helper runs | still read correctly |
| Research on the internet, then an Excel sheet and a PDF (Claude Code) | works: researcher, both files, then a reviewer that opened and checked them |

The pi test found a mistake: the line about due steps named only the helpers, so the worker left out its own step. It now names every step that is due.

**A limit:** tester, reviewer and auditors have Bash, which they need for `git diff` and tests. They could write with it. That they don't is an instruction, not a technical limit. EverTower must say so and not promise more.

## Not included

- Helpers that run by themselves at a fixed time, without the worker.
- Several helpers at the same time.

## Good to know

When a project has its own file for a role, that file is used, as for every role today. The list of helpers shows which file it is.

## As built

- `src/shared/workflows.ts` has the steps and templates, `src/server/workflows.ts` says what is due and what the worker is told, `src/server/workflowRoutes.ts` saves them. The window is `src/web/WorkflowDialog.tsx`.
- The worker gets the whole workflow with its introduction, which is repeated only when it changes or after a day. Each other message has one line with the due steps. Urgent messages have none.
- A task counts for "every few tasks" when files were changed or a helper ran before the closing reply. Changes made only with shell commands aren't seen, so such a task isn't counted.
- In pi, the add-on has the tool `run_helper`. It starts a pi process of its own for each helper, with the same model. pi gets the instructions from EverTower, so after a change to them the user has to accept the new ones in the workflow (EVRTWR-102-FIX).
- "Run now" sends the worker a normal message, which is seen in the feed.
