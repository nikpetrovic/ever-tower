# A roomier window for agent details

**Status:** done (EVRTWR-095-FEAT, 30 December 2026)

The window for adding an agent was 480 pixels wide, with everything in one long column.

- **Left:** who it is, the role with its icon, the instructions, and the assignment.
- **Right:** a card in the colour of the role, with the chosen photo in large, the name, and the photos to choose from.
- **Top:** the session, its status, tool and folder.
- **Bottom:** the buttons, always in view.
- When something is in the way, the steps get the whole width.
- "New candidate" is built from the same parts (`PersonWindow.tsx`).

## Photos that can't be created

GitHub offers images only with paid Copilot plans: "Image generation is not available with Copilot Free or Copilot Student." A company can also switch them off. The page now says this before and after trying.
