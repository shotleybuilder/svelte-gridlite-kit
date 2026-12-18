# Publish to npm

Prepare a release and give the user the commands to publish. **Claude CANNOT run publish commands**: they need the interactive npm login and an email OTP. The output of this skill is a release that is ready on `main`, plus the commands for the user to copy and paste.

## Packages (publish in this order)

1. `@shotleybuilder/svelte-gridlite-kit`: `packages/core/`
2. `@shotleybuilder/gridlite-adapter-pglite`: `packages/pglite/`
3. `@shotleybuilder/gridlite-adapter-tanstack-db`: `packages/tanstack-db/`
4. `@shotleybuilder/gridlite-adapter-http`: `packages/http/`
5. `@shotleybuilder/gridlite-http-conformance`: `packages/http-conformance/` (depends on the HTTP adapter, so it goes after it)

Publish core first; adapters declare it as a peer. Only publish packages whose version actually changed. The demo (`packages/demo/`) is private and never published.

## What Claude does

1. **Check toolchain:** `pnpm --version` must print the version pinned in the root `package.json` (`packageManager`).

2. **Bump versions** in each changed package's `package.json`. In 0.x semver a **minor** bump signals a breaking or behaviour-changing release, and a **patch** is a fix or an additive change. Each package is versioned independently. If core's minor bumps, every adapter needs a release with its core peer range moved to match (for example `^0.11.0`).

3. **Write the CHANGELOG entry** at the top of `CHANGELOG.md`. Use the heading `## core X.Y.Z, pglite X.Y.Z — YYYY-MM-DD`, listing only the packages being released. Use the sections that apply: `Security`, `Fixed`, `Changed`, `Hardened`, `Added`, `Breaking`. Then add `Affected packages` and `Migration` ("None required" for a patch). Reference issue numbers.

4. **Verify:**
   ```bash
   pnpm build
   pnpm check          # runs check-peers, svelte-check and tsc
   pnpm test:run
   ```
   All three must pass, and `check-peers` must show every adapter's peer range including the new core version.

5. **Confirm the versions aren't already on npm:**
   ```bash
   npm view @shotleybuilder/svelte-gridlite-kit versions --json --prefer-online
   npm view @shotleybuilder/gridlite-adapter-pglite versions --json --prefer-online
   npm view @shotleybuilder/gridlite-adapter-tanstack-db versions --json --prefer-online
   npm view @shotleybuilder/gridlite-adapter-http versions --json --prefer-online
   npm view @shotleybuilder/gridlite-http-conformance versions --json --prefer-online
   ```
   A 404 for a package that was never published is expected.

6. **Commit everything on `main`, session docs included,** so `git status` is clean. The user publishes with pnpm's git checks on, and pnpm refuses to publish from a dirty tree or from any branch other than `main`. Being ahead of `origin` is fine.

7. **Output the publish commands** below for the changed packages only. Do NOT run them.

## Publish commands (for the user to run, from the repo root)

```bash
# Core first (adapters depend on it)
cd packages/core && pnpm build && pnpm publish --access public; cd ../..

# Then adapters (order doesn't matter between these three)
cd packages/pglite && pnpm build && pnpm publish --access public; cd ../..
cd packages/tanstack-db && pnpm build && pnpm publish --access public; cd ../..
cd packages/http && pnpm build && pnpm publish --access public; cd ../..

# Then the HTTP conformance runner (it depends on the HTTP adapter)
cd packages/http-conformance && pnpm build && pnpm publish --access public; cd ../..
```

Each publish asks for its own email OTP.

**Prereleases go on `next`.** While core is a 1.0 release candidate, add `--tag next` to every publish above, for example `pnpm publish --access public --tag next`. Then `latest` stays on the last stable release. For a package published for the first time, check its `dist-tags` afterwards.

## After publishing

1. **Verify on the registry.** Use `--prefer-online`, because npm's local cache hides fresh versions:
   ```bash
   npm view @shotleybuilder/svelte-gridlite-kit version --prefer-online
   npm view @shotleybuilder/gridlite-adapter-pglite version peerDependencies --prefer-online
   npm view @shotleybuilder/gridlite-adapter-tanstack-db version peerDependencies --prefer-online
   npm view @shotleybuilder/gridlite-adapter-http dist-tags peerDependencies --prefer-online
   npm view @shotleybuilder/gridlite-http-conformance dist-tags dependencies --prefer-online
   ```
   - **A 404 right after publishing isn't proof it failed.** The registry can take a few minutes to list a new version. To bypass the CDN, query `https://registry.npmjs.org/<scope%2Fname>` with a `Cache-Control: no-cache` header.
   - **`403 … cannot publish over the previously published versions`** means the version is already up: an earlier attempt succeeded.
   - **Adapter `peerDependencies`** must show a semver range, never `workspace:`, and so must the conformance runner's `dependencies` on the HTTP adapter.
2. **Record the release:** tick the release in the roadmap session (`.claude/sessions/*-release-roadmap.md`) and close the release's session with `/session-close`.
3. **Ask before acting outside the repo:** pushing `main` and closing the released GitHub issues are separate decisions. Offer them; don't do them unasked.

## Notes

- **Use `pnpm publish`, never `npm publish`.** pnpm rewrites `workspace:^` in peerDependencies to real semver ranges; `npm publish` leaks the raw `workspace:` protocol and breaks consumers (#30).
- **pnpm is pinned** via `"packageManager"` in the root `package.json`. pnpm is installed with Homebrew (`brew install pnpm`, which survives Bluefin OS updates). Whatever version brew installs hands off to the pinned version inside this repo. Don't use bare `npx pnpm`: it runs whatever pnpm is newest, and it has silently crossed major versions before (10 → 11 in Aug 2026). Bump the pin deliberately, in its own commit, because `workspace:` rewriting depends on it.
- **To check `workspace:` rewriting before publishing an adapter,** run from the adapter dir: `d=$(mktemp -d) && pnpm pack --pack-destination "$d" && tar -xzOf "$d"/*.tgz package/package.json | grep -A3 peerDependencies`. `pnpm pack --dry-run` doesn't show package.json contents.
- **`prepublishOnly` hooks:**
  - Core runs `svelte-package` and `publint`.
  - Each adapter runs `check-peers.mjs` and its build, so a bad peer range blocks the publish.
- **npm 2FA** uses an email OTP: the user receives a code for each publish.
