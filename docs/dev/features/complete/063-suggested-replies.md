# 063: Suggested replies

**Status:** done (EVRTWR-063-FEAT, 29 December 2026), approved by the user, with the exception to the privacy rule

Marks: **[wish]** came through EverTower, **[call]** is my choice.

## What changes

When the text box is empty and an agent waits for an answer, the box shows a suggestion in grey **[wish]**:

```
To: @Marina R News
Yes, use Open-Meteo, and keep the old service as a fallback.
                                   Tab to use it
```

- **Who gets it [wish]:** the agent whose question is suggested an answer. That is the question being answered, or else the newest open one in this conversation. In "Everything", Tab also puts the agent's tag into the text.
- **Tab** puts the suggestion into the text box, where it can be changed. Typing anything else makes it disappear, and Escape hides it.
- **Nothing is ever sent by itself.** Enter does nothing while the suggestion is only grey.
- No suggestion when any part of the message has to be answered in the console, or when the agent asks for a password or key **[call]**.
- In a conversation with several agents, a used suggestion goes only to the one who asks **[call]**. "Send to everyone here" changes that.
- While a name is typed after "@", Tab still chooses the name.

## Who writes the suggestion

The user chose real sentences instead of fixed rules, and wants it to work with any tool, for example when all agents run in pi **[user]**. So **the tool of the agent who asks writes the suggestion** **[call]**:

| The agent runs in | Written by | The text goes to |
|---|---|---|
| Claude Code | Claude Code (`claude -p`, the small model) | Anthropic, as already with this agent |
| pi | pi (`pi -p`, with the model of that session) | the provider of that model |
| Copilot | fixed rules: "Yes, go ahead." | nobody |
| a later tool, such as Codex | its own command, or fixed rules until it has one | its own provider |

- Nothing has to be configured, and Claude Code isn't needed when all agents run in pi.
- Agents in pi can use different providers. So the question only goes to the model that this session already uses, and when EverTower doesn’t know it, fixed rules are used.
- Copilot saves every question as a session, which would then show up as a new agent. That is why it gets fixed rules for now.
- The request uses the global settings of Claude Code or pi. A project whose own settings choose another provider, or a pi add-on that does, isn't followed. On 29 December 2026 no project did that.
- Each tool is one small entry behind the same function, so a new one doesn't change the page.

Limits for every tool **[call]**:

- Passwords and keys that EverTower recognises are taken out first.
- The request has no tools, add-ons or project files, runs outside all project folders and isn't saved, so it never appears as an agent.
- One request per question, only while the page is open, and the result is kept. It stops after 15 seconds. If it fails, fixed rules are used.
- It can be switched off in the menu.

This changes the rule that EverTower never sends message content to an outside service. AGENTS.md then names this exception: only to the tool in which the asking agent already runs.

Tried on 29 December 2026 with the finished code and three made-up questions, one of them in German and one with a hidden instruction: real Claude Code answered in 1.8 to 3.1 seconds and real pi in 1.0 to 2.6, all with fitting replies. No session was saved.

## Tests

Tests first: which question and which agent are chosen, several open questions, Tab, Escape, Enter and typing, a tag being typed, hidden secrets, a failed or slow request, an answer that arrives after the question was answered. A browser test for Tab and send. The right tool for each agent, and an unknown model in pi. Also tried with real Claude Code and real pi, with made-up questions.

## Order

After 062, because both change the conversation page.
