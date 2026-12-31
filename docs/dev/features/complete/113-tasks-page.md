# 113: Tasks as a page, with a lane for each project

**Status:** done (EVRTWR-113-FEAT, 31 December 2026)

## What the user wants

- Tasks is a page of its own, not a window over the page.
- A lane for each project. A click opens it with all details, tasks and participants.
- Signs that show who waits for whom: a message sent to an agent outside, waiting for an answer from one, or waiting for the user.

## The page

"Tasks" in the menu opens it in the main area, where conversations are. The menu stays, and the address of the page changes, so that Back and reload work.

    Tasks                                   [All] [Requests]        [New task]
    Needs you: 1   In progress: 2   In the queue: 3

    ever-admin   Alex            #########----  60%   asked Sam, 5 min   > 
      [Read the API] [Write the contract] [Tests]
    -----------------------------------------------------------------------
    ever-news    Sam             NEEDS YOU: which provider?               >
      waits for "Contract" in ever-admin
    -----------------------------------------------------------------------
    eversoft     Max             free, nothing in the queue               >

- **Lanes run from left to right**, one below the other, in the user's order. Those that need the user come with a colour and a count, but don't jump around.
- **A closed lane** shows who works there, the task in progress with its bar and steps, what is next, and one line about who is waited for.
- **An open lane** shows all of that project in place: the tasks in columns (drafts, queue, in progress, done), the participants with their state (worker, helpers of the workflow, others employed for the project, the coordinator), and the messages with agents outside since the task began. All buttons of today's window are here, including "New task".
- **Requests across projects** show their tasks in the lanes of their projects, connected in their order. Choosing a request highlights its tasks and fades the others. Its "Start all" and the user's decision stay.

## Signs

| Sign | When | Text |
|---|---|---|
| For the user | the task needs the user, or a result needs a decision | "Needs you", with the question and a field for the answer |
| Out | someone in the project wrote to an agent outside, and that one hasn't written back since | "Asked Sam (ever-news), 5 min ago" |
| In | an agent outside wrote, and nobody has written back since | "Sam (ever-news) wrote, no answer yet" |
| After | the next task waits for one in another project | "Waits for “Contract” in ever-admin" |

EverTower sees that a message has no answer yet, but not whether one is expected. So the text says what happened, never "blocked". A click opens the message. Agents in pi and Copilot send no messages, so their lanes have no "Out" sign.

## Steps

1. The page with lanes, the open lane and everything today's window can do. The window goes.
2. The signs, with their rules in `src/shared/` and tests for each.
3. Requests across the lanes, narrow screens and keyboard.

Not included: dragging tasks between lanes, and starting anything without the user's click.

## Built differently

- One lane is open at a time. A task chosen on its board appears below with everything about it.
- The tasks of a chosen request are connected in their order at the top of the page. In the lanes they have their number, not a line from lane to lane.
- The "Out" and "In" signs count from the start of the task in progress, or for the last two hours when there is none.
