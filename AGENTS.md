# AGENTS.md — ever-tower

Read this first. It is the refresher for any agent working in this repo.

## What this project is

A local, read-only (for now) live dashboard of AI agent sessions and the messages between them. See `README.md` and the kickoff doc `docs/dev/architecture/plan/001-ever-tower-kickoff.md`.

## Rules

- **Plan first.** Every feature or decision gets a numbered doc under `docs/dev/{features,enhancements,architecture,issues}/plan/NNN-slug.md`, moved to `complete/` when done. Numbers are shared across the folders.
- **Branches and PRs:** work on `feature/NNN-slug` (or `fix/…`, `chore/…`) off `develop`; never commit to `develop` or `main` directly. Commit, push and merge only with the user's go-ahead.
- **Privacy and secrets:** agent transcripts contain code, file contents, tokens and personal data. ever-tower runs on this machine only, binds to `127.0.0.1`, never sends transcript content to any outside service, and redacts obvious secrets in the view. Never commit sample transcripts without scrubbing them.
- **Read-only towards agents:** never write into another tool's data folders (`~/.claude`, `~/.pi`, sockets) unless a spec says so and the user approved it.
- **Tests first** (TDD), 80%+ coverage for the event parsing and merging code.

## Related projects

- `../ever-admin` (ever-admin-services, ever-news-services, admin UI) and `../ever-news` (mobile app). Their agents communicate per `../ever-admin/docs/guides/ever-news-contract.md` ("How the agents communicate").
