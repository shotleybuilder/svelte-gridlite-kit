# Publish to npm

Prepare a release and give the user the commands to publish. **Claude CANNOT run publish commands** — they require interactive npm login and OTP. The output of this skill is the commands for the user to copy-paste.

## Packages (publish in this order)

1. `@shotleybuilder/svelte-gridlite-kit` — `packages/core/`
2. `@shotleybuilder/gridlite-adapter-pglite` — `packages/pglite/`
3. `@shotleybuilder/gridlite-adapter-tanstack-db` — `packages/tanstack-db/`

Only publish packages whose version has actually changed.

## What Claude should do

1. **Build all packages:**
   ```bash
   pnpm build
   ```

2. **Run all tests:**
   ```bash
   pnpm test:run
   ```

3. **Check what's already published** to determine which packages need publishing:
   ```bash
   npm view @shotleybuilder/svelte-gridlite-kit version
   npm view @shotleybuilder/gridlite-adapter-pglite version
   npm view @shotleybuilder/gridlite-adapter-tanstack-db version
   ```

4. **Output the publish commands** for only the packages that have new versions. Do NOT attempt to run them.

## Publish commands (for the user to run)

```bash
# Core first (adapters depend on it)
cd packages/core && pnpm publish --access public --no-git-checks && cd ../..

# Then adapters (order doesn't matter between these two)
cd packages/pglite && pnpm publish --access public --no-git-checks && cd ../..
cd packages/tanstack-db && pnpm publish --access public --no-git-checks && cd ../..
```

## Post-publish verification (for the user)

```bash
npm view @shotleybuilder/svelte-gridlite-kit version
npm view @shotleybuilder/gridlite-adapter-pglite version
npm view @shotleybuilder/gridlite-adapter-tanstack-db version
```

## Notes

- **Claude CANNOT publish.** Publishing requires interactive npm login + email OTP. Always output commands for the user to run themselves.
- **Must use `pnpm publish`, not `npm publish`.** pnpm resolves `workspace:^` references in peerDependencies to real semver ranges. `npm publish` leaks the raw `workspace:` protocol, breaking consumers (see issue #30).
- **pnpm version is pinned** via `"packageManager": "pnpm@11.29.0"` in the root `package.json`. pnpm is installed with Homebrew (`brew install pnpm`, survives Bluefin OS updates); whatever version brew installs hands off to the pinned version inside this repo. Check with `pnpm --version` (must print the pinned version). Do **not** use bare `npx pnpm`: it runs whatever pnpm is newest and has silently crossed major versions before (10 → 11 in Aug 2026).
- Bump the pin deliberately, in its own commit, after reading the pnpm changelog — `workspace:` rewriting on publish depends on it.
- To confirm `workspace:` gets rewritten before publishing an adapter: `pnpm pack --pack-destination /tmp/gl && tar -xzOf /tmp/gl/*.tgz package/package.json | grep -A3 peerDependencies` (from the adapter dir) — must show a semver range, never `workspace:`. (`pnpm pack --dry-run` does not show package.json contents.)
- Core has a `prepublishOnly` script that runs `svelte-package + publint` automatically.
- The demo package (`packages/demo/`) is private and is NOT published.
- npm 2FA is configured with email OTP — user receives a code for each publish.
