# 160: Answer a message wherever it is shown

**Status:** complete (EVRTWR-160-FEAT, 2 January 2027). The window was replaced by the "To you" panel in 173.

**Asked for:** "Show the message" on the Tasks page jumped to the list, where nothing could be answered. Messages should be answerable wherever they are, also those that are only information.

**How it works**

- One window (`src/web/MessageDialog.tsx`) shows a message with a text box. The Tasks page opens it instead of jumping to the list. "Show in list" still goes there.
- In the list, the lanes and the windows every message of an agent has **Answer** (`src/web/useMessageActions.tsx`). It says **How to answer** when only the console counts, and the window then tells how to get there.
- Only the author of the message gets the answer, with the beginning of the message as a quote. Tags don't add anyone.
- What was answered before is shown, and can be edited or taken back. The text box stays for more.
- What was typed stays when the window is closed. A password is warned about, as in "To you".
