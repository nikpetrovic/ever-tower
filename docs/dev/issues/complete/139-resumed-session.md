# 139: A resumed session can write to colleagues

**Status:** complete (EVRTWR-139-FIX, 1 January 2027)

**Problem:** an employed worker tried to write to a colleague and got "only agents who are employed in EverTower can write to others".

**Cause:** Claude Code gives a session another ID when it is resumed. The message tool (`claude/server.mjs`) was started before that and kept the first ID, which belongs to nobody.

**Fix:** the tool also says in which process of Claude Code it runs. `src/server/claudeMail.ts` looks up in `claude agents --json` which session that process is in now, and sends the answer back under the ID the tool knows.

**Limit:** sessions that were opened before this change have the old tool. They need to be closed and continued once.
