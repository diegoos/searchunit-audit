---
title: Scores
description:
  How SearchUnit CLI computes the overall score, five weighted SEO/GEO components, kind scores,
  critical blockers, confidence levels, and audit findings.
head:
  - tag: title
    content: SEO and GEO Scoring Methodology | SearchUnit CLI Docs
sidebar:
  order: 2
---

The overall score is a weighted average of five components. Each component runs from 0 to 100. The
weights follow the SearchUnit scoring methodology without Brand Authority, which needs off-site
data. The [audit skill](/guides/audit-skill/) measures that component with web search and reports an
overall with brand.

| Component                  | Weight | What it reads                                                                                                                      |
| -------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| AI citability & visibility | 31.25% | Text citability of the answer blocks (70%) and weighted AI crawler access (30%).                                                   |
| Content quality            | 25%    | Author, dates and freshness, trust pages, main content word count and statistics, editorial signals with image alt text.           |
| Technical foundations      | 18.75% | Status, redirect hops, robots.txt, sitemap, indexability, HTTPS and five security headers, viewport, field Core Web Vitals (CrUX). |
| Structured data            | 12.5%  | Schema types expected for the page kind, required properties, entity graph with resolved `@id` references, and GEO signals.        |
| Platform optimization      | 12.5%  | Answer formats, author and dates.                                                                                                  |

Each answer block scores five dimensions: a direct answer, self-containment, structure, statistics,
and uniqueness. The text citability is the mean of the blocks with 25 words or more. For crawler
access, a bot that robots.txt closes on the audited path (`blocked` or `restricted`) scores 0. When
the CLI cannot read robots.txt, AI citability uses the text score alone.

The report names the components in short form: AI citability, Content quality (E-E-A-T), Technical
foundations, Structured data, and Platform optimization.

Technical foundations scores five security headers: `hsts`, `csp`, `x_frame`, `x_content_type`, and
`referrer_policy`. `x_frame` also counts an enforcing CSP (not report-only) `frame-ancestors` that
restricts framing (`'none'`, `'self'`, or a host other than `*`, including `https://*.example.com`).
A scheme source such as `https:`, `https://*`, an empty list, `*`, or a wildcard that is not one
site (`*.com`, `*.co.uk`, `*.github.io`) does not count. When that list is present and does not
restrict, `X-Frame-Options` does not count either. On loopback, the CLI does not count `hsts`. The
CLI reports the permissions and cross-origin headers (`permissions_policy`,
`cross_origin_opener_policy`, `cross_origin_embedder_policy`, and `cross_origin_resource_policy`) as
raw values. They do not change the score.

## Score labels

The label follows the score:

- `Excellent`: 85 or more.
- `Good`: 70 to 84.
- `Moderate`: 55 to 69.
- `Below Average`: 40 to 54.
- `Needs Attention`: under 40.

## Kind scores

The report also shows three kind scores:

- `overview` uses all five components.
- `seo` uses content quality, technical foundations, and structured data.
- `geo` uses AI citability and platform optimization.

`geo-check` prints the GEO kind score. `seo-check` prints the SEO kind score.

## Blockers

A blocker caps a component. For example, a page that renders only on the client
(`csr_only_rendering`) caps technical foundations at 40, because many crawlers do not run
JavaScript. When two blockers cap the same component, the lower cap wins.

| Blocker                  | Cap | Component it caps     |
| ------------------------ | --- | --------------------- |
| `noindex_or_error`       | 20  | Technical foundations |
| `no_https`               | 40  | Technical foundations |
| `poor_core_web_vitals`   | 50  | Technical foundations |
| `csr_only_rendering`     | 40  | Technical foundations |
| `oversized_html`         | 60  | Technical foundations |
| `thin_content`           | 35  | Content quality       |
| `no_structured_data`     | 25  | Structured data       |
| `live_retrieval_blocked` | 30  | AI citability         |

`no_structured_data` does not fire when the page has Microdata or RDFa without JSON-LD. Those types
count for coverage, and the structured data score has no validation part.

`live_retrieval_blocked` fires only when robots.txt closes the audited path to every live retrieval
bot (Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, Claude-SearchBot, and PerplexityBot), so each
one is `blocked` or `restricted`. ClaudeBot is a training bot, so it is not in that set.

`noindex_or_error` also fires when robots.txt closes the audited path to Googlebot. `oversized_html`
fires only when the canonical, meta robots, JSON-LD, or main content falls past the 2 MiB cut
(`discovery.auditedPage.criticalPastIndexLimit`).

With origin-level CrUX field data only, technical foundations keeps the Core Web Vitals weight and
sets its evidence to `mixed`. Only URL-level CrUX data gives `direct` evidence. Without CrUX field
data for the URL or its origin, technical foundations moves the Core Web Vitals weight to its other
parts, and its evidence is `mixed`. Core Web Vitals is then a risk estimate, not a measurement.

## Findings

Each finding reports a check as `pass`, `warn`, `fail`, or `info`. Each finding has an id, such as
`meta:title` or `crawlers:GPTBot`. Most findings do not change the score. The ids of `discovery:`
findings feed `--fail-on`. See [CI and `--fail-on`](/guides/ci-and-fail-on/).

## Confidence and evidence

`scores.confidence` and `scores.evidence_quality` describe how much evidence the run read. Field
data changes over time, so with a CrUX key the same URL can score differently on a later run.

`scores.confidence` is sample coverage × 0.4 + data freshness × 0.3 + evidence quality × 0.3:

- Sample coverage: the share of the five components that have a score. With fewer than 10 citability
  blocks of 25 words or more, AI citability counts as half a component.
- Data freshness: 100 with CrUX field data, 50 without.
- Evidence quality: the mean over the scored components of `direct` 100, `mixed` 75, `proxy` 60,
  `lab` 50, `inferred` 40, and `insufficient` 0.

The value rounds to a whole number first. The result is `high` at 80 or more, `medium` from 60 to
79, and `low` under 60. Confidence and evidence types never change a score.

Freshness measures the age of `dates.modified` against `fetchedAt`, not the current clock. The same
payload gives the same score.
