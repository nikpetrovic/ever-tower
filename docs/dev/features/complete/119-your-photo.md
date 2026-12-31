# 119: Change your own photo

**Status:** done (EVRTWR-119-FEAT, 31 December 2026)

The user wants to edit their own photo. Until now it was a file that had to be put into `data/photos/` by hand.

- **Your photo** under Settings in the menu, or a click on the user's photo next to a message, opens a window.
- There the user chooses a picture, drags it or uses the arrow keys, and zooms. The photo they already have can be placed anew too.
- The browser cuts the picture and makes it small (512 × 512, JPEG). So large pictures from a phone work, and only the result is saved.
- Removing takes effect with Save, like everything else in the window.
- `PUT` and `DELETE /api/you/photo` save it as `you.jpg` (or `.png`, `.webp`) in `data/photos/`, where a file placed by hand still works. There is only ever one: a new photo replaces the old file.

## Known limits

- The browser must be able to open the picture. HEIC pictures from an iPhone don't open in Chrome.
- Other open pages show the new photo after their next change or a reload.
