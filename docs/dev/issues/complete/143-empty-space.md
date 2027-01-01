# 143: Empty space below messages

**Status:** complete (EVRTWR-143-FIX, 1 January 2027)

**Problem:** there was a lot of empty space below the messages when the user opened a task and answered there.

**Cause**

- Every conversation kept 46 pixels below its last message for the "is working" label, also when nobody was working.
- The column with the participants and the messages from outside ends long before a long task does. Next to the text box there was nothing.

**Fix** (`src/web/styles.css`)

- The room for the label is there only as long as the label is. A list that is at its end scrolls along, so the last message stays in view and is never covered.
- The column stays beside the task while the user scrolls. When it is higher than the window, it scrolls by itself. In a narrow window it is below the task, as before.

This changes the earlier decision that nothing moves when the label comes and goes: the last messages now move up by 46 pixels.
