# AGENTS.md — ever-tower

Read this first. It is the refresher for any agent working in this repo.

## What this project is

A local live dashboard of AI agent sessions and the messages between them. The user can answer the agents from it. See `README.md` and the kickoff doc `docs/dev/architecture/plan/001-ever-tower-kickoff.md`.

## Rules

- **Plan first.** Every feature or decision gets a numbered doc under `docs/dev/{features,enhancements,architecture,issues}/plan/NNN-slug.md`, moved to `complete/` when done. Numbers are shared across the folders.
- **Issues:** every piece of work has a GitHub issue titled `EVRTWR-NNN-TYPE: Title`, where NNN is the number of its plan (not GitHub's own number) and TYPE is FEAT, FIX, ENH, ARCH, DOCS or CHORE. The pull request has the same title, and its text contains `Closes #<GitHub number>`.
- **Branches:** work on `feat/EVRTWR-NNN-short-name` (or `fix/…`, `docs/…`, `chore/…`), with the ID of the issue in the name, never on `develop` or `main` directly. Every branch starts from an up-to-date `develop`, and only after the previous branch is merged.
- **Going ahead:** once the user has approved a plan, commit, push, open the pull request and merge into `develop` without asking again, unless the user says otherwise. Merge only when all checks pass. `main` still needs the user's go-ahead.
- **Privacy and secrets:** agent transcripts contain code, file contents, tokens and personal data. ever-tower runs on this machine only, binds to `127.0.0.1`, never sends transcript content to any outside service (two exceptions, approved by the user: messages of the one conversation that Signal is in, and the summaries that its agents write for the phone, go through Signal to the user's own phone, without recognised secrets, see plans 068 and 076; and for a suggested reply, the end of an agent's open question goes to the AI provider that this agent already uses, without recognised secrets; see plan 063). The text of roles and workflows, never of transcripts, also goes to the AI provider of a tool on this computer when the user clicks for it (103). It redacts obvious secrets in the view. Never commit sample transcripts without scrubbing them.
- **Read-only towards agents:** never write into another tool's data folders (`~/.claude`, `~/.pi`, `~/.copilot`, sockets) unless a spec says so and the user approved it. What ever-tower does towards agents is send the user's own messages (specs 003, 020 and 058), wake an offline agent the user tagged or answered (044), and tell their receivers when the user removes one (034), give a pi session the role the user chose (051), start, employ or end a candidate the user meets (057), limit a pi session to reading while its agent is a candidate (115; EverTower never starts or ends pi or Copilot itself, and a session in Copilot only counts as a candidate's when Copilot says that it has nothing but reading tools), and pass on what the user writes on their own connected phone (068), and only after they press Enter or a button, or send it from that phone. Never send to the user's agents while testing: use throwaway sessions or the stand-ins `tests/e2e/fakeClaude.mjs`, `fakePi.ts` and `fakeCopilot.mjs`. For Signal it is `fakeSignal.mjs`: never use the user's Signal account in a test, and never write down its number.
- **Nothing deceives the user:** a role in EverTower always comes with instructions the agent really has. EverTower never shows it as active without proof, and doesn't offer what it knows won't work: it says why, and what to do instead, step by step. When it can't tell, it counts as not working (051). A changed role file never changes an agent in pi before the user has approved it (053).
- **Tests first** (TDD), 80%+ coverage for the event parsing and merging code.

## Layout

- `src/server/`: `tail` (new lines of a file) → `transcript` and `inbox` (parse) → `store` (SQLite, raw facts) → `join` (one item per message) → `collector` (polls files and status) → `http` (page, API, live events). `agentFiles` reads the instructions of roles, `roleCheck` decides whether an agent can have a role and what to do otherwise, and `rolesInUse` applies that to open sessions. A session belongs to a person and has a tool; a person's own `tool` only says where new sessions are expected (054). `history` tells whether a session can still be continued; if not, a successor takes over (056). `outbox` saves and sends the user's messages, and `courier` runs the helper session that delivers them. `main` starts it.
- `pi/ever-tower.ts`: the add-on that runs inside pi. The user copies it to `~/.pi/agent/extensions/`, so it needs nothing from this repo. `piLink` talks to it, and `pi` reads pi's session files.
- `copilot/ever-tower/extension.mjs`: the add-on that runs inside GitHub Copilot, in plain JavaScript because Copilot can't load anything else. The user installs both add-ons with `npm run setup`; EverTower itself never writes to `~/.copilot`, `~/.pi` or `~/.claude`. The setup can run again at any time: it only adds or updates EverTower's own files. `places` says on the page where EverTower looks and what is missing (079). `piLink` talks to it too, and `copilot` reads the session files. The add-on also asks Copilot which role is active, with its file and tools; a role there counts only when both are exactly those of the role's file (093).
- `roles/`: the roles that come with EverTower, all named `tower-…` so that they never compete with a file the user has. The setup links this folder and the user's own (`rolesDir`) into `~/.claude/agents`, because Claude Code drops a role's limits when it can't find the file (084). `roleFolders` knows both.
- `src/shared/`: types, and pure logic used by the page (`select`, `mask`, `profile`, `short`, `tags`, `labels`).
- `src/web/public/guide/`: the installation guide, plain HTML so that it also opens as a file before EverTower runs. Update it whenever a step of the installation, an add-on or the settings file changes (060).
- `src/web/`: the React page. Photos are in `src/web/public/faces/`. The picture of the Signal account is in `assets/signal/`.
- Claude Code's transcript format is internal and can change. Everything that knows it is in `transcript.ts`, `status.ts` and `courier.ts`. Unknown records are skipped; broken ones become a warning on the page.
- `src/shared/tasks.ts`, `src/server/queue.ts`, `src/server/queueRoutes.ts`: the tasks of each project. A coordinator's reply holds them in code blocks called `task`, and EverTower saves them as drafts. Only the user's click moves one into the queue: never add a way for agents to do that. Tasks of one request (`src/shared/requests.ts`) wait for those before them and get their results as quotes, never as an approval. The coordinator's session runs in `data/coordinator`. Claude Code forgets its other folders when a session is resumed, so every start, wake and restart command names them.
- `src/web/TasksPage.tsx`, `src/web/ProjectLane.tsx`: the Tasks page, with a lane for each project (113). `src/shared/waiting.ts` holds the rules for its signs. They say what has happened, never that someone is blocked. `useTasksPlace` keeps the open lane, task or request in the address.
- `src/shared/groups.ts`, `src/server/groups.ts`: connected projects. A worker's request to another project is a `task` block in its answer, and becomes a draft only for projects that the user has connected with its own. A shared liaison works in `data/groups/<id>` and has no tool for writing: EverTower saves the `project-agreement` block of its answers there.
- `src/shared/workflows.ts`, `src/server/workflows.ts`: who does what in a project. The worker gets the steps with its introduction and what is due with each message. A helper's run counts only when it is in the session's file. In pi, the add-on starts the helpers, with instructions the user has saved.
- `src/shared/imports.ts`, `src/shared/importChoices.ts`, `src/server/import*.ts`, `src/server/ownRoles.ts`: workflows from files, with their roles. A file is only read and shown: never save or use anything from it without the user's click. Only `ownRoles.ts` changes role files, only the user's own, and it keeps the version before. `advice.ts` asks an AI (103).
- `roles/tower-*-auditor.md`: the auditors. The part "Rules for every audit" must stay the same in all five; a test checks it. `.claude/agents/` has short versions for auditors that run in this folder and examine a project beside it (`npm run audit`). They point to the files in `roles/` (098).

## Commands

- `npm run audit <type> <project>` starts an auditor in a terminal. Only the user starts one, there or on the page.
- `npm start`, which builds the page if needed, or `npm run dev` for the server and the page with live reload (`npm run dev:page` is the page alone, beside a running EverTower)
- `npm test`, `npm test -- --coverage`, `npm run typecheck`
- `npm run build && npm run test:e2e` (uses the installed Chrome)

Test records in `tests/fixtures.ts` are invented. Never paste real transcript content there.

## Related projects

- `../ever-admin` (ever-admin-services, ever-news-services, admin UI) and `../ever-news` (mobile app). Their agents communicate per `../ever-admin/docs/guides/ever-news-contract.md` ("How the agents communicate").
