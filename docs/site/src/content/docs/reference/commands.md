---
title: Commands
description:
  Complete reference of every SearchUnit CLI command, alias, required argument, and output format
  for auditing pages, crawlers, schemas, and Search Console.
head:
  - tag: title
    content: CLI Commands and Aliases Reference | SearchUnit CLI
sidebar:
  order: 1
---

The syntax is `searchunit <command> <target>`. Each alias runs the same command.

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
| `google-profile`   | Google profile URL for the domain. It does not fetch the page.                                         | `google-profile-finder`                |
| `gsc`              | Read-only Search Console data for one URL. See [the gsc section](#gsc).                                | `search-console`                       |
| `config`           | Get, set, or remove keys in `.searchunit.yaml`. It does not write report files.                        |                                        |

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

`geo-check` prints the GEO kind score and the GEO findings. Aliases: `ai-visibility`,
`ai-visibility-check`.

## seo-check

`seo-check` prints the SEO kind score and the SEO findings.

## schema-check, robots-check, meta-check, llms-txt-check, security-headers

Each command fetches the page or its related files and prints the analyzer result. None of them
calls CrUX.

## google-profile

`google-profile` builds the Google profile URL for the domain you pass. It does not fetch anything.
Alias: `google-profile-finder`.

## gsc

`gsc` reads Search Console for one URL. A URL alone runs every read except `check` and `inspect`. A
subcommand runs one read.

| Subcommand          | What it reads                                                        |
| ------------------- | -------------------------------------------------------------------- |
| `check`             | Whether the CLI can use the credential. It takes no URL.             |
| `queries`           | Up to 10 queries.                                                    |
| `pages`             | Up to 25 pages.                                                      |
| `query-pages`       | Up to 50 query and page pairs.                                       |
| `page-queries`      | Up to 10 queries for each sampled URL.                               |
| `sampled-pages`     | Totals for each sampled URL.                                         |
| `search-appearance` | Up to 25 search appearance values.                                   |
| `discover`          | Up to 5 Discover pages.                                              |
| `google-news`       | Up to 5 Google News pages.                                           |
| `sitemaps`          | Sitemaps submitted in Search Console.                                |
| `inspect`           | Indexed version of each URL. This read does not publish URL updates. |

```bash
searchunit gsc check
searchunit gsc pages https://example.com
searchunit gsc query-pages https://example.com
searchunit gsc inspect https://example.com
```

Each URL after the target is a sampled URL. SearchUnit keeps the sampled URLs on the target host,
and a leading `www` does not count. It drops other hosts, refused URLs, and duplicates. The list
holds at most 9 URLs, including the target. `sampled-pages`, `page-queries`, and `inspect` read each
sampled URL. The full read (`gsc URL`) runs `sampled-pages` and `page-queries` for them too.

See [Search Console](/guides/search-console/) for the credentials and the date window.

## config

`config` reads and writes `.searchunit.yaml`. See [Config](/reference/config/).

```bash
searchunit config
searchunit config set output json
searchunit config set -g crux_api_key YOUR_KEY
```
