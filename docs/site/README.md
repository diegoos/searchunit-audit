# SearchUnit docs site

This folder holds the documentation site for the SearchUnit CLI, built with Starlight. It is a
separate Bun package. The CLI never imports it, and the npm package does not ship it.

English is the root locale. Brazilian Portuguese lives under `/pt-br/`. The root pages are the
latest stable version, `v0.0.1`. The `Next` version (`/next/`) holds the unreleased docs. The
default URL never shows `Next`. The site is not deployed yet. `astro.config.mjs` sets `site` to
`https://docs.searchunit.io`. Starlight Page Actions builds its AI and share links from it, so
change it together with the deploy host.

## Run

From the repository root:

```bash
bun run docs:dev
bun run docs:build
```

Or from this folder:

```bash
bun install
bun run dev      # http://localhost:4321
bun run build    # static output in dist/
bun run preview  # serve dist/
bun run check    # astro check
```

## Layout

- `src/content/docs/` holds the English pages of the stable version. `src/content/docs/pt-br/` holds
  the pt-BR pages.
- `src/content/docs/next/` and `src/content/docs/pt-br/next/` hold the unreleased pages.
  `src/content/versions/next.json` holds their sidebar.
- `src/content/i18n/pt-BR.json` holds the UI strings for the version plugin.
- `src/styles/theme.css` holds the color and font tokens for the SearchUnit docs theme.
- `src/components/ProductIcon.astro` inlines the product icons on the landing page.

## Release a version

Do these steps in the same commit as the `package.json` version bump in the CLI.

1. Archive the stable version. Add `{ slug: 'X.Y.Z', label: 'vX.Y.Z' }` to `versions` in
   `astro.config.mjs`, and run `bun run dev` once. The plugin copies the root pages to
   `src/content/docs/X.Y.Z/` and `src/content/docs/pt-br/X.Y.Z/`.
2. Promote `next`. Delete the root pages that step 1 archived, and keep `404.md`. Move `next/` and
   `pt-br/next/` up one level. Change `/next/` links to `/` links, and remove one `../` from
   relative imports. Sync both `changelog.md` pages with the renamed `CHANGELOG.md` section.
3. Set `current: { label: 'vX.Y.Z' }`. Remove `next` from `versions`, and delete
   `src/content/versions/next.json`. Replace the `/next/` redirects with
   `'/X.Y.Z/': '/X.Y.Z/about/'` and `'/pt-br/X.Y.Z/': '/pt-br/X.Y.Z/about/'`.

`next` exists while unreleased changes exist. The first user-visible change after a release creates
it. Copy the root pages (not `404.md`) to `next/` and `pt-br/next/`, change root links to `/next/`
links, add `{ slug: 'next', label: 'Next' }` to `versions`, add the `/next/` redirects, and copy the
root sidebar to `src/content/versions/next.json`.

## Brand assets

`public/`, `src/assets/brand/`, and `src/assets/icons/` contain the official favicons, social card,
logos, and product icons. Keep their file names intact if you resync them from official brand
assets:

- `public/`: `favicon.svg`, `favicon.ico`, `favicon-96x96.png`, `apple-touch-icon.png`,
  `site.webmanifest`, `web-app-manifest-192x192.png`, `web-app-manifest-512x512.png`,
  `social-1200.png`.
- `src/assets/brand/`: `logo.svg`, `logo-reverse.svg`, `logo-icon.svg`, `logo-icon-reverse.svg`.
- `src/assets/icons/`: `site-audit.svg`, `geo-scanner.svg`, `schema-validator.svg`,
  `core-web-vitals.svg`, `reports.svg`.

The landing hero shows `logo-icon.svg` in the light theme and `logo-icon-reverse.svg` in the dark
theme.

Do not recolor, distort, or rotate the logo. Use the `-reverse` logo on dark surfaces.
