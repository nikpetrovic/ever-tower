# 018: Closing replies in "To you", and where to answer

**Status:** complete (EVRTWR-018-FEAT, 25 December 2026)

## Why

Agents ask the user things at the end of their turn, in their own console. EverTower showed only inbox notes and direct answers, so these questions were missing. The user wants every closing reply in "To you", and to know for each question whether an answer from EverTower is enough or the console is needed **[user]**.

## Closing replies

- The last text of every turn, word for word. Work in progress, subagents and error messages stay out.
- The short form is the first sentence and up to three questions, with "Show all" for the rest **[call]**.
- The main window doesn't show them at first, because it is for messages between agents. "Show in list" on a closing reply adds them, and the "Closing replies" button that then appears removes them **[call]**.
- They don't count as an agent's work in its profile **[call]**.

## Questions

- Recognised by the wording in the last three paragraphs: a question mark, or words such as "please confirm" and "waiting for your…". This can be wrong in both directions.
- **For you, Question:** open, and counted in "To you (n)".
- **Answered:** the user has typed in that console, or written to that session from EverTower, since. A question that needs an approval stays open after an answer from EverTower, until the user types in the console or the agent replies again **[call]**.
- **Replaced:** the same session has asked again. Agents repeat what is still open, so only the newest question counts **[call]**.
- **Info:** asks nothing.

## Where to answer

Shown on every open message, and again above the text box while the user answers it:

| | When |
|---|---|
| **You can answer here** | decisions and direction |
| **Answer in the console** | an approval (commit, push, merge, delete, deploy, publish, install); the agent asks for an answer in a session; a question is open on its screen; its session is closed |
| **Here, and in the console** | several questions, and only some need an approval |

Approvals need the console because Claude Code doesn't count a message from another session as the user's approval, and the rule in the agents' `AGENTS.md` says the same (see [003](003-replies-and-urgent-messages.md)).

- With the console comes the way to it: `claude attach …` for background sessions, the name of the terminal window for others, and `claude --resume …` for closed ones.
- "Answer" chooses the session that asked, and quotes its last question.

## After the update

EverTower reads all transcripts once more to find earlier closing replies. Facts that are already saved don't change. It uses no tokens.
