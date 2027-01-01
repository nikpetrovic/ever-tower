# 130: Enter sends in task answers too

**Status:** done (EVRTWR-130-ENH, asked for and built on 1 January 2027)

## The problem

In the message box, Enter sends and Shift+Enter starts a new line. In the answer to a task question and in the decision about a result, Enter started a new line. Each text box had its own code.

## What changes

- **One component, `SendBox`,** is used by every text box that sends something: the message box (`TagBox`), the phone, the answer to a worker (`TaskAnswer`) and the decision about a result (`Decision`). A new one should use it too.
- **Enter does the same as the button,** once however long it is held, and never while a character is being composed.
- **Agreeing without a word still takes a click.** With an empty decision the button says "Agree and continue". A stray Enter must not agree to something and start the next task.

## Not included

Text boxes in forms, such as the goal of a task or the instructions of a role, keep Enter for new lines. They are saved with a button, and their texts usually have several lines.
