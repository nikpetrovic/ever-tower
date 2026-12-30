# 089: New photos with a button

> **Taken out for now (EVRTWR-096-CHORE, 30 December 2026).** The user's Copilot plan can't create images, so the button only led to an error. To bring it back, revert the pull request of 096. People keep photos that were created here.

**Status:** done (EVRTWR-089-FEAT), asked for by the user on 30 December 2026. Not tried with a real picture yet: the Copilot account on the user's computer is on the Free plan, which can't create images.

- **Create new photos**, wherever a photo is chosen, has GitHub Copilot create three men and three women, all invented. New ones come first, the included ones last. Names are suggested as for the others.
- Only a click starts it, since it uses the user's AI credits. The first picture is made alone, so that an attempt that can't work costs one request.
- Copilot runs in an empty temporary folder with its own `COPILOT_HOME`, without a terminal and web addresses. It sees nothing of the projects, loads no add-on and leaves no session in `~/.copilot`. The sign-in comes from the keychain.
- EverTower takes the picture from that folder, where GitHub says it is saved, and keeps it unchanged, with its mark that an AI made it.
- If it fails, a quiet note says why, in Copilot's words if there are any. The included photos and own uploads go on as before.
- Photos in use, once used, or brought by the user are never touched. Of the unused ones created here, the newest 24 stay.
- pi could do the same through OpenRouter. It isn't built, because the user's company probably blocks it.
