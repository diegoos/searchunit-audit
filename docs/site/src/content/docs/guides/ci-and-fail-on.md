---
title: CI and --fail-on
description:
  Use --fail-on in scripts and CI pipelines to exit with code 1 on critical SEO/GEO blockers or
  discovery findings across audit, geo-check, and seo-check.
head:
  - tag: title
    content: CI Integration and --fail-on Gating | SearchUnit CLI
sidebar:
  order: 7
---

`--fail-on` makes the command exit 1 when a check fails at or below the threshold.

Use `fail` to stop on failures, or `warn` to stop on warnings too.

```bash
searchunit audit https://example.com --fail-on fail --silent
searchunit seo-check https://example.com --fail-on warn --silent
```

## What counts

| Command                                                    | Counts for `--fail-on`                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------- |
| `audit`                                                    | Critical blockers and findings with `source === 'discovery'`. |
| `geo-check`, `seo-check`                                   | The blockers and `discovery` findings of that kind only.      |
| `schema-check`, `robots-check`, and the other fetch checks | The analyzer status.                                          |
| `google-profile`, `gsc`, `config`                          | Nothing. They ignore `--fail-on`.                             |

On `audit`, the advisory tool checks do not count for `--fail-on`. A missing Chrome or Lighthouse
never fails the run.

## What each kind counts

`seo-check` counts these blockers: `noindex_or_error`, `no_https`, `poor_core_web_vitals`,
`csr_only_rendering`, `oversized_html`, `thin_content`, and `no_structured_data`. It also counts
these `discovery:` findings: `page-class`, `robots`, `sitemap`, `sitemap-indexable`, `crux`,
`redirects`, `search-crawlers`, `mobile`, `render`, `render-blocking`, and `response-headers`. The
last two are only `info` or `pass`, so they never fail the run.

`geo-check` counts the `live_retrieval_blocked` blocker and the `discovery:page-class` and
`discovery:llms` findings. A missing `llms.txt` is `info`, so it does not fail the run.

robots.txt rules that close the audited path count as closed for these checks. This applies whether
the rule closes the whole site (`blocked`) or only part of it (`restricted`).

## Example GitHub Actions step

```yaml
- name: Check the page for SEO and GEO failures
  run: npx --yes @searchunit/cli audit https://example.com --fail-on fail --silent
```

Use `--silent` in CI to keep progress lines out of the log.

## Find which check failed

The exit code says that a check failed. The report says which check failed and why.

Save the report with `-o`, for example `-o ./reports/audit.json`. Read the `findings` list in that
file.
