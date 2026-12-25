# 021: Private sign-in link

**Status:** plan for later, not approved or started (EVRTWR-021-FEAT)

## Why

An automated security review of 020 found that EverTower has no sign-in. It listens only on this computer and refuses other websites, but another **user account** on the same computer can open the page or call its API. It could read every message and write to the agents. pi treats such a message as typed by the user, including approvals.

## What it protects, and what it doesn't

| Who | Today | With sign-in |
|---|---|---|
| Other computers, other websites | refused | refused |
| Other accounts on this computer | full access | refused |
| Programs running under the user's own account | full access | **still possible**: they can read the user's files, the terminal's output and the browser's data |

## How it works for the user

1. `npm start` prints a private link: `http://localhost:4317/sign-in#<code>`.
2. The user opens it once. The page opens, and the address no longer shows the code.
3. It works until EverTower stops. After a restart, open pages say "Open the new link from the terminal".

## Design

- **Code:** 32 random bytes, new at every start, valid for one use. Kept in memory only, never in a log file by EverTower itself.
- **After `#`:** browsers don't send that part to the server, so the page passes it on with a POST request.
- **Cookie:** the server exchanges the code for another random value in a cookie: `HttpOnly`, `SameSite=Strict`, no `Max-Age`, with the port in its name. Compared in constant time.
- **Protected:** `/api/*`, including live events and photo uploads, and `/photos/*`. Only the empty page, its scripts and `/api/sign-in` stay open; they contain no messages.
- **Wrong codes:** the same answer for wrong and used codes, and a short wait after several attempts.
- **Another browser:** pressing Enter in EverTower's terminal prints a new link.
- The checks of `Host` and `Origin` stay as they are.

## To decide

**New sign-in at every start (recommended), or stay signed in?** While EverTower is off, another account could use its port and receive the browser's cookie. With new values at every start, that cookie is worthless. Staying signed in is more comfortable, but loses this protection.

## Steps, tests first

1. Codes and cookie: one use, wrong, used, after a restart.
2. Protection of every route, with a test that goes through all of them, so that a new one can't be forgotten.
3. Page: sign-in, "Open the new link from the terminal", and the live connection after a restart.
4. Browser tests: sign-in, no access without it, restart.
5. README, and the preview.
