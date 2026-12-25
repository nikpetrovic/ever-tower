# 045: Nobody disappears in the lanes

**Status:** complete (EVRTWR-045-FIX, 25 December 2026)

043 moved offline agents into an empty "Others", which didn't help while everyone was online. Three causes, all found on the real page:

- **"Others (0)":** when nobody is offline, the agent who has been silent for the longest time goes there. An empty lane the browser remembers is repaired when the page opens.
- **Messages out of sight:** the lane had hundreds of messages, but none on the screen. While that is so, its top shows the latest one; a click goes there.
- **Closed "Others":** everyone in it vanished without a name. The bar now says who isn't shown, and "Give everyone a lane" brings all of them back.
