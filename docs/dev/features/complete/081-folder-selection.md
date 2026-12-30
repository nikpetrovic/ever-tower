# 081: Choose a folder by clicking

**Status:** done (EVRTWR-081-FEAT), asked for by the user on 30 December 2026

- "Change folder" opens a list of folders to click through, with the path above it, where every part can be clicked. It works the same on every operating system: a browser never tells a page the real path of a folder chosen in its own window.
- Folders that belong to the tool come first and are marked, also hidden ones such as `~/.pi`. Other hidden folders come last.
- "Use this folder" can only be clicked where the folder can be used; otherwise the reason is shown. The rules of 079 and EVRTWR-080 stay.
- Only names of folders are listed, never files or their contents. The personal folders that macOS protects are listed but not looked into, so that macOS doesn't ask for permission.

One folder per tool is enough for all projects: Claude Code, pi and Copilot each keep the sessions of every project in their own folder. Open sessions in pi and Copilot are found through the add-on, wherever they run.
