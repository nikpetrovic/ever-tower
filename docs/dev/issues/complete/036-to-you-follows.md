# 036: "To you" follows new messages again

**Status:** complete (EVRTWR-036-FIX, 25 December 2026)

**Problem:** any open question, even an old one far above, stopped the panel from going to new messages.

**Rule [user]:** every new message scrolls the panel to the end. It stops only at a message the user has to answer. After an answer it goes to the next one below, or to the end.

- It stays while an open question is mostly in sight, or while the user is writing an answer. An open question that is out of sight no longer holds it.
- A new question is stopped at even when it came while another one was held, until the user has seen it.
- Scrolling up doesn't stop the panel from going to the next new message **[call]**: the user named questions as the only exception. The list in the main window still stops following when scrolled up.
- After a refresh at the end, it opens at the end or at a question that came since, not at an old one.
