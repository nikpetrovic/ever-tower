# 009: Who is working, and in which console

**Status:** complete (EVRTWR-009-FEAT, 24 December 2026)

The user wants to see which agent has work in progress, to know which console to switch to **[user]**.

- The people list shows a green "Working" label and the name of the busy session. If one person has several sessions, only the busy ones are named.
- The green dot on every photo pulses while that person works, in all views. It stays still when the system asks for reduced motion.
- The profile lists every open session with its status. For a background session, such as a liaison, it shows `claude attach <id>` with a "Copy" button **[call]**.
- The status is checked every 2 seconds instead of 5. One check takes about 0.06 seconds and no tokens.
- Only "Working" gets a label **[call]**: a liaison that waits for messages is reported as waiting nearly all the time.
