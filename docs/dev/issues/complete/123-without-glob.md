# 123: Serve files without glob and minimatch

**Status:** done (EVRTWR-123-FIX, 31 December 2026)

`minimatch` and `@isaacs/nonrecursive-glob-match` were pinned on purpose on 30 December (14e2f92, 12b01ff), to 11.0.25 and 1.1.13. Plan 122 raised `glob` to close a reported vulnerability, and that replaced both pins with versions that were 0 to 2 days old. Networks that refuse very new packages then can't install EverTower.

These packages change every few days and often have security reports. They came with `@fastify/static`, which uses them only to list files up front. EverTower never did that.

- `src/server/files.ts` sends the page and the photos with `@fastify/send`, the part of `@fastify/static` that was already in use. It needs none of these packages.
- Ten packages are gone. No other version has changed.
- A test fails if one of them comes back.

**For later updates:** compare the versions in `package-lock.json` before and after, keep what was pinned on purpose, and don't take versions that are only days old.
