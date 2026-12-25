# 043: Clear choice of who is in "Others"

**Status:** complete (EVRTWR-043-FIX, 25 December 2026)

- **Problem:** ticking an agent under "Choose lanes" took them out of "Others". With a lane for everyone, "Others" stayed as an empty lane with nobody in it.
- Each agent has two buttons now: "Own lane" and "Others". Choosing "Others" also shows that lane.
- When "Others" is opened and nobody is in it, the offline agents go there **[user]**. At least one agent keeps a lane.
- Offline agents stay in "Others" **[user]**. Its top names everyone in it, not only those with the most interesting status.
- Its messages may be far up, so "Latest in Others" goes to the newest one **[call]**.
