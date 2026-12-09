---
title: CI and --fail-on
description: Use --fail-on to make a SearchUnit check exit 1 in a script or a CI job.
sidebar:
  order: 7
slug: 0.0.1/guides/ci-and-fail-on
---

`--fail-on` makes the command exit 1 when a check fails at or below the threshold. Use `fail` to
stop on failures, or `warn` to stop on warnings too.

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

## Example GitHub Actions step

```yaml
- name: Check the page for SEO and GEO failures
  run: npx --yes @searchunit/cli audit https://example.com --fail-on fail --silent
```

Use `--silent` in CI to keep progress lines out of the log.

## Find which check failed

The exit code says that a check failed. The report says which check and why. Save the report with
`-o`, for example `-o ./reports/audit.json`, and read the `findings` list in it.
