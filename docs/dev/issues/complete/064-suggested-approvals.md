# 064: No suggested yes to an approval or to something unseen

**Status:** done (EVRTWR-064-FIX, 29 December 2026), a fix to plan 063, found by the automatic security review

Agents in pi and Copilot take a message from EverTower as an approval. A suggested reply could therefore say yes to a merge or a deletion after Tab and Enter. It could also answer a question whose text was shortened on the page. The buttons Yes and No already left out the second case.

Now nothing is suggested, by fixed rules or by a tool, when a message asks for an approval (commit, push, merge, delete, deploy, publish, install, approve, allow), or when its questions aren't shown in full, also when one refers to something further up. This holds for every tool, on the page and on the server.

An approval is recognised by its wording, so an unusual one can be missed. Nothing is sent before the user presses Enter.
