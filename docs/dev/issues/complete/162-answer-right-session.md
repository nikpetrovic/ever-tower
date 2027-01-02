# 162: One-click answers go to the session that asked

**Status:** complete (EVRTWR-162-FIX, 2 January 2027)

When an agent had several sessions open, "Yes" and "No" in the window of a message (160) went to the session chosen for the user's messages, not to the one that asked. So a "Yes" could have been read as the answer to something else.

Now every place finds the session of a message with the same function (`sessionOf` in `src/web/draft.ts`).
