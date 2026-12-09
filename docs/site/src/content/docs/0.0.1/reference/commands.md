---
title: Commands
description: Every SearchUnit CLI command, its alias, and what it prints.
sidebar:
  order: 1
slug: 0.0.1/reference/commands
---

Run `searchunit <command> <target>`. Each alias runs the same command.

| Command            | What it does                                                                                           | Alias                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| `audit`            | Overall scores, kind scores, `seo-check`, `geo-check`, every tool finding, and the Google Profile URL. |                                        |
| `geo-check`        | GEO kind score and GEO findings (citability, crawlers, llms.txt).                                      | `ai-visibility`, `ai-visibility-check` |
| `seo-check`        | SEO kind score and deterministic technical, on-page, schema, and Discover findings.                    |                                        |
| `schema-check`     | JSON-LD on the page.                                                                                   | `schema-markup-check`                  |
| `robots-check`     | `robots.txt` and AI crawler access.                                                                    | `robots-txt-validator`                 |
| `meta-check`       | Title, description, canonical, Open Graph.                                                             | `meta-tags-test`                       |
| `llms-txt-check`   | `llms.txt` and `llms-full.txt`.                                                                        | `llms-txt-validator`                   |
| `security-headers` | HTTP security headers.                                                                                 | `security-headers-scan`                |
| `google-profile`   | Google profile URL for the domain. Does not fetch.                                                     | `google-profile-finder`                |
| `gsc`              | Read-only Search Console data for one URL. See [below](#gsc).                                          | `search-console`                       |
| `config`           | Get, set, or remove keys in `.searchunit.yaml`. Does not write report files.                           |                                        |

```bash
searchunit audit https://example.com
searchunit audit http://localhost:3000
searchunit audit https://example.com --format=json
searchunit audit https://example.com --agent
searchunit audit https://example.com -o ./reports/audit.md
searchunit schema-check https://example.com -o ./schema.json
searchunit google-profile example.com
```

## audit

`audit` fetches the page, scores the five components, and prints the kind scores, `seo-check`,
`geo-check`, every tool finding, and the Google Profile URL. It is the only command that runs the
optional Chrome render and the Lighthouse lab, and only with `--agent`, `--format json`, or a
`.json` `-o`. It also probes the status of the first 25 same-site links.

Every run is a page audit. The report title is `Page Audit`. A host target scores its homepage.

## geo-check

Prints the GEO kind score and the GEO findings. Alias: `ai-visibility`.

## seo-check

Prints the SEO kind score and the SEO findings.

## schema-check, robots-check, meta-check, llms-txt-check, security-headers

Each command fetches the page or its related files and prints the analyzer result. None of them
calls CrUX.

## google-profile

Builds the Google profile URL for the domain you pass. It does not fetch anything. Alias:
`google-profile-finder`.

## gsc

`gsc` reads Search Console for one URL. A URL alone runs every read except `check` and `inspect`. A
subcommand runs one read.

| Subcommand          | What it reads                                                                |
| ------------------- | ---------------------------------------------------------------------------- |
| `check`             | Whether the credential can be used. No URL.                                  |
| `queries`           | Up to 10 queries.                                                            |
| `pages`             | Up to 25 pages.                                                              |
| `query-pages`       | Up to 50 query and page pairs.                                               |
| `page-queries`      | Up to 10 queries for each sampled URL.                                       |
| `sampled-pages`     | Totals for each sampled URL.                                                 |
| `search-appearance` | Up to 25 search appearance values.                                           |
| `discover`          | Up to 5 Discover pages.                                                      |
| `google-news`       | Up to 5 Google News pages.                                                   |
| `sitemaps`          | Sitemaps submitted in Search Console.                                        |
| `inspect`           | Indexed version of each sampled URL. This read does not publish URL updates. |

```bash
searchunit gsc check
searchunit gsc pages https://example.com
searchunit gsc query-pages https://example.com
searchunit gsc page-queries https://example.com https://example.com/pricing
searchunit gsc inspect https://example.com
```

Extra URLs after the target are sampled URLs. Each sampled URL must be on the target host. A leading
`www.` does not count. SearchUnit drops duplicates and URLs it refuses, such as private or non-http
URLs. The sample holds at most 9 URLs, including the target.

`sampled-pages`, `page-queries`, and `inspect` read each sampled URL. A URL alone also runs
`sampled-pages` and `page-queries`. The other reads do not use the sample. Performance results list
the sample in `urls`.

See [Search Console](/0.0.1/guides/search-console/) for the credentials and the date window.

## config

Reads and writes `.searchunit.yaml`. See [Config](/0.0.1/reference/config/).

```bash
searchunit config
searchunit config set output json
searchunit config set -g crux_api_key YOUR_KEY
```
