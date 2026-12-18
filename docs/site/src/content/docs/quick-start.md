---
title: Quick start
description:
  Run your first SEO and GEO page audit on a public URL or a localhost dev server, read the scores
  and findings, and save a JSON or Markdown report.
head:
  - tag: title
    content: 'Quick Start Guide: Run Your First Audit | SearchUnit'
---

## Audit a public URL

```bash
npx @searchunit/cli audit https://example.com
```

The report prints on stdout. Progress and `Wrote ...` lines go to stderr.

Add `--silent` to hide those lines.

## Audit a dev server

```bash
npx @searchunit/cli audit http://localhost:3000
```

A localhost target uses `http://` when you omit the scheme. See
[Local dev server](/guides/local-dev-server/).

## Choose an output

```bash
npx @searchunit/cli audit https://example.com --format=json
npx @searchunit/cli audit https://example.com --format=markdown
npx @searchunit/cli audit https://example.com --agent
```

- `--format` sets the stdout format: `table`, `json`, `html`, or `markdown`.
- `--agent` prints plain markdown of the audit data on stdout. It overrides `--format` on stdout.

## Save a report

```bash
npx @searchunit/cli audit https://example.com -o ./reports/audit.md
npx @searchunit/cli audit https://example.com -o ./reports/audit.json
```

`-o` writes a file. The extension picks the file body: `.json` or `.md`. Stdout still follows
`--format`.

## Check for failures in a script

```bash
npx @searchunit/cli audit https://example.com --fail-on fail
```

The command exits 1 when a critical blocker or a `discovery` finding fails. See
[CI and `--fail-on`](/guides/ci-and-fail-on/).

## Next steps

- [How it works](/guides/how-it-works/) explains which URLs the CLI fetches.
- [Scores](/guides/scores/) explains the five components and the kind scores.
- [Commands](/reference/commands/) lists every command.
