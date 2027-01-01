# 153: Safer introductions for candidates

**Status:** complete (EVRTWR-153-FIX, 1 January 2027)

The automatic security check of 151 found three weak points. All are fixed, with tests that failed before.

1. **Too much was passed on.** After introducing the work, a colleague went on with their own. Their next reply still counted as part of the conversation with the candidate, and could be passed on, also from another project. Now only the first answer to each message there counts, and only of someone who is still in it.
2. **Too late.** A waiting message was delivered although its sender or receiver had left, or the candidate was already employed. Now it is dropped.
3. **Around the switch and the lock.** What agents said came along with a message of the user, even while messages between agents were paused, and without the limit that pi sets for messages of agents. Now only the user's own words come along in these cases, and the message says that something is left out.
