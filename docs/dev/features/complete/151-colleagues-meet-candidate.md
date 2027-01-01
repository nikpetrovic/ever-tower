# 151: Colleagues introduce the work to a candidate

**Status:** complete (EVRTWR-151-FEAT, 1 January 2027)

The user wants agents they have already discussed something with to take part in the first conversation with a candidate, and to introduce the work **[user]**. They approved this way.

- The user chooses colleagues when they start the conversation, or later. They become members of the candidate's conversation.
- EverTower asks each one, in the user's name, for an introduction. That question is visible in the conversation.
- When everyone who can be reached has answered, or after 15 minutes, the candidate gets all introductions in one message. Whoever comes later is asked when they are back.
- The candidate asks a colleague with @ and the name. EverTower brings the question and then the answer.
- A message of the user to someone there also carries what they haven't seen yet of the conversation.
- When the candidate is employed, the colleagues leave and the conversation stays. When not, it disappears. What colleagues said also stays in Home, as in every conversation.

## Safe and not too expensive

- Everything that is passed on is quoted, names its author and says that it isn't the user's. It uses the way of messages between agents (`src/server/post.ts`), so the switch that pauses those counts here too.
- Likely keys are covered.
- Only the first answer of a colleague to each message in this conversation belongs to it. What they say later is about their own work, and is neither shown there nor passed on (153).
- A waiting message is dropped when one of the two has left the conversation, or the candidate is employed (153).
- While messages between agents are paused, and for colleagues in pi, only the user's own words come along with a message of the user. pi asks nobody before it acts, and limits only what comes from agents by itself (153).
- The candidate still only reads. Colleagues are told not to start or change work.
- At most 6 questions of the candidate go to colleagues before the user writes again. What colleagues answer to the user isn't passed on by itself, only with the next message.
- EverTower's own question doesn't count as an answer to something the colleague has asked the user.

The rules are in `src/server/meeting.ts`, the words in `src/shared/meeting.ts`.

**Limit:** an introduction is only as good as what the colleague still remembers or can look up.
