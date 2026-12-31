# 110: An answer to another agent looks like a message to the user

**Status:** done (EVRTWR-110-FIX, 31 December 2026)

## The problem

Hugo asked Henry, the coordinator, a question. A coordinator can't send messages, so Henry answered in his own session. EverTower takes every last answer of an agent, except a liaison's, as one to the user. So the user got a message that began with "Hi Hugo!", also on the phone.

## The fix

When only another agent has written to a coordinator or shared liaison since their last answer, their next answer isn't a message to the user. It stays visible in "Everything". As soon as the user has written too, the answer is for the user.

Workers stay as they are: they can send messages, and they bring the user questions that came up through others.

## Not part of it

The answer isn't delivered to the other agent. That one has to look it up. Letting a coordinator write to agents needs a plan of its own.
