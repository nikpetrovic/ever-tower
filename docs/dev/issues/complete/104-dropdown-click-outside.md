# 104: Dropdowns stay open after a click outside

**Status:** done (EVRTWR-104-FIX, 31 December 2026)

## Problem

A dropdown closed only when its field lost the focus. Safari doesn't focus a button that is clicked, so there a click outside did nothing. A click beside a window closed the whole window instead, with everything written in it.

## Fix

- Any click outside closes the list, whatever has the focus. A click beside the window closes only the list. The next one closes the window.
- The field takes the focus when it opens, so that the keys also work in Safari.
