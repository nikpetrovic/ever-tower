# 156: Only new words of the user lift the limit in pi

**Status:** complete (EVRTWR-156-FIX, 2 January 2027)

The order of 155 wasn't enough: when a message failed, or an answer arrived, in the middle of catching up, a later message without the limit could still lift it.

Now `src/server/catchUp.ts` remembers when a session was limited. Whatever the user wrote before that moment is brought with the limit too, also when it is tried again later. If that can't be sent, it waits. Only something the user writes afterwards lifts the limit.

**Limit:** it is remembered until EverTower is restarted.
