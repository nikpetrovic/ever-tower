# 030: Instructions for the auditors

**Status:** complete (EVRTWR-030-FEAT, 25 December 2026)

- Instructions for all five auditors of 029 are kept in ever-tower, not in each project **[user]**. The user names the project when starting one **[user]**: `npm run audit <type> <project>`.
- `.claude/agents/<type>-auditor.md` says what to look for. `docs/guides/auditing.md` has the rules they share.
- The session runs in ever-tower and gets access to the named project only **[call]**. It has no tools for editing files. Bash could still change something, so the rules forbid it, and Claude Code's permission questions still apply.
- The full report goes to `data/audits/`, which is private and not in git. The next audit of the same type compares with it **[call]**. The user gets a short summary and decides what is fixed, and by whom.
- The user starts every audit. A reminder when one is due is not part of this.
