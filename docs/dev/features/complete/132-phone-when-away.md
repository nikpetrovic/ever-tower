# 132: Messages to the phone only when you are away

**Status:** done (EVRTWR-132-FEAT, approved by the user and built on 1 January 2027). What goes to the phone is extended in 133.

## The problem

Messages of the conversation with Signal always went to the phone, also while the user sat at the computer and read them on the page.

## What changes

- **Automatic** (the new default): messages go to the phone when the page hasn't been used for 10 minutes, and stop with the next use. The time can be 5, 10, 15, 30 or 60 minutes.
- **Always** is how it was before. **Never** sends only after the user writes from the phone.
- **Using the page** means clicking, typing or scrolling. A page that is only open doesn't count, and neither does typing in a terminal.
- **Writing from the phone** always works. It turns the messages on at once, in every setting, until the page is used again.
- **When it turns on,** questions that came since the last use and are still open go to the phone. Everything else from that time stays on the page.
- **When the user is back,** copies that still wait for a connection are left out. "Send again" sends whatever the user asks for.
- The switch is below Signal in the menu, and with the minutes in the settings.

## How it works

- `src/server/signalTiming.ts` decides, and keeps its times with the Signal settings, so a restart changes nothing.
- The page reports a use to `POST /api/signal/used`, at most every 20 seconds, or at once while messages go to the phone. Only the fact is sent, not what was done.
- `PUT /api/signal/timing` sets the choice.
