# 074: Say when Signal isn't set up

**Status:** done (EVRTWR-074-FEAT), approved by the user on 30 December 2026

EverTower works without Signal CLI (tried on 29 December 2026 in a separate copy), but says so only after a click on "Connect Signal".

- "Connect Signal" in the menu gets a small grey note: "Not installed" without Signal CLI, "No number yet" without a registered number.
- A click then shows what to do, a link to the installation guide and **Check again**. The code appears only when everything is ready.
- EverTower checks this at the start and when the window opens. It never installs or registers anything, and never waits for it.
