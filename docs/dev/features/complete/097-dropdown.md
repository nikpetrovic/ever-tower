# A dropdown that fits the other fields

**Status:** done (EVRTWR-097-FEAT, asked for by the user on 30 December 2026)

`Dropdown.tsx` replaces the browser's own select everywhere: agent details, new candidate, profile, own roles and the choice of a session.

- As high as the text fields around it, with the same border.
- Roles show their icon, people their photo. "Not possible yet" stands beside the name.
- The list opens above everything else, upwards when there is no room below. It uses the browser's popover layer, so that no window cuts it off.
- Keys: arrows, Home, End, Enter, Space, Escape, Tab, and typing the first letters. Escape closes only the list, not the window around it.
