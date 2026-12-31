# 105: Start a chat with someone in one click

**Status:** done (EVRTWR-105-FEAT, 31 December 2026)

## Goal

Until now, a chat with one agent took "New conversation", choosing the person and "Create conversation". The user wants to start it from the person.

## How it works

- **In the menu**, each person has a chat button on the right. A click on the person still opens the profile.
- **In the profile**, "Chat with …" is right below the name and role. The profile then closes, to make room.
- Both open the conversation with only this person. When it was closed, it is opened again. When there is none, it is created with the person's name. So there is never a second one.
- The cursor is then in the text box.

## Decisions

- A conversation that Signal is also in isn't used, because everything written there leaves the computer.
- Someone who couldn't come back has no button. Candidates have their own conversation already.
