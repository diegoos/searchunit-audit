---
title: Scores
description: How the overall score, the five components, the kind scores,
  blockers, and findings work.
sidebar:
  order: 2
slug: 0.0.1/guides/scores
---

The overall score is a weighted average of five components. Each component runs from 0 to 100.

| Component                  | Weight | What it reads                                                                                                  |
| -------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- |
| AI citability & visibility | 31.25% | Answer blocks, self-contained passages, structure, statistics.                                                 |
| Content quality            | 25%    | Author, dates and freshness, main content word count, editorial signals, image alt text.                       |
| Technical foundations      | 18.75% | Status, robots.txt, sitemap, indexability, HTTPS and security headers, viewport, field Core Web Vitals (CrUX). |
| Structured data            | 12.5%  | Schema types expected for the page kind, required properties, entity graph.                                    |
| Platform optimization      | 12.5%  | AI crawler access, llms.txt, answer formats, entity signals.                                                   |

The report uses other names for two components. `AI citability & visibility` appears as
`AI citability`, and `Content quality` appears as `Content quality (E-E-A-T)`.

A component without evidence is `N/A`. It stays out of the average.

## Kind scores

The report also shows three kind scores:

* `overview` uses all five components.
* `seo` uses content quality, technical foundations, and structured data.
* `geo` uses AI citability and platform optimization.

`geo-check` prints the GEO kind score. `seo-check` prints the SEO kind score.

## Blockers

A blocker caps a component. For example, a page that renders only on the client
(`csr_only_rendering`) caps AI citability at 40, because AI crawlers do not run JavaScript.

| Blocker                  | Cap | Component it caps     |
| ------------------------ | --- | --------------------- |
| `noindex_or_error`       | 20  | Technical foundations |
| `no_https`               | 40  | Technical foundations |
| `poor_core_web_vitals`   | 50  | Technical foundations |
| `csr_only_rendering`     | 40  | AI citability         |
| `oversized_html`         | 60  | Technical foundations |
| `thin_content`           | 35  | Content quality       |
| `no_structured_data`     | 25  | Structured data       |
| `live_retrieval_blocked` | 30  | AI citability         |

`live_retrieval_blocked` fires only when every live retrieval bot (for example Googlebot, Bingbot,
or ClaudeBot) is `blocked`. A `restricted` bot does not count.

Without field Core Web Vitals, technical foundations is `N/A`. Its blockers still appear and still
count for `--fail-on`.

## Findings

Each finding reports a check as `pass`, `warn`, `fail`, or `info`. Each finding has an id, such as
`meta:title` or `crawlers:GPTBot`. Most findings do not change the score. The ids of `discovery:`
findings feed `--fail-on`. See [CI and `--fail-on`](/0.0.1/guides/ci-and-fail-on/).

## Confidence and evidence

`scores.confidence` and `scores.evidence_quality` describe how much evidence the run read. Field
data changes over time, so with a CrUX key the same URL can score differently on a later run.
Freshness measures the age of `dates.modified` against `fetchedAt`, not the current clock. The same
payload gives the same score.
