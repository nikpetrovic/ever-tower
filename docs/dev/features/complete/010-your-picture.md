# 010: Your own picture in conversations

**Status:** complete (EVRTWR-010-FEAT, 24 December 2026)

The user's messages show their own picture instead of the letter "Y" **[user]**.

- EverTower looks for `you.png`, `you.jpg` or `you.webp` in the `photos` folder of its data folder. Without a file, the letter stays.
- The picture is personal, so it is never part of the repo. Git ignores the data folder.
- The page loads nothing from outside. The user's GitHub picture was downloaded once, at their request, and saved there **[call]**. A new picture on GitHub isn't picked up by itself.
