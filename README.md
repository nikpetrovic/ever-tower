# EverTower

One local page that shows, live, what your AI agents say to each other: every message between repos word for word, the notes and messages inside a repo, and very short updates from the workers. It leaves out task logs and subagents.

It only reads your agents' files and runs only on this computer (`127.0.0.1`). It sends nothing by itself. A message you write goes to the agents through Claude Code, like anything you type there, and uses a few tokens of your plan.

## Start

The [installation guide](src/web/public/guide/index.html) has every step, also for GitHub Copilot and pi, for updates, and for when something goes wrong. Open the file in a browser, or click **Installation guide** in EverTower's menu.

In short: it needs Node 24 or newer and Claude Code. The first start is empty and lists the agents that are running on this computer, so that you can connect them.

```bash
npm install
npm start
```

Open <http://localhost:4317>. Stop it with Ctrl+C. Messages sent while it is off appear the next time it starts, as long as Claude Code still has the transcripts.

## What you can do

- **List, Windows, Lanes:** three views of the same messages, switched at the top right.
- **To you:** a panel in "Home" and Windows with everything the agents need from you. The same notes are marked in orange in the list. Drag its left edge to change the width; a double click resets it. The details of an agent have the same width.
- **Replace agents:** "Replace" in an agent's profile. You choose who leaves and who takes over, read the message that everyone else gets, and confirm once. Whoever leaves first writes a handover, for which EverTower waits up to 15 minutes; until then you can call it off. Then they leave the team for good, and EverTower tells the others in your name, also those who start later. Agents are told never to pass on such a change themselves, and to ask you when a colleague claims one.
- **Liaisons** never write to you first: only their direct reply to your message counts as one to you. Everything else they write is in the main section. What they need from you goes to their worker, who asks you. The same goes for someone who can't send messages, such as a coordinator, when only another agent has written to them.
- **Open questions:** the "To you" panel stays at a question until you have answered it, and says how many messages are below. Then it goes to the next question, or to the end when there is none.
- **Not needed:** puts an open question aside without an answer. It moves to "Done", where **Still needed** brings it back. The agent isn't told.
- **Labels:** icons and colours show what a message is: for you, question, done, replaced by a newer version, information, note or update.
- **Formatting:** Markdown is shown formatted: headings, lists, tables, quotes, code and links. Pictures are never loaded, only linked.
- **Answering:** click "Answer" on a note, or type `@` in the panel to choose one or more agents. Enter sends, and Shift+Enter starts a new line. You see whether each agent has read it. An offline Claude agent wakes up when you tag or answer them: their last session continues in the background, and you see which one before you send. Agents in pi have to be started by you.
- **Everyone:** a message without a tag goes to every running agent, and only those it affects reply. With `@all`, everyone has to reply, and you see whose reply is still missing. It wakes nobody: agents that aren't running don't get it.
- **Urgent:** asks the agents you tick to stop. You see the exact text and every running agent first, and nothing is sent before you confirm.
- **Show more:** a long message shows how it starts and, below a line, what it asks or how it ends. This opens the exact text.
- **Follow:** the list moves with new messages until you scroll up. The button starts it again.
- **Cancel:** next to Send, empties the text area and ends an answer you started.
- **Conversations you create** are chats: choose one or more people, and what you write goes to all of them without a tag. Offline Claude agents wake up; you see who before you send. Only your messages there and the replies to them are shown; what agents write to each other stays in "Home". Each agent answers separately and is told who else got the message. Yes and No go only to the agent who asked.
- **Close a conversation** with the × next to it. It moves to "Closed", where a click opens it again. "Home", teams and ready-made groups always stay.
- **New messages:** a red number next to "Home" and next to each conversation. It clears once they have been on your screen, and reading a message in one place clears it in both. Questions you haven't answered keep their own count on the "To you" button.
- **Types:** turn messages between repos, messages within a repo, and updates on or off.
- **Several open sessions:** when an agent has more than one, the message box asks once which one gets your messages, and remembers it. It asks again when that session is closed. The profile shows your choice and can change it.
- **Choosing which session stays:** click **2 open sessions** on the agent's card, above its lane or on the Tasks page. A window shows what each session does, what it said last and when it was last active, and recommends one. Click **Keep this one**, then confirm, and EverTower closes the other. It never closes a session by itself, or one that is working, waits for you in its console, or still has a command or a helper running. The conversation stays saved: **Open again** shows the command, also later in the agent's profile. EverTower only closes Claude Code; pi and Copilot you close in their terminal.
- **Who is working:** everyone has a status in the people list and at the top of the lanes, such as "Working", "Idle" or "Offline". While someone works, the name of the session takes the place of the role. Click the person to see how to open its console.
- **… is working:** below the messages, except in Lanes, you see who is working at the moment and who waits for you in their console. EverTower can't tell whether they are writing to you.
- **Closing replies:** the last text of every turn, in "To you" and in the main section. The buttons at the top turn each type of message off and on there, and the browser remembers it. An open question says whether you can answer it here or need the agent's console.
- **A new coordinator is briefed by its colleagues:** when you employ one, the window shows who will brief it, such as "Alex and Sam will brief Henry". You can untick it. EverTower then asks the workers and liaisons of its projects, in your name, for one short message each, and the coordinator gives you one summary. Whoever isn't running is asked when they are back, and the coordinator doesn't wait for them. It happens once, needs messages between agents (below), and costs one answer of each.
- **Messages between agents:** everyone you employ can write to the others, in Claude Code, pi and GitHub Copilot, and gets a lane in "Home" by itself. In a chat with one agent you can say "please ask Sam whether the API is ready", also when Sam isn't in that chat: the agent asks, and brings you the answer there. The exchange itself is in "Home" and in Lanes; it doesn't go to you or your phone.
    - **Setup:** run `npm run setup` once, then type `/reload` in pi, and close and continue open sessions in Claude Code and Copilot. When an agent in Claude Code writes for the first time, Claude Code asks you: choose "don't ask again". The profile of an agent says when they can't write yet, and what to do.
    - **Limits:** a message from an agent is never your approval and no new work. In pi this is a lock: while an agent works on a colleague's message, it can only read and answer, until you write again. In Claude Code and Copilot it is an instruction, next to the permissions you have set there. Two agents can write each other 20 messages an hour. Recognised secrets are removed. Helpers can't take part, and candidates only with colleagues you invited into their conversation.
    - **Without the tools for it:** when a role allows no messages, its agent can still address a colleague in a reply with @ and the name. Below that reply you see who didn’t get it, and **Pass on** sends it. The note goes away once the role allows messages.
- **Results for the team:** agents who can’t write files, such as researchers and coordinators, end a finished result with the line `SAVE FOR THE TEAM: title`. EverTower saves that reply as a file in `data/team/<project>/` and shows where. Every agent is told about the folder, so that nobody finds out the same twice. Only agents in pi aren’t, because pi acts without asking: name the file when you want one to use it. The same title from the same agent replaces the earlier version. When you delete a file, it stays away. The folder is outside the projects, so Claude Code may ask you once before an agent reads there.
    - **Changed on the way:** a small helper session delivers into Claude Code, and can change a message by mistake. If such a message could be taken for yours, EverTower pauses all messages between agents and warns you in the menu.
    - **Not running:** nobody is started for it. The message waits until they are back.
    - Turning off **Messages between agents** under Settings stops what EverTower passes on. Agents in Claude Code can also write to each other directly, which EverTower can't stop.
    - **Your own roles** need `SendMessage`, `ListAgents`, `send_message` and `mcp__ever-tower__send_message` in the tools of their file; under **Roles**, "SendMessage" adds all of them. Each tool only uses the names it knows. An agent gets changed tools when its session is restarted.
- **Choose lanes:** in Lanes view, remove an agent with × or choose "Own lane" or "Others" for each agent under "Choose lanes" (a click on the top of "Others" opens it too). "Latest in Others" goes to the newest message there. Agents without a lane are named at the top, and "Give everyone a lane" brings them all back. A conversation such as "Worker updates" only has lanes for its own members; it names the others, and "Show everyone" opens "Home" with a lane for each agent. Everyone else shares the "Others" lane. Drag a lane by its top to change the order. Each conversation remembers its own lanes.
- **Status:** the top of each lane and the dot on each photo show Working (green), Waiting for you (orange), Waiting for a message or an answer (blue), Idle (grey) or Offline.
- **New agents:** a blue button at the top says when an agent is running that EverTower doesn't know. Click it for details; a name, a role and a matching photo are filled in. **Add to EverTower** gives it a lane, a status and its messages at once. You can take it out again in its profile. Until you add it, only its name, folder and status are known.
- **Roles:** what an agent has to do is in the agent file with the name of the role, such as `~/.claude/agents/researcher.md` or `.claude/agents/` in the project. Only roles that really work for an agent can be chosen. Otherwise EverTower says why, with the commands to copy. A worker is a standard agent and needs no file. The list of roles, with descriptions for you, is below the people.
- **Roles that come with EverTower:** liaison, researcher, writer, reviewer, tester and the five auditors are in `roles/`. `npm run setup` adds a link in `~/.claude/agents`, so that Claude Code finds them; pi needs no link. The details of a role say which agents on this computer can have it. A file of your own, in a project or in `~/.claude/agents`, always comes first.
- **Tasks:** open **Tasks** in the menu. It is a page of its own with a lane for each project: what its worker does now, what comes next, and who waits for whom. Click a lane to see its drafts, queue and finished tasks, everyone who takes part, and the messages with agents outside.
  - **Answering:** when a task needs you, answer right there. Your answer then takes the place of the text box, with **Edit** and **Take back**, and the task goes back to “In progress”. A new text box appears only when the agent asks something new, or when your answer wasn’t sent. **What you wrote** keeps all your messages of that task in sight, also when it is done. An approval in Claude Code still has to be given in the console. **Paused** means that the agent has stopped without asking you anything; it may be waiting for something of its own.
  - **Chat:** **Chat here** opens a chat with that agent in a pane on the right, so that the tasks stay in sight. Drag its left edge to change its width, and choose someone else at its top. **Chat** at the top of the page opens it too. **Open chat** goes to the whole conversation instead; what you were writing comes along.
  - **Who is waiting:** the list at the top names every agent who can't go on, and why: a question for you, a task in another project, an agent who hasn't written back. The button beside it goes straight to what the progress depends on. Those who wait for you come first. Without anyone waiting, there is no list.
  - **Answered is answered:** once you have written to an agent, its older questions no longer hold anything up, whichever of its sessions you wrote in. An approval still has to be given where it was asked for.
  - **Something is missing:** when an agent needs a key, an account or a setting that only you can provide, a red card says what, why, and what to do step by step. Click **It's done, go on** afterwards: the agent checks it and continues. Never put the key itself into a message.
  - Write a task yourself, or talk with a **coordinator**, who writes drafts for you. Nobody works on a draft until you click **Put into the queue**. Agents can't do that.
  - **On hold:** put a task or a whole request on hold, and bring it back whenever you like. Until then it doesn't start, hold up other tasks or ask you for a decision. Results, the order and open decisions stay. A task that a worker already has goes on. You can also tell a coordinator, for example "put Game pages on hold", also from your phone. It does so only in an answer to you, and EverTower shows who did it. To bring work back, the coordinator can only offer it: you click the button.
  - The worker gets one task at a time: when it is running and free, and isn't waiting for an answer from you. Its open lane says why a queue waits: open questions are shown there with **Answer** and **Not needed**, a closed worker with the command to start it, and a task in another project that has to be done before.
  - **Research beside the worker:** add a **research lead** to the project with **New candidate**. A task then has **Who does it**. The lead has a queue of its own, so neither waits for the other. It only reads files, searches the web and starts helpers that can't do more either. EverTower saves its report in `data/research`, and **Make a task from it** begins a draft for the worker. A project can have one research lead, and only in Claude Code.
  - A task is done when the worker says so. If it stops before that, the task shows **Needs you**. A queued task doesn't replace an approval that the worker's own rules ask for, such as for merging.
  - **Signs in a lane:** "Needs you" and "Your decision" are for you, and you can answer the worker right there. "Asked Sam, 5 min ago" and "Sam wrote, no answer yet" are messages with agents of other projects since the task began, or in the last two hours. EverTower sees that nobody has written back, but not whether an answer is expected. In an open lane, a click on "“B” waits for “A” in ever-admin" goes to “A”.
  - **Progress:** a worker writes down the steps of its task and ticks them off while it works. You see them as boxes with a percentage, and as a small bar under **Tasks** in the menu. The percentage comes only from ticked steps, and 100% means that the task is done.
  - A **request** is one idea with tasks in several projects, such as an API and the app that uses it. The coordinator writes them together with their order. You start all of them with one click, each worker begins when the tasks before are done, and gets their results. After research, it stops until you have decided. **Ask** sends your question to the worker who wrote the result, and nothing starts; the answer appears there. Until then, a line says what the worker is doing, for example "is working on your question". Only **Start the next task** goes on, with your text as the decision if you wrote one. The next worker also gets your questions and the answers.
- **Coordinator:** someone who is always free to talk about ideas and specifications, also through Signal. Click **New candidate**, choose the role "coordinator" and one or more projects. It only reads, never builds, and knows how far the tasks are. It can agree on things with the agents of its projects, but new work is always a task that you start. It needs `npm run setup` once on each computer, and runs in Claude Code, pi or Copilot.
- **Connected projects:** open **Connected projects** in the menu, and choose projects that depend on each other, such as an API and the website that uses it.
  - Their workers then look questions up in the other project themselves, without interrupting anyone. They learn about it with your next message from EverTower. Claude Code and Copilot may ask you the first time whether they can read there.
  - When something has to change in the other project, the worker writes a request. It appears in **Tasks** as a draft of that project, and only you can put it into the queue.
  - **Shared liaison:** only if you add one, for a time in which the projects change together. It reads all of them, changes nothing, and writes down what you agree on. EverTower saves that as `agreement.md` in `data/groups`, where it stays when the liaison leaves. It needs `npm run setup` once on each computer, and runs in Claude Code.
- **Answer a message anywhere:** click **Answer** below a message in the list, the lanes or the windows, or **Show the message** on the Tasks page. A window shows the whole message with a text box, and what you have answered before. Only its author gets your answer, also when the message was for another agent or only information.
- **Chat with one agent:** click **Chat** beside a person in the menu, or **Chat with …** in their profile. It opens your conversation with only them, or creates it.
- **Someone can’t be reached:** when a member of a conversation isn’t running, or their role isn’t active, your message waits for them. Once they are back, they get everything they missed in one message, with the answers of the others, and tell you where they think things stand. Urgent messages don’t wait, and nobody is started for this.
- **Workflows:** open **Workflows** in the menu to set who does what in a project. A project has none until you add one, and its worker then works alone.
  - A workflow is a list of steps: who does it (the worker, or a helper with any role), what, when (every task, every few tasks, once a day, or only when you ask) and where the result goes. Start with a template or an empty one, and copy it to other projects.
  - The worker leads it and starts the helpers one after another. A helper has its own instructions and starts fresh, without a session of its own in EverTower.
  - In a project with a research lead, **Who leads it** says whether the worker or the lead does. The lead can use a researcher, a fact checker, and your own roles with **Read files and search the web**. After you add one of your own, close the lead's session and start it again with the command in its profile.
  - In a message you can say "run all checks", "only the tester", "no checks this time" or the name of another workflow. **Run now** in the window asks the worker for one helper or all of them.
  - EverTower tells the worker with each message which steps are due, and sees in the session's files which helpers really ran. "Once a day" means with the first task of a day: without work, nothing runs.
  - Each helper uses tokens of the worker's tool. A role with `Bash`, such as the tester, is kept from changing files only by its instructions.
  - In pi this needs the current add-on (`npm run setup`, then `/reload`). When the instructions of a helper change, pi gets the new ones only after you accept them: open the workflow and click **Edit**.
  - **Import:** click **+ Import a workflow**, or put a `.md` file into the folder shown at the bottom of the window (`data/workflows` until you choose another). It appears within a few seconds, without a restart. **Show an example** has the form: name and steps at the top, below it a section `## Role: …` for each new role. An AI can write such a file for you.
    - EverTower names what must be fixed and suggests improvements. For each role in the file you choose: create it, use one you have, replace or merge it with one, or leave it out. Nothing is saved or used before you click.
    - When the file changes later, it is marked **Has changed**. Your workflow stays as it is until you open the file and save.
    - **Ask an AI for suggestions** and **Combine with AI** send the text of the workflow and roles to the AI provider of Claude Code, pi or Copilot, whichever is there, and only after your click. When one gives no answer, the next one is asked.
    - **Export** gives you a workflow with your own roles as one file, for another computer.
    - A Copilot session that is already open doesn't see a role added later. Close it and continue it with `copilot --continue`. An open Claude Code session sees it at once, and pi gets it from EverTower.
- **Changing your roles:** under **Roles**, choose one of your own and click **Change instructions**, or **Merge with another role**. The version before is kept, and you can bring it back there. Roles that come with EverTower can't be changed, only merged into a new one.
- **Your own roles:** write them under Roles, with **+ New role**, or put a Markdown file into your folder. It is `~/.ever-tower/roles` until you choose another one there. After changing the folder, run `npm run setup` once more.
- **Role file changed:** in pi, an agent keeps the version of its role that you approved, also when someone changes the file. The profile shows what changed, and **Use the new version** applies it. After you give an agent in pi another role, you approve its instructions the same way. In Claude Code a changed file counts from the next start of the session.
- **Limits:** write them as `tools: Read, Grep`. When EverTower can't tell for sure what a role may do, nobody gets it, and the page names the line to correct.
- **Not ready:** the agent doesn’t have its role at the moment, or has failed the safety check in pi, so nothing is sent to it. The profile says what to do.
- **Starting someone again:** the profile has the command that continues the last session, with the role and the history. Any other command starts a new session, which remembers nothing.
- **Moving between Claude Code, pi and Copilot:** close the old session, start another one in the same project, open the new agent on the page and choose the person under "Who is it?". Name, photo, role, messages and conversations come along. What they remember doesn't, so ask for a short handover note first. The profile has the commands for the last session in each tool.
- **New candidate:** someone new in any project folder, in Claude Code, pi or GitHub Copilot. Claude Code is started by EverTower in the background, where it stays when you stop EverTower; the profile says how to end it. pi and Copilot you start yourself: the window gives you the command and continues as soon as the session is open, so you always see it in its terminal. In pi, EverTower then limits that session to reading, also while EverTower is stopped. Copilot opens with reading tools only, and EverTower accepts no session that can do more. You talk first: until you employ them, a candidate can only read files in the project. When you agree, click **Employ…**: the candidate writes the assignment from your conversation, and you check it before you click **Employ**. They then get all tools of their role, remember the conversation and start to work. In pi, an employed agent works without asking you before it acts. In Copilot, you open the same session again with the command that the window shows, because it only gets its tools when it opens. **Don't employ** ends a session in Claude Code; one in pi or Copilot stays open in its terminal. In pi it gets all its tools back. The name and photo are free again. In a new project, Claude Code first asks once in a terminal whether you trust the folder.
- **Colleagues introduce the work:** under "Who introduces the work?", choose who joins the first conversation with a candidate, or later with **Invite colleagues…**. They tell the candidate what you have discussed with them. Your messages go to everyone there, or only to those you tag. The candidate can ask them with @ and a name, at most six times before you write again. When you employ the candidate, the colleagues leave the conversation and everything said stays.
- **Several people with the same role:** a project can have as many researchers as you like. Meet another candidate, or start another session with the same agent in a terminal. If that one counts as someone's, open their profile and click "This is someone else…" at that session. Once two people have the same role, EverTower asks you whose each new session is.
- **Assignment:** a topic and what you want from this person, in their profile. The topic is shown beside the role. The agent gets the text as your instruction with your next message that isn't urgent, and again when you change it. It limits nothing: what an agent can do is decided by its role's file.
- **Can't come back:** when the history of someone's last session no longer exists, they can't be continued. Claude Code deletes it after 30 days by default. **Meet a successor** in the profile starts a conversation with a candidate, who takes over once you employ them. The profile also has the command for a new session in a terminal. Open that one on the page and choose "Successor of …" under "Who is it?". The new person gets the role, the project and the place in the conversations, another name and photo, and the label **Reincarnated**. Earlier messages stay with the old person.
- **Photos:** nobody gets a photo that someone else has or had. When no fitting one is left, the page asks for a new one. Someone you removed comes back with their own photo.
- **This is someone else…:** in a profile, next to an open session that EverTower counts as the wrong person's.
- **Menu:** drag its right edge to make it wider. A double click on the edge brings the normal width back.
- **Agents:** click a photo to see current and earlier work, show only that agent's messages, or change the name and photo (and the role of an agent you added).
- **Signal:** write with your agents from your phone. **Connect Signal** under Settings shows a code that you send from the phone; EverTower only listens to that phone. Then choose Signal in "New conversation". Alone, it is a chat between this page and your phone. Together with agents, all messages of that conversation also go to the phone, and what you write there goes to all its agents. To reach only one, reply to their message or begin with their name, like `@Marina`. From the phone, `Hey Max`, `Hi Max, how is it going?` or `Max, how is it going?` speaks to Max: Signal moves there if Max isn't in the conversation, and Max gets the whole message. `Talk to Nora and Robin` only moves Signal to the conversation with exactly these people, and creates it if there is none; `Back` returns to the one before, and `Who is here?` says whom you can reach. From all other conversations, and from the sessions themselves, the phone gets what is for you: questions and finished work, but never what agents say to each other. You get the short summary that the agent writes for it (below a line `FOR MY PHONE:`); without one, a question comes whole and finished work as its first sentence. Reply to such a message in Signal to answer its agent. A message without a reply is held back when the last one came from another conversation, unless it begins with a name or `@all`, so a “yes” never reaches the wrong agent. Agents are asked for short answers there. Signal is in one conversation at a time. Agents in pi and Copilot may take a message from your phone as your approval; Claude Code still asks in its console. What arrives more than an hour late isn't passed on, so send it again if it still holds.
- **When messages go to your phone:** choose below Signal in the menu. **Automatic** sends them when you haven’t clicked, typed or scrolled on the page for 10 minutes, and stops as soon as you do; the minutes are under Settings. Questions from that time that are still open are sent too. **Always** sends everything, and **Never** only sends after you write from your phone.
- **Code in messages:** code has the colours of its language, added lines in a diff are green and removed ones red, and commands have colours too. **Copy** above each block copies it. Without a language name behind the opening signs, only clear diffs and commands get colours.
- **Your own photo:** click **Settings** in the menu, choose a picture, move and zoom it, and save. You can remove it there too. It stays on this computer, in `data/photos/`.

Text that looks like a password or key is covered until you click it.

## Agents in GitHub Copilot

Copilot sessions that you start in a terminal can appear in EverTower too. Set it up once, in this folder:

```
npm run setup
```

It updates Copilot if it is too old, copies EverTower's add-on into `~/.copilot/extensions/` and switches Copilot's add-ons on, which GitHub still calls experimental. Then type `copilot` in a project. The first time, Copilot asks whether to launch the extension `user:ever-tower`: choose "always allow" for the folder above your projects.

- **Adding:** the session appears as a new agent. EverTower reads its messages only after you add it, as someone new or as someone you already have.
- **Roles:** the setup also links EverTower's roles and your own into `~/.copilot/agents`. Give a session a role with `/agent` in its console, or start it with `copilot --agent tower-reviewer`. Copilot keeps the role when you continue the session. EverTower asks Copilot which role is active, from which file and with which tools, and sends nothing when that isn't the person's role. A researcher can open web pages there but has no search engine. Roles with "disallowedTools" don't work there either.
- **Messages:** they arrive as if you had typed them there, so an approval counts too. EverTower never answers Copilot's own permission questions: it shows "Waiting for you", and you answer in the console.
- **Offline:** when the session is closed or the add-on has stopped. The profile shows the command to continue. `/clear` starts a new session, which appears as a new agent.
- **Not included:** Copilot in VS Code and on github.com, and starting Copilot from the page.

The add-on listens on a file in `~/.ever-tower/copilot/` that only you can open. Nothing goes over the network. To remove it, delete `~/.copilot/extensions/ever-tower`, and the links `ever-tower` and `ever-tower-own` in `~/.copilot/agents`.

## Agents in pi

EverTower can also show pi sessions that you start yourself: their closing replies, their status, and a place to answer them. In `ever-tower.config.json`, `pi.people` says which folder belongs to which person. Only sessions started in exactly that folder count. People you add on the page belong to their own session instead, so several can work in one folder.

Closing replies appear without any setup. For the status and for sending messages, pi needs a small add-on:

```bash
npm run setup
```

Then type `/reload` in each open pi session. The add-on also applies the role you give an agent: it adds the instructions to every turn and blocks all tools the role doesn't name. New sessions load it by themselves. It listens on a file in `~/.ever-tower/pi/` that only you can open, never on the network. Copy it again after an update of EverTower that changes it. To remove it, delete the copy.

**Safety check:** the add-on asks you in pi before an agent changes or deletes files of another project, pushes, or merges. It also asks when it can’t tell what a command would change, such as `curl … | sh`. Answer "Yes, for this session" to allow the same kind of action in the same folder until the session ends. Helpers can't ask, so they are refused. EverTower checks in every open session that this is active, and sends nothing to a session without it; the profile then says what to do. It prevents mistakes, not every trick: a script can still change files that the add-on doesn't see. Your own add-on `safe-guard`, if you have one, goes on asking about deleting and installing.

A message from EverTower arrives in pi as if you had typed it there, so an approval counts too. Delivering it uses no tokens. A question on pi's own screen still needs the console, and pi counts as working until you answer it.

## Add a repo

Start an agent there and add it on the page ("New agents"). A project can have one or more people with any role.

To have it in a settings file instead, create `ever-tower.config.json` and restart. The file is optional, only needs what differs from the defaults, and git ignores it; the installation guide has a complete example. Add the repo to `repos` (a path relative to this folder, and the name of its liaison agent, if it has one), and at least one person to `people` (with a photo in `src/web/public/faces/`, then run `npm run build`). Default conversations are created only once, so add new ones on the page. When a project has several people, give all but one an `agent`: the name their sessions are started with (`claude --agent <name>`).

## Your data

Messages, conversations and uploaded photos are kept in the folder set by `dataDir`, by default `data/`, which git ignores. They stay there even after Claude Code deletes old transcripts. Two things leave this computer: the messages of the conversation Signal is in and those for you from the others, end-to-end encrypted to your own phone, and the end of an open question, to the AI provider its agent already uses, when a reply is suggested. Recognised passwords and keys are left out of both. The database is not encrypted, and it holds the full text, including anything the page covers.

To delete everything, stop EverTower and delete that folder. Messages that are still in Claude Code's transcripts come back at the next start.

## More

- Rules for agents working here: [`AGENTS.md`](AGENTS.md)
- Designs: [message feed](docs/dev/features/complete/002-agent-message-feed.md), [replies and urgent messages](docs/dev/features/complete/003-replies-and-urgent-messages.md), [pi agents](docs/dev/features/complete/020-pi-agents.md), [GitHub Copilot](docs/dev/features/complete/058-github-copilot.md)

## Ready-made answers

When an agent asks for an approval, a confirmation or an OK, its message in "To you" has the buttons **Yes** and **No**. A click sends the answer at once. They appear only when the whole message is open and you have had its beginning and its end on your screen; the message says what is missing. Claude Code accepts an approval to merge, push or similar only in its console. Such a message has no answer buttons and says which console to go to.

## Who is who

With the first message to a session, EverTower tells the agent its name, its character and who its colleagues are. It repeats this once a day, and when the team or the agent's character changes. Agents react to jokes, welcomes and thanks in their own way; an answer of only emoji is shown as a reaction under your message. Change a character in the profile, under **Edit profile**. Write `@all` when everyone should join in.

## Removing messages

When an agent waits for an answer, the empty text box shows a **suggested reply** in grey, with the agent it is for above it. **Tab** puts it into the box, where you can change it; nothing is sent before you send it. **Escape** hides it. The tool of the agent who asks writes the suggestion: Claude Code for its agents, and pi for agents in pi, with the model of their session. So the end of the question goes only to the AI provider that this agent already uses, and passwords and keys that EverTower recognises are taken out first. For Copilot there is only a simple "Yes, go ahead". Nothing is suggested when an agent asks for an approval, such as to merge or delete something. Like the buttons Yes and No, a suggestion appears only when the whole message is open and you have seen all of it. Each question costs one small request. You can switch it off in the menu under "Settings".

**Edit** lets you rewrite the last message you sent to someone. EverTower asks the agents who got it to wait, and puts the text into the text box. **Send** replaces the old message with the new one, which is marked "Edited". **Keep the old one** tells them that the old message still counts. An agent who is busy sees the note only after its current step, and one who isn't running can't be asked to wait; the page says so. You edit a message where you wrote it: in its conversation, or under "To you".

**Remove** takes a message out of the history for good. When you remove your own message, the agents who got it are told to ignore it, or to finish it if they have already started. A message from an agent is only hidden here, and nobody is told. Nothing changes in the agents' own sessions.

**Trash** in the menu, under Setup, is a page that keeps what you delete for 7 days, with a section for each kind: tasks (also whole requests), conversations, workflows, roles and groups of connected projects. **Restore** puts something back. **Delete forever** and **Empty trash** ask once more, and then it is gone for good. Tasks that were in the queue come back as drafts, so nothing starts by itself, and a conversation with Signal comes back closed. After 7 days, it is deleted for good. Removed messages don’t go into the trash, because agents have already been told to ignore yours.

## Auditors

An auditor examines one project and reports flaws. It never changes the project. The five auditors are roles that come with EverTower, so after `npm run setup` they work in every project, in Claude Code, pi and Copilot. Click **+ New candidate** on the page and choose an auditor role, or give the role to a running session. In a terminal, this starts one from the ever-tower folder, for a project beside it:

```bash
npm run audit security ever-news
```

Types: `security`, `performance`, `code-quality`, `test`, `accessibility`. It opens as a normal Claude Code session, so you can talk to it. Every audit ends with a short summary, and the full report is saved in `data/audits/`, which stays on this computer. The agent may ask you before it writes there, because that folder is outside the project. An auditor that EverTower hasn't told the folder puts the full report in its answer. To follow one from the terminal in EverTower, add it like any other running agent.

What each one looks for is in `roles/tower-<type>-auditor.md`. The rules at the end are the same in all five.
