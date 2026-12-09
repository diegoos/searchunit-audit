# SearchUnit docs site

This folder holds the documentation site for the SearchUnit CLI, built with Starlight. It is a
separate Bun package. The CLI never imports it, and the npm package does not ship it.

English is the root locale. Brazilian Portuguese is under `/pt-br/`. The root pages are the latest
stable version, `v0.0.2`. The `Next` version (`/next/`) holds the unreleased docs. The default URL
never shows `Next`.

The site deploys to Cloudflare Workers Static Assets (`wrangler.jsonc`). `astro.config.mjs` sets
`site` to `https://docs.searchunit.io`. Starlight Page Actions builds its AI and share links from
`site`.

When you change the deploy host, update `site` in `astro.config.mjs`.

## Run

From the repository root:

```bash
bun run docs:dev
bun run docs:build
```

Or from this folder:

```bash
bun install
bun run dev         # http://localhost:4321
bun run build       # static output in dist/
bun run preview     # serve dist/
bun run preview:cf  # preview dist/ with Wrangler
bun run deploy      # deploy dist/ to Cloudflare Workers
bun run check       # astro check
```

## Deploy

`.github/workflows/ci-site.yml` runs `check` and `build`, then deploys `dist/` to Cloudflare Workers
on pushes to `main`.

Configure these GitHub repository secrets before the first CI deploy:

- `CLOUDFLARE_API_TOKEN` with the **Edit Cloudflare Workers** permission
- `CLOUDFLARE_ACCOUNT_ID` for the target Cloudflare account

Bind `docs.searchunit.io` as a Custom Domain on the `searchunit-docs` Worker in the Cloudflare
dashboard.

## Layout

- `src/content/docs/` holds the English pages of the stable version. `src/content/docs/pt-br/`
  stores the pt-BR pages.
- `src/content/docs/next/` and `src/content/docs/pt-br/next/` contain the unreleased pages.
  `src/content/versions/next.json` defines their sidebar.
- `src/content/i18n/pt-BR.json` provides the UI strings for the version plugin.
- `src/styles/theme.css` defines the color and font tokens for the SearchUnit docs theme.
- `src/components/ProductIcon.astro` renders the product icons inline on the landing page.

## Release a version

Do these steps in the same commit as the `package.json` version bump in the CLI.

1. Archive the stable version. Add `{ slug: 'X.Y.Z', label: 'vX.Y.Z' }` to `versions` in
   `astro.config.mjs`. Run `bun run dev` once. The plugin copies the root pages to
   `src/content/docs/X.Y.Z/` and `src/content/docs/pt-br/X.Y.Z/`.
2. Promote `next`. Delete the root pages that step 1 archived, except `404.md`. Move `next/` and
   `pt-br/next/` up one level. Change `/next/` links to `/` links. Remove one `../` from relative
   imports. Sync both `changelog.md` pages with the renamed `CHANGELOG.md` section.
3. Set `current: { label: 'vX.Y.Z' }`. Remove `next` from `versions`. Delete
   `src/content/versions/next.json`. Replace the `/next/` redirects with
   `'/X.Y.Z/': '/X.Y.Z/about/'` and `'/pt-br/X.Y.Z/': '/pt-br/X.Y.Z/about/'`.

`next` exists while unreleased changes exist. The first user-visible change after a release creates
it.

To create `next`:

1. Copy the root pages (except `404.md`) to `next/` and `pt-br/next/`.
2. Change root links to `/next/` links.
3. Add `{ slug: 'next', label: 'Next' }` to `versions`.
4. Add the `/next/` redirects.
5. Copy the root sidebar to `src/content/versions/next.json`.

## Brand assets

`public/`, `src/assets/brand/`, and `src/assets/icons/` contain the official favicons, social card,
logos, and product icons.

If you resync these files from official brand assets, keep their file names intact:

- `public/`: `favicon.svg`, `favicon.ico`, `favicon-96x96.png`, `apple-touch-icon.png`,
  `site.webmanifest`, `web-app-manifest-192x192.png`, `web-app-manifest-512x512.png`,
  `social-1200.png`.
- `src/assets/brand/`: `logo.svg`, `logo-reverse.svg`, `logo-icon.svg`, `logo-icon-reverse.svg`.
- `src/assets/icons/`: `site-audit.svg`, `geo-scanner.svg`, `schema-validator.svg`,
  `core-web-vitals.svg`, `reports.svg`.

The landing hero shows `logo-icon.svg` in the light theme and `logo-icon-reverse.svg` in the dark
theme.

Do not recolor, distort, or rotate the logo. Use the `-reverse` logo on dark surfaces.
