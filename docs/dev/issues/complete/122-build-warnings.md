# 122: Warnings when installing and building

**Status:** done (EVRTWR-122-FIX, 31 December 2026)

The user saw warnings after `npm install` and `npm start`.

| Warning | Cause | Fix |
|---|---|---|
| A file of more than 500 kB | `highlight.js`, added with plan 120: the page grew from 476 to 615 kB | It is a file of its own (134 kB), loaded once a message has code. Until then, or if it can't be loaded, the code is shown without colours. |
| 2 moderate vulnerabilities | `glob`, which `@fastify/static` uses to list files up front. EverTower never turns that on, so it wasn't affected. | `overrides` in `package.json` asks for a fixed `glob`. **Replaced by plan 123**, which removes both packages. |
| Install script of `fsevents` not reviewed | npm wants a decision for every package that brings one | Denied in `allowScripts`: the package comes ready-built, so the script isn't needed. |
