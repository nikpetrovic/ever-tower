# 155: The limit in pi stays while catching up

**Status:** complete (EVRTWR-155-FIX, 2 January 2027)

The security check of 154 found two ways around the limit that lets an agent in pi only read and answer after it got words of other agents.

1. Someone who missed several conversations gets one message for each. One with only the user's words lifted the limit that an earlier one had set, although the user had written nothing new. Now those with words of other agents come last.
2. The add-on recognised such a message only by its exact text. Now it also looks for the sentence about the limit, wherever it stands. An open session has this after `/reload`; until then the exact text still counts.

Not changed: what the user wrote to someone who was away counts as their message once it arrives, so it lifts a limit set before, like any message of the user.

Follow-up: [156](156-only-new-words-lift.md).
