# SearchUnit CLI

Local SEO/GEO page-audit CLI for one public URL or a loopback dev server over static HTTP. Every run is a page audit (`discovery.auditScope.level` is `page`, `pagesScored` is `1`); all other requests are evidence (`contextFetches`).

## Runtime

- Published runtime is Node `>=22.19.0` (`npx @searchunit/cli` runs `dist/cli.js`); Bun is the dev toolchain (`mise.toml`, `bun.lock`).
- `src/` stays Node-compatible: use the `yaml` package, never `bun:*` imports.
- Tests use `bun:test` in-process with inline HTML fixtures; skip live HTTP, nock, and Playwright.

## Commands

Source of truth: `package.json` `scripts`.

- Test one file: `bun test tests/<area>.test.ts`
- Lint one file: `bunx oxlint <file>` (full: `bun run lint`)
- Format after edits: `bun run fmt` (check: `bun run fmt:check`)
- Typecheck: `bun run check`
- Skill tests: `bun run test:skill` (`bunfig.toml` scopes `bun test` to `tests/`)
- Local CLI run: `bun run src/index.ts <args>` (never test against published npm; it can lag the repo)

## Fetch

### Network & SSRF

- Page, robots, sitemap, and `llms.txt` go through `fetchPublicUrl` → `pinnedFetch` (SSRF preflight and DNS pin on every hop). Host/IP checks import `src/ip-policy.ts`; keep `ipaddr.js` as the range parser.
- CrUX POSTs through `resolvePublicHop` + `pinnedFetch` (`src/engine/crux.ts`); a missing key skips.
- Search Console uses `googleapis` in `src/gsc.ts` on `gsc` only (`audit` never calls it); a missing credential skips.
- Outbound links are counted, never requested. Only `audit` probes the first 25 same-site links (`src/engine/linkStatus.ts`).

### Loopback

- `dispatch` wraps commands in `withLocalTarget`: loopback (`localhost`, `*.localhost`, `127.0.0.0/8`, `::1`) is allowed only on the target's port; other private hosts stay refused. Scheme-less loopback uses `http://`.
- Loopback omits CrUX, counts as a secure context for E-E-A-T and technical HTTPS without counting HSTS, and sets `discovery.httpsReadiness` (`src/engine/httpsReadiness.ts`).

### Body cap

- Default 2 MiB (`max_body_bytes` / `--max-bytes`, 1 KiB–32 MiB). Over-cap responses fail with `too_large`; never return a truncated body.
- `oversized_html` fires only when the cap is raised above `DEFAULT_MAX_BODY_BYTES` and `criticalPastIndexLimit` is true. `robots.txt` is scored and `llms.txt` is finding-only; neither gates fetching.

### Chrome & Lighthouse

- Run only for `audit` with `--agent`, `--format json`, or a `.json` `-o` path (never `.md`), after `resolvePublicHop`.
- Render (`src/engine/render.ts`, `--dump-dom`) fills `discovery.renderedPage` and `discovery:render` before report build.
- Chrome dials through a pinned loopback proxy (`src/engine/pinnedChrome.ts`, `src/engine/childProcess.ts`).
- Missing binary or Chrome is `skipped` with an `install` hint and stderr `note:` (unless `--silent` or machine output); never fail the audit, change scores, or invoke `npx`.

## Scoring & CLI behavior

- Scores live only in `src/engine/scoring.ts`. Commands and renderers print scores; never compute them elsewhere.
- Freshness measures age from `fetchedAt`, never wall clock, so the same payload yields the same score.
- Scoring omits Brand Authority (the skill owns it). Without URL-level CrUX (no key, loopback, or no record), technical foundations moves CWV weight to its other parts (`evidence: 'mixed'`).
- `wordCount` reads the main content root (`src/engine/parsers/mainContent.ts`); `bodyWordCount` reads the whole body. Unidentified page kind and site type are `Undefined`.
- Page-level findings live in `src/engine/pageFindings.ts` and reuse `src/tools/<domain>` analyzers. Keep engine crawler/schema tables separate from tool catalogs.
- Payload field or cap changes (`src/engine/types.ts`) must also update `skills/searchunit-audit/references/cli-facts.md`.
- Human `audit` reports include the Crawlers block (table, html, markdown); `geo-check` emits crawlers as findings, not a second table.
- `--fail-on` on `audit`, `geo-check`, and `seo-check` gates only on critical blockers and `source === 'discovery'` findings (kind commands filter to their kind); advisory tool checks stay out. Other fetch commands use analyzer status. `google-profile`, `gsc`, and `config` ignore `--fail-on`.

## Untrusted site text

Site text reaches an AI reader; keep these defenses on any output change:

- `renderAgentMarkdown` writes a data notice, JSON-quotes every string value, and quotes non-plain keys plus `metaRobotsByBot` keys.
- `stripControls` (`INVISIBLE_FORMAT` in `src/lib/invisibleText.ts`) drops invisible format characters. The skill validator keeps its own copy; update both.
- `payloadJson` wraps JSON stdout and `.json` files and drops C1 controls.
- `content:prompt-injection` (`src/engine/promptInjection.ts`) flags text addressed to an AI reader.

## Config

- Skip YAML load for `config`, `--help`, and `--version`.
- Precedence: CLI flags / env (`CRUX_API_KEY`, `GSC_ACCESS_TOKEN`, `GSC_QUOTA_PROJECT`, `GSC_CREDENTIALS`) > cwd `.searchunit.yaml` > `$HOME/.searchunit.yaml`.
- Home-only secret keys (`crux_api_key`, `gsc_access_token`, `gsc_quota_project`, `gsc_credentials`): `config set` / `config remove` without `-g` / `--global` must reject and leave cwd YAML unchanged.
- GSC auth: access token overrides credentials file; `GOOGLE_APPLICATION_CREDENTIALS` counts only when `type === 'service_account'`.

## Conventions

- Command: `src/commands/` + `HANDLERS` in `src/cli.ts` + `CANONICAL_COMMANDS` / aliases in `src/lib/args.ts` (`gsc` lives in `src/gsc.ts` + `src/commands/gsc.ts`).
- GEO signal: `src/engine/parsers/` → snapshot types (`src/engine/types.ts`) → `src/engine/scoring.ts`.
- Tool check: `src/tools/<domain>/parse*` + `analyze*`; wire into `src/engine/findings.ts` when `audit` should emit it.
- Argv parsing lives only in `src/lib/args.ts` (`-f`/`--format` = stdout; `-o`/`--output` = `.json`/`.md` file; `--agent` = plain markdown on stdout overriding `--format`). Help lives in `src/lib/help.ts`.
- Imports: relative only; use `import type` (`verbatimModuleSyntax`); CLI-native modules include `.ts` suffixes, `src/tools/**` omit them.

## Boundaries

- `NEVER`: commit or expose `.env*`, `.searchunit.yaml`, or `dist/**`; cross-import between `src/`/`tests/` and `skills/`; edit `docs/site/public/**`, `docs/site/src/assets/brand/**`, or archived `docs/site/src/content/docs/[0-9]*/**`.
- Lockfiles: update root `bun.lock` only at repo root; update `docs/site/bun.lock` only in `docs/site/`.
- Packaging: `VERSION` reads `package.json`; keep `"private"` unset, `publishConfig.access: "public"`, and `files: ["dist"]`.
- Changelog: add every user-visible change to `CHANGELOG.md` under `## Unreleased` (`### Added`, `Changed`, `Removed`, `Fixed`, or `Security`; prefix breaking changes with `Breaking:`). Rename `## Unreleased` only in the `package.json` version-bump commit.
- Docs site: `docs/site/` is a separate Astro Starlight package (never imported by CLI or shipped in `package.json` `files`). Read `docs/site/AGENTS.md` before editing docs or releasing.

## Done when

1. `bun test` exits 0, or `bun test tests/<area>.test.ts` for a narrow change
2. `bun run check` exits 0
3. `bun run lint` exits 0
4. `bun run fmt:check` exits 0
5. Changes under `skills/`: `bun run test:skill` exits 0
6. Changes under `docs/site/`: `bun run docs:build` and `bun --cwd=docs/site run check` exit 0
