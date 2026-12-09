# SearchUnit Docs Site

Separate Bun package (Astro Starlight) for `docs.searchunit.io`. Inherits root `AGENTS.md`; rules
below govern `docs/site/**`.

## Commands

- Dev server (from repo root): `bun run docs:dev`
- Build (from repo root): `bun run docs:build`
- Type/Astro check (from repo root): `bun --cwd=docs/site run check`
- Format check (from repo root): `bun run fmt:check`

## Boundaries

- `NEVER`: edit archived versions (`src/content/docs/[0-9]*/**`, `src/content/docs/pt-br/[0-9]*/**`)
  — not even typos; edit `public/**` or `src/assets/brand/**` unless official brand assets change;
  make `next` the default version.
- Dependencies come only from `docs/site/bun.lock` (`bun add` / `bun install` inside `docs/site/`;
  CI runs `bun ci`).
- `.github/workflows/ci.yml` runs `fmt:check` on `docs/site/`. `.github/workflows/ci-site.yml` runs
  `check` and `build` on `docs/site/**`.
- `.oxfmtrc.json` ignores only numeric archived folders (`[0-9]*/**`), so `next` uses the same prose
  wrap as stable pages.

## Versioning policy

- Root pages (`en` and `pt-br`) are the latest stable version and default URL. Change root pages of
  the latest stable version only when the user asks.
- `next/` and `pt-br/next/` hold unreleased docs at `/next/` and `/pt-br/next/` while unreleased
  changes exist.
- Edit docs only when asked, or when a CLI or skill change makes docs wrong or incomplete. Edit
  `next` in both `en` and `pt-br`; keep commands, flags, finding ids, and payload fields in English
  in both locales.

### Create `next/` when missing

1. Copy root pages (excluding `404.md`) to `next/` and `pt-br/next/`. Rewrite root links such as
   `/guides/x/` to `/next/guides/x/` (`pt-br`: `/pt-br/next/`).
2. Add `{ slug: 'next', label: 'Next' }` to `versions` in `docs/site/astro.config.mjs` and add
   redirects `'/next/': '/next/about/'` and `'/pt-br/next/': '/pt-br/next/about/'`.
3. Add `src/content/versions/next.json` with the same sidebar as the root.
4. Run `bun run docs:build`.

### Release a version

Run these steps in the same commit as the root `package.json` version bump:

1. Archive the stable version: add `{ slug: 'X.Y.Z', label: 'vX.Y.Z' }` to `versions` in
   `docs/site/astro.config.mjs` and run `bun run docs:dev` once so the plugin copies root pages to
   `X.Y.Z/` and `pt-br/X.Y.Z/`. Confirm `rg -n "brand/X.Y.Z" src astro.config.mjs` returns nothing.
2. Promote `next`: delete root pages archived in step 1 (keep `404.md`), move `next/` and
   `pt-br/next/` up one level, rewrite `/next/` links to `/`, remove one `../` from relative
   imports, and sync both `changelog.md` pages with the renamed `CHANGELOG.md` section (`pt-br`
   translates prose; commands, flags, finding ids, and payload fields stay English).
3. Update `astro.config.mjs`: set `current: { label: 'vX.Y.Z' }`, remove `next` from `versions`,
   delete `src/content/versions/next.json`, and replace `/next/` redirects with
   `'/X.Y.Z/': '/X.Y.Z/about/'` and `'/pt-br/X.Y.Z/': '/pt-br/X.Y.Z/about/'`. Run
   `bun run docs:build`.

## Done when

1. `bun run docs:build` exits 0
2. `bun --cwd=docs/site run check` exits 0
3. `bun run fmt:check` exits 0
