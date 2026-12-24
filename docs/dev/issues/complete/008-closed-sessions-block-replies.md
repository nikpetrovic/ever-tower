# 008: Closed sessions block replies

**Status:** fixed (EVRTWR-008-FIX, 24 December 2026)

**Problem:** an answer to a liaison was refused with "Two sessions of Robin L Admin share the name “ever-admin-liaison”", although only one was running **[user]**.

**Cause:** Claude Code keeps closed sessions in its list with their last state. EverTower took "blocked" for open, even without a running process. The opposite was wrong too: a running session that had finished its task counted as closed.

**Fix:** a session is open exactly while its process is running. Tested with throwaway sessions: a closed one can't be reached and doesn't get in the way of an open one with the same name, and a finished one that still runs gets messages.

If two sessions with the same name really are running, EverTower still refuses, because it can't tell them apart.
