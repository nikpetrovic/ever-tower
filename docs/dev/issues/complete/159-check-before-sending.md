# 159: Check again right before sending

**Status:** complete (EVRTWR-159-FIX, 2 January 2027)

Since 158 a message can wait for another one to the same session. It was checked before it waited, so it was still sent when the user removed it, closed the conversation or paused messages between agents in the meantime.

Now everything is checked when it is its turn, right before it is sent: whether it still waits, whether the conversation is still open with this person in it, whether messages are paused, and whether the receiver can get it. The same before the second attempt with only the user's own words.
