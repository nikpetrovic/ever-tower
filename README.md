# EverTower

One local page that shows, live, what your AI agents say to each other: every message between repos word for word, the notes and messages inside a repo, and very short updates from the workers. It leaves out task logs and subagents.

It only reads your agents' files, runs only on this computer (`127.0.0.1`) and sends nothing anywhere.

## Start

Needs Node 24 or newer and Claude Code.

```bash
npm install
npm run build
npm start
```

Open <http://localhost:4317>. Stop it with Ctrl+C. Messages sent while it is off appear the next time it starts, as long as Claude Code still has the transcripts.

## What you can do

- **List, Windows, Lanes:** three views of the same messages, switched at the top right.
- **To you:** a panel with everything the agents need from you. The same notes are marked in orange in the list.
- **Show all:** long messages show a short summary first; this opens the exact text.
- **Follow:** the list moves with new messages until you scroll up. The button starts it again.
- **Conversations:** choose two or more people and see only what they say to each other. They are saved.
- **Types:** turn messages between repos, messages within a repo, and updates on or off.
- **People:** click a photo to see current and earlier work, show only that person's messages, or change the name and photo.

Text that looks like a password or key is covered until you click it.

## Add a repo

Edit `ever-tower.config.json` and restart. Add the repo to `repos` (a path relative to this folder, and the name of its liaison agent), and its worker and liaison to `people` (with a photo in `src/web/public/faces/`, then run `npm run build`). Default conversations are created only once, so add new ones on the page.

## Your data

Messages, conversations and uploaded photos are kept in the folder set by `dataDir`, by default `data/`, which git ignores. They stay there even after Claude Code deletes old transcripts. The database is not encrypted, and it holds the full text, including anything the page covers.

To delete everything, stop EverTower and delete that folder. Messages that are still in Claude Code's transcripts come back at the next start.

## More

- Rules for agents working here: [`AGENTS.md`](AGENTS.md)
- Design: [`docs/dev/features/complete/002-agent-message-feed.md`](docs/dev/features/complete/002-agent-message-feed.md)
