# 127: Show Markdown documents formatted

**Status:** done (EVRTWR-127-ENH, asked for and built on 1 January 2027)

## The problem

Agents often answer with a whole Markdown document, for example a comparison with tables. Bold text, lists and code were formatted, but tables appeared as lines full of `|`, and links, quotes, italic text and dividing lines as plain text. All headings had the same size. Of about 1,250 messages, 73 had a table and 71 a heading.

## What changes

- **Tables** are real tables. Where there is little room, only the table scrolls sideways, never the message or the panel.
- **Headings** have three sizes. Quotes, italic text and dividing lines are shown as what they are.
- **Links** and plain web addresses can be clicked and open in a new tab.
- **A block marked as `markdown`** is shown as a document, with a button to copy it.
- **The short form** of a long message never ends in the middle of a table.

This works everywhere messages, tasks and reports are shown.

## What stays true

- **Word for word:** `parseRichText` still returns every character of the text. A cell that is too much for its row is shown, not dropped.
- **Secrets** stay covered in tables too, and an address with a secret in it is no link.
- **Nothing is loaded from the web.** A picture is shown as a link.
- **No hidden destinations:** where a link leads is shown next to it when its words name another address, when it is no web page, and always where the user approves something (tasks and results). Only `http` and `https` can be clicked.

## Why no library

The existing parser keeps the exact text and the covered secrets together, which a Markdown library wouldn't do without changes. What was missing is small.

## Not included

Ticked lists, crossed-out text, footnotes and HTML are shown as written, except `<br>` in a table. None of the messages so far use them in a way that matters. Messages to the phone stay plain text, because Signal shows no Markdown.

## Follow-up

EVRTWR-128-FIX, the same day: the real address of a link is also shown when its words name another address among other words or in bold or as code, and for links in a document or in steps inside a task.
