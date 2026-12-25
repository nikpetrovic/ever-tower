# 019: Hidden passwords could show in questions

**Status:** complete (EVRTWR-019-FIX, 25 December 2026)

**Problem:** since [018](../../features/complete/018-closing-replies.md), questions are taken out of closing replies. EverTower recognises a password by the text around it, such as `password=`. A question that starts or ends inside a password, or has its name on the line before, could show a part of it: in the short form, and in the quote that "Answer" puts into the text box. Found by an automated security review, not in a real message.

**Fix:** a question is used only when every password in it is still recognised without the text around it. Otherwise it is left out of the short form and the quote. The full text under "Show all" was never affected.
