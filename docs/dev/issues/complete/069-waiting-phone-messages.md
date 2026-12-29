# 069: Phone messages that wait are passed on after disconnecting

**Status:** done (EVRTWR-069-FIX), found by the automatic security review of 068

Messages from the phone to the same agent go one after the other. One that was still waiting was passed on even when the user had disconnected Signal in the meantime, connected a phone again, or when the safety number had changed.

Now each connection has its own number in memory. A message is passed on only while the connection it came through still holds. Otherwise the page shows it as not passed on. A short interruption of Signal CLI doesn't end a connection.
