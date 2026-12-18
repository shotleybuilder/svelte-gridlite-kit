# Resume on another machine

Left 2026-12-18. Everything is committed and pushed (`main` and `infinite-scroll`). Delete this file once you've picked up.

1. **Pull.** `git pull`. If you'll work on infinite scroll (#64): `git fetch origin infinite-scroll`.
2. **Install.** `pnpm install`. Use pnpm 12.28.0 via Homebrew (`brew install pnpm`); don't use `npx pnpm`.
3. **Rebuild the session index** (`sessions.db` isn't tracked by git):
   ```bash
   /usr/bin/python3 scripts/maintenance/session_index.py --root .
   ```
4. **When svelte-gridlite-views#6 is published,** open `.claude/sessions/2026-12-18-issue-70.md` and follow its **Resume** section.
   - The approved plan is `.claude/plans/2026-12-18-issue-70-http-adapter.md`.
   - In a new Claude session, `/session-start` resumes it: it's the suspended one.

## State when left

- **Published on `next`:** core 1.0.0-rc.1, pglite 0.10.2, tanstack-db 0.11.5 (the typed error codes).
- **Built on `main` but unreleased:** `@shotleybuilder/gridlite-adapter-http` 0.1.0 and `@shotleybuilder/gridlite-http-conformance` 0.1.0. They wait for views #6's `ViewStorage` (saved views and column state).
- **Compliance has been told** on #70: the protocol, a page-size cap of at least 25 for the conformance run, and that rc.1 is out.
- **`infinite-scroll` (#64)** is 2 commits behind main (the release and a session note). Merge main in at the next pass, or merge it into main after 1.0.
