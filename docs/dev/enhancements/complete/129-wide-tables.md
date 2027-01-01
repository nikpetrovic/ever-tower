# 129: Tables use the whole width

**Status:** done (EVRTWR-129-ENH, asked for and built on 1 January 2027)

## The problem

The report of a task was never wider than about 680 pixels, even on a wide screen. Its tables had to be scrolled sideways next to a lot of empty space.

## What changes

- **Tables, documents and code** use the whole width of the task or message they are in. On a screen 1500 pixels wide, a table in a task gets 1046 pixels instead of 683.
- **Text** in tasks may be 96 characters wide instead of 76. It doesn't use the whole width, because very long lines are hard to read.
- Messages in the main section follow the same rule, with text up to 88 characters as before.

Where there is less room, such as in the "To you" panel, a wide table still scrolls by itself.
