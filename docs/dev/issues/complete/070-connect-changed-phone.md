# 070: A phone with a new safety number can't connect

**Status:** done (EVRTWR-070-FIX), found in the first test with the real account

Signal CLI remembers whom it wrote with before. When such a phone has a new safety number, for example after a reinstallation, Signal CLI holds its messages back unread. It gives them out only after the new number is accepted and receiving starts again. EverTower ignored this while it showed the code, so the code never arrived.

Now, while a code is shown, EverTower accepts the new number of whoever writes and starts Signal CLI again. That gives nobody access: only the right code connects a phone, with the same ten minutes and five tries. It does this once per sender and for at most five. Once a phone is connected, a new safety number still stops everything (068).
