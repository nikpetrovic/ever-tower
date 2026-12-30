# Auditors that work in every project

**Status:** done (EVRTWR-098-FEAT, approved on 30 December 2026)

## The problem

The instructions of the five auditors were in EverTower's own `.claude/agents/`, so only agents started in that folder found them. For any other session EverTower said that the role "has no instructions yet", which was also the wrong reason.

## What changes

1. The auditors are included roles, `roles/tower-<type>-auditor.md`, like writer and reviewer. After `npm run setup` they work in every project, in Claude Code, pi and Copilot.
2. A new auditor from the page runs in the project, not in EverTower's folder.
3. Each file is complete. The rules that were in `docs/guides/auditing.md` are at the end of all five, because another project can't read that guide. A test checks that they are the same.
4. EverTower tells an auditor the folder for the reports, `data/audits/<project>`. An auditor that hasn't been told puts the full report in the answer and writes no file.

## What stays

- Auditors only report. They have no tool for editing. Bash could still write, so not changing the project is an instruction there, not a technical limit. It was the same before.
- `npm run audit <type> <project>` works as before. For it, `.claude/agents/` has short versions that point to the files in `roles/`.
- Someone employed or met as an auditor before this change goes on in EverTower's folder.

## Good to know

The folder for reports is outside the project, so the agent may ask before it writes there. EverTower doesn't answer such a question.
