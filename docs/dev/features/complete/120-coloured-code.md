# 120: Coloured code, diffs and commands

**Status:** done (EVRTWR-120-FEAT, 31 December 2026)

The user wants code in messages to be easy to read: keywords in colour, added lines green and removed lines red in diffs, and commands with colours.

- A block of code gets the colours of its language. Above it stand the language and a **Copy** button.
- In a diff, added lines are green and removed lines red. Above it stands how many there are. The signs + and − stay, so that it doesn't depend on seeing colours.
- In commands, the command, its options, texts and comments have their own colours. **Copy** leaves out the `$` in front of commands.
- The language comes from the name behind the opening signs. Without a name, only diffs and commands are recognised, and only when they are clear. Everything else stays plain instead of being coloured wrongly.
- Hidden secrets stay hidden. The button then says **Copy with hidden text**.
- In texts that the user approves, only colours are added.

`highlight.js` finds the parts of the code (BSD licence, no dependencies of its own, about 25 languages included). It runs in the browser, so no code leaves this computer. Its HTML is taken apart and never put into the page. If the parts don't add up to exactly the original text, the code is shown plain.

## Known limits

- Inside a diff there are no colours for the language.
- Code of more than 50,000 characters stays plain.
- Messages on the phone stay plain, because Signal has no colours.
