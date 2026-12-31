# 112: The Tasks window can hide a part of what a worker gets

**Status:** done (EVRTWR-112-FIX, 31 December 2026)

## The problem

Since 109, the text of a task is styled like a message. Agents write that text, and the user approves it. A block of code in it could become a card or a list that leaves out lines it doesn't know, and the first line of a block (behind the three signs) was never shown. The worker still got all of it. An automated security review found this.

## The fix

- In the Tasks window, goals, limits and results are shown exactly: no cards, and with the first line of each block. Only formatting signs such as ** are hidden.
- In conversations, a card or a list is used only when it shows every word of the block. Otherwise the block stays as it was written.
- The first line of any block of code is shown when it is more than the name of a language.
