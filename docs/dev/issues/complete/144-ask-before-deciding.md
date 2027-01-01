# 144: Ask about a result before deciding

**Status:** complete (EVRTWR-144-FIX, 1 January 2027)

**Problem:** a task showed its result and offered only "Agree and continue". The user had questions, didn't agree, and couldn't tell what would happen with their text.

**Cause**

- With text, the button became "Send and continue". The text went to the next task as the decision, and that task started. The worker who wrote the result never got it.
- There was no way to ask that worker from there.

**Fix**

- **"Ask Alex W Admin"** sends the text only to that worker. Nothing starts, and the questions and answers are listed there. Enter does the same.
- **"Start the next task"** is the only way to go on, and always takes a click. With text, it says "with this decision". A line below names the task that starts.
- The next worker also gets the questions and the answers, because an answer may correct the result.

**How**

- `src/shared/talk.ts` finds the talk about a result. It begins with the first message linked to that result, and ends with the decision (`decidedAt`) or with the worker's next task.
- `src/web/Decision.tsx` has the box. It shares `useWriteTo.ts` with the answers to a worker (`TaskAnswer.tsx`).

**Limits**

- A question written in the worker's conversation instead isn't listed here until one was asked here.
- A worker who isn't running can't be asked. The page says so, and the user can still decide.
