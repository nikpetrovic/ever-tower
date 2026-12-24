# 001 — ever-tower kickoff

Status: **open for discussion**. Agree on scope, technology and the first milestone here before any code.

## The goal in one sentence

One local web page that shows, live, every AI agent session on this machine (and in the cloud), how they relate (parent → subagent, liaison ↔ liaison), and the messages they exchange.

## What it must show

1. **Sessions:** name, tool (Claude Code / pi / …), project and branch or worktree, status (working, idle, waiting for the user, finished), started, last activity.
2. **Relations:** subagents under their parent session; background sessions; worktree agents.
3. **Communication timeline:** messages between sessions (SendMessage / cross-session), subagent task + final report, and optionally user ↔ agent turns, each with time, from, to and a short preview, expandable to the full text.
4. **Live:** new events appear within a second or two, without reloading.

## Where the data can come from (to verify — first research task)

| Source | What it likely gives | Notes |
|---|---|---|
| Claude Code transcripts `~/.claude/projects/<project-slug>/<session-id>.jsonl` | Every turn, tool call and tool result of a local session, including SendMessage calls and incoming cross-session messages | Append-only JSONL, so it can be tailed. Present on this machine. |
| `~/.claude/projects/<slug>/<session-id>/subagents/` | Subagent transcripts of that session | Folder exists on this machine; format to check. |
| `claude agents` | Running background sessions (name, id) | CLI listing; may have a JSON output — check. |
| Cross-session sockets `/tmp/cc-socks/*.sock` | Live message delivery between local sessions | Internal; probably better observed via transcripts than tapped. |
| Claude Code hooks (`SessionStart`, `PreToolUse`/`PostToolUse`, `SubagentStop`, `Stop`, `Notification`, …) | Push events to ever-tower as they happen | Most "live" option; needs a hook config per project or user. A change to the user's Claude settings → needs the user's approval. |
| Claude Code cloud sessions | Session list and events | Needs a supported API (e.g. Remote Control / session events); check what is officially available. |
| pi (`~/.pi`) | pi agent sessions | `~/.pi` exists here; check where pi stores sessions (likely JSONL) and whether it has hooks/extensions. |
| Other agents later | — | Plug-in "source adapters" so a new tool is one adapter. |

## Proposed shape (to discuss)

- **Collector** (local process): source adapters read/tail the sources above and turn them into one common event format (`session_started`, `message_sent`, `subagent_started`, `subagent_reported`, `status_changed`, …), deduplicated (the same message appears in the sender's and the receiver's transcript).
- **Store:** small local store (e.g. SQLite) so history survives restarts and can be searched.
- **Live view:** web UI on `127.0.0.1` with a session tree, a timeline, and a "conversation" view between two chosen sessions. Updates via WebSocket or Server-Sent Events.

## Decisions to make here

1. **Technology:** e.g. TypeScript + Node for the collector (matches the other projects) and a small web UI (Next.js like ever-admin, or Vite + React for something lighter); or a native/terminal UI. Recommendation to be made after the research task.
2. **First milestone:** suggestion — local Claude Code only: sessions, subagents and cross-session messages for ever-admin and ever-news, live, read-only.
3. **Hooks or tailing first:** tailing needs no config change; hooks are more live and precise but change Claude settings.
4. **Which agents count:** all Claude Code projects on the machine, or only chosen projects?
5. **What to show of the content:** previews only by default, full text on click; secret redaction rules.
6. **Cloud and pi:** milestone 2 or 3, after confirming the available APIs.
7. **Repo:** local git only for now, or a GitHub repo (private) with issues and PRs like the other projects; issue key, e.g. `EVRTWR-NNN`.

## Privacy

Transcripts hold source code, file contents, tokens and personal data. ever-tower stays on this machine, listens only on localhost, never forwards content, and redacts likely secrets (keys, tokens, `.env` lines) in the UI.
