# 057 — Get to know an agent, then employ it

**Status:** approved by the user on 26 December 2026, including the changes marked **[changed]** after the test with real Claude Code. All three steps are done.

The user wants to start agents from EverTower without a terminal. There can be several with a similar role in one project, each tuned for its own topic: one researches weather APIs, one stock markets, one the right technology. The same goes for auditors. Before employing someone, the user talks with them until both agree on their purpose. **[user]** marks what the user asked for, **[call]** what I decided.

## What the user sees

**1. Meet a candidate.** **+ New candidate** below the people asks only for the project, the role, and a photo and name, both filled in. EverTower starts Claude Code in the background.

**2. Talk [user].** The candidate appears under **Candidates** in the menu, apart from the people. Their conversation opens. The candidate knows that this is a conversation before employment: they ask about goals and limits, may read the project to ask better questions, and don't start working.

**3. Agree.** **Write down what we agreed** asks the candidate for a short assignment. It then appears in an editor, where the user can change every word:

```
┌ Employ Clara R News ─────────────────────────┐
│ Topic       [Weather API]                    │
│ Assignment  [Goal: find a weather API for…   │
│              Must have: worldwide, daily …   │
│              Not part of it: writing code    │
│              Result: one recommendation …  ] │
│ May use     Read, Grep, Glob, WebSearch, …   │
│                 [Keep talking]  [Employ]     │
└──────────────────────────────────────────────┘
```

**4. Employ [user].** The candidate becomes a colleague, gets the full role and starts to work. They remember the whole conversation. The menu shows "ever-news researcher · Weather API", so similar ones can be told apart.

**Or not:** **Don't employ** ends the session and removes the candidate, after asking once.

Later, the assignment is in the profile. The user can change it there at any time, and the person gets the new version with the next message.

## Several people with the same role

- Any number of people can have the same role in one project **[user]**. The role gives the instructions and limits they share, and the assignment gives each one their own purpose.
- EverTower tells them apart by their session, not by their role. **[changed]** Claude Code chooses the session's ID and prints it at the start. EverTower takes it from there and compares it with the list of sessions, so there is no guessing.
- When the user starts `claude --agent researcher` in a terminal and there are several researchers, the session is nobody's until the user says who it is, as today after a move (054).
- When someone can't come back (056), the successor gets the assignment too. **Meet a successor** in the profile starts the same conversation.

## Where the assignment lives [call]

In EverTower's own database. The agent gets it when it is employed, whenever it changes, and again now and then, together with who it is and who else is there. This way of telling agents something exists already.

- **It is really followed as an instruction from the user, but it isn't a lock.** What an agent *can* do is still decided only by the role's file. The page says so next to the assignment.
- The other way would be an agent file for each person. That is somewhat stronger, but EverTower would have to write into Claude's folders, and there would soon be many similar files. It would also not work for pi and Copilot.

## Rules

- **A candidate can only read [call].** Until employed, they have only those tools of the role that read files in the project: no changes, no commands, no web. A worker as candidate can't change anything either.
- **Only a click by the user employs someone [user].** Nothing a candidate or another agent writes counts as that.
- **No extra rights.** EverTower passes no permission option. What needs an approval shows as "Waiting for you".
- **Only trusted folders [changed].** Claude Code starts nothing in the background in a folder where the user hasn't accepted its trust question. The window then says so, with the command to run once. EverTower never accepts it for the user.
- **Claude Code only,** only projects EverTower knows, and only roles with an existing file that pass the checks of 051 and 053. A worker needs no file.
- **Candidates get only the user's messages.** They aren't in groups, "everyone" doesn't reach them, and other agents aren't told about them.
- **Photos [call]:** a candidate who wasn't employed never was a colleague, so their photo becomes free again. For everyone employed, 056 applies.
- If starting or employing fails, nothing is half done: the page says why, and the text is kept.

## Auditors

Their files are in EverTower's own `.claude/agents`, and `npm run audit` starts them there with access to the other project. The button does the same, and the person belongs to the audited project. An auditor for ever-news is therefore in the ever-news team, although their session runs in EverTower's folder.

## How

- `employ.ts` starts the candidate with `claude --bg --name <name> --agent <role> --tools <reading tools> --strict-mcp-config`, without a shell. The reading tools are Read, Grep and Glob, as far as the role has them.
- **[changed]** Employing stops exactly this session and continues it with `--bg --resume <id> --agent <role> --system-prompt-snapshot off` and a short, neutral text. That makes a copy with a new ID and the full role. Both sessions belong to the same person. The copy repeats the earlier messages, with the same IDs, so EverTower shows them once. From then on, only the copy gets messages and is woken. The old session is never continued.
- EverTower checks in the transcript that the session has the right agent before it shows the role as active.
- New tables: `candidates`, and `assignments` with topic, text and the time of the last change.
- New routes: start a candidate, employ, don't employ, change an assignment. Each start has an ID made by the page, so a repeated click can't start a second agent.

## Tested with real Claude Code (2.1.358, 26 December 2026)

In an empty folder outside all projects, with six sessions that were removed afterwards.

| Assumption | Result |
|---|---|
| EverTower chooses the session's ID | **No.** In the background, Claude Code ignores `--session-id` and chooses the ID itself. |
| `--agent`, `--name` and `--tools` work with `--bg` | Yes. The transcript names the agent. |
| A candidate can't change files or run commands | Yes, also after being woken. A worker needs one lock more: without `--strict-mcp-config`, tools of connected services stay available. |
| Employed with the full role, and still knows the conversation | Yes, but continuing with other tools makes a **copy with a new ID**. The old session keeps its limits. |
| An approval shows as waiting | Yes: `waiting`, "permission prompt" |
| A folder that isn't trusted | Claude Code refuses to start, and says that the user has to run `claude` there once. |
| Waking keeps the role | Yes, with all its tools. |
| Employing really gives the full role | Only with a text at the start: without one, the copy kept the candidate's few tools in 3 of 3 tries, and `--tools default` didn't help in 2 of 3. With the text it worked in 4 of 4, but the agent's own list of tools stayed the old one. With `--system-prompt-snapshot off` too, that list was right as well (2 of 2). The finished code was then run once for a role and once for a worker: neither could write as a candidate, both could once employed, and both remembered the conversation. |
| A candidate can be written to before the first message | Yes. The transcript only begins then, so EverTower keeps the agent of every session it has started. |

## Steps

Each is merged on its own and works by itself:

1. **Done.** Assignments, and several people with the same role in a project. This already helps with agents the user starts in a terminal.
   - While only one person has a role, a new session with its agent still counts as theirs. "This is someone else…" in their profile gives it to someone new. That isn't offered once the user has written to them in that session, because it would part questions from answers, or when they couldn't go on anywhere else.
   - Once two people share an agent, a message sent to the bare name of the agent, which no session has, is shown as sent to that name and to neither of them.
2. **Done.** Candidates: start, talk, employ or not.
   - The text at the start can be read by other programs on this computer, so it says nothing about the assignment. That follows as a normal message.
   - A candidate whose session Claude Code no longer lists isn't woken: the limits would be lost.
   - Before each start, EverTower notes the name and the folder. If the start fails or is interrupted, it ends the session that was left behind, but never one that was there before.
3. **Done.** Auditors, and "Meet a successor".
   - Tested with real Claude Code: a candidate could read a file in the other folder, and could run commands there once employed.
   - Claude Code must trust the audited project too. If it doesn't, EverTower names that folder in the command.
   - Auditors need EverTower's own folder to be one of its projects.
   - Once another project has an auditor, a new session with the same agent in EverTower's folder is nobody's until the user says whose it is: it could be about any project.
   - A continued session can still read the audited project. EverTower doesn't add `--add-dir` when it continues one, because Claude Code would then start a copy with another ID.
   - The successor takes over only when employed. If the old person is back by then, both stay, as colleagues.
   - The profile offers it only for people in Claude Code. In pi, the user starts the session, as before. It isn't offered either when the settings file names another agent for them than their role has, because the limits could differ.
   - The successor keeps the conversation from before, and gets the old person's place in groups. The old one-to-one conversation stays as it is.

## Tests

Three researchers in one project whose messages never mix, also after a restart; an assignment that is changed; a candidate who tries to write; employing twice; a failed start; a changed role file; a candidate who isn't employed; "everyone" without candidates; a successor with the assignment; an auditor in the right team; and one browser test from the first message to the first work.

## Not part of this

Writing agent files on the page, starting pi or Copilot, and choosing a model. Afterwards 058: connect GitHub Copilot.
