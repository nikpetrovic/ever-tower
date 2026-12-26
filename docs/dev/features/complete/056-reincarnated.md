# 056 — Reincarnated: a new person when the old one can't come back

**Status:** done, approved by the user on 2026-12-26 (issue #112)

The user reuses people. When someone's old session can't be continued any more, the user wants to see that whoever does the job now is **not** the old person. **[user]** marks what they asked for, **[call]** what I decided.

## What the user sees

1. Marina's last session can't be continued, because its history is gone. Her profile says so: "Marina can't come back: the history of her last session is gone." It gives the command for a new session with her role.
2. The user starts it and opens the new agent. "Who is it?" offers **Successor of Marina R News**.
3. EverTower suggests a photo nobody has ever had, of the same gender, and a name that fits it **[user]**.
4. The new person has the same role and project, and the label **Reincarnated** in the menu and the profile, with "Took over from Marina R News on 26 December 2026" **[user]**.
5. Marina is a former person: out of the menu, and nobody can write to her. Her messages keep her name and photo.

## Rules

- **When someone counts as lost [call]:** the transcript of their last session no longer exists, in Claude Code or pi. A closed session, a failed wake-up for another reason, a missing folder or a changed role don't count; those keep their own steps.
- **Moving between Claude Code and pi (054) isn't a reincarnation [call]:** the old session still exists and can be opened again.
- **Nothing happens silently.** Today, a new Claude session with Marina's agent is automatically hers. Once she is lost, it is nobody's until the user says who it is.
- **Photos are never used twice [user]:** the photo of someone who was removed or replaced is never offered again. The server refuses it too. Only the same person can come back with it.
- **Same gender [user]:** known for the photos that come with EverTower. For an uploaded photo the page asks once. Existing rules stay: men in technical roles, women as liaisons.
- **When no fitting photo is left [call]:** the page says so and asks for a new one. It never falls back to a used photo, as it does today. Now free: 5 men and 8 women, less any that a removed person had.
- **What the successor gets [call]:** role, project, character, and a place in Marina's conversations from now on. Earlier messages stay Marina's. The successor hasn't read them, and the page says so.

## How

- New tables: `lost` (whose history is gone), `successions` (who took over from whom, and when), `genders`, and `used_photos`, which is filled once from everyone in the database, also removed people, and the settings file.
- `history.ts` looks whether a session's transcript exists, also in other folders. When something can't be read, the answer is "yes", because a wrong "no" would cut someone off.
- The collector looks with every status round, and at the start before anything new is read. Whoever is lost keeps all sessions until now, but gets no new ones by agent or folder. When the history comes back, so do they.
- Names used by several people one after another, such as `ever-news-liaison`, and notes in the inbox belong to whoever did the work at that time.
- People from the settings file can be replaced too. The file isn't changed; the database remembers it.
- Someone who was removed comes back only in their own session or with their own photo. With another photo it is someone new, who doesn't get the old messages.

## Limits

- Claude Code deletes transcripts after 30 days by default (`cleanupPeriodDays`), when it starts. If Marina's is deleted by the very start of a new session of hers, EverTower may see the new session's first message before the loss, and count it as hers.
- When EverTower was off, it can't see what came first: the loss or a new session. A new session that began within 30 days of the last one counts as the same person's, a later one is nobody's. In pi, which deletes nothing by itself, the loss always comes first.
- A question the old person had asked counts as done, because nobody can take the answer. A note stays open: it is in the project.

## Tests

Lost in each tool, not lost for every other reason, a new session after a loss, same gender, used and removed photos refused by the server, no photo left, a chain of successors, messages before and after, a database from before 056, and one browser test.

## Decided by the user

The successor gets a new name that fits the photo.
