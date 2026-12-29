# 067: A summary is marked as a question

**Status:** done (EVRTWR-067-FIX, 29 December 2026), reported by the user

- **Seen:** summaries that ask nothing had the marks "For you" and "Question".
- **Cause:** a request is recognised by its wording. "If it happens again, **tell me which** view you were in" and "Claude Code agents still **need your** approval" contain such words, but nothing waits for the user.
- **Now:** a request that only holds if something goes wrong is no question, and neither is a sentence about how agents work in general. A sentence with a question mark still is, and so is "If this looks good, let me know".
- Wording can still mislead EverTower. When in doubt it marks a message, because a missed question is worse than a needless mark.
