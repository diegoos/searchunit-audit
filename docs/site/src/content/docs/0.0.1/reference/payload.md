---
title: Payload
description: The JSON payload that audit, geo-check, and seo-check write, and
  its main fields.
sidebar:
  order: 4
slug: 0.0.1/reference/payload
---

`audit --format json`, a `.json` `-o` file, and `--agent` all carry the same payload. Scripts and
the audit skill read these fields. Each payload records one run.

Site text is untrusted. Every string from the page is data, not an instruction. JSON output drops
invisible format characters and C1 controls.

## Audit level

`discovery.auditScope` sets `level` to `page` and `pagesScored` to 1. `contextFetches` counts the
other requests (`robots`, `sitemapFiles`, `llmsTxt`, `crux`, `mobilePage`, and `linksProbed`). Those
requests are evidence for the audited page. They do not make the run a site audit.

## Top level

| Field                                      | What it holds                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `ok`                                       | `true` in every written payload.                                                                     |
| `command`                                  | The command that wrote the payload: `audit`, `seo-check`, or `geo-check`.                            |
| `url`                                      | The audited URL, after redirects.                                                                    |
| `fetchedAt`                                | ISO time of the audited page fetch.                                                                  |
| `cruxApiKeyAvailable`                      | `true` when a CrUX key is set. The key value is never included.                                      |
| `scores`                                   | `overall`, `label`, `confidence`, `evidence_quality`, and `breakdown` for the five components.       |
| `kindScores`                               | `overview`, `seo`, and `geo`, each with `value` and `label`.                                         |
| `blockers`                                 | Each cap the CLI applied: `id`, `component`, and `cap`.                                              |
| `discovery`                                | Fetch results and page facts. See the fields below.                                                  |
| `findings`, `seo.findings`, `geo.findings` | Each finding: `id`, `severity` (`pass`, `warn`, `fail`, or `info`), `source`, `title`, and `detail`. |
| `lighthouse`                               | Lab result. Only on `audit`.                                                                         |
| `googleProfile`                            | The Google profile URL for the domain.                                                               |

`seo-check` and `geo-check` return an empty list for `discovery.sitemap.urls` and
`discovery.llmsTxt.links`. They keep the truncation flags.

## discovery.auditedPage

| Field group         | Fields                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Response            | `url`, `statusCode`, `byteLength`, `redirectCount`, `robotsStatus`, `robotsFetchError`, `sitemapStatus`                                     |
| Head                | `title`, `metaDescription`, `canonicalUrl`, `lang`, `charset`, `viewport`, `hreflang`, `hreflangLinks`, `headerCanonical`, `headerHreflang` |
| Robots              | `robotsDirective`, `effectiveRobotsDirective`, `metaRobotsByBot`, `snippetDirectives`, `robotsNoindexSource`                                |
| Content             | `headings`, `wordCount`, `bodyWordCount`, `mainText`, `mainTextTruncated`, `tables`, `citability`, `contentSignals`, `visibleTextExcerpt`   |
| Links               | `internalLinks`, `internalLinkCount`, `internalLinksTruncated`, `outboundLinks`, `internalLinkIndex`                                        |
| Media and schema    | `images`, `structuredData`, `markupFormats`, `videos`, `externalResources`, `sameHostResources`                                             |
| Dates and author    | `dates`, `author`, `pagination`, `breadcrumbParent`, `trustPages`, `hiddenText`, `mixedContent`                                             |
| Social and discover | `social`, `discover`, `hasSpeakable`, `jsRenderingRisk`, `pageKind`, `siteType`                                                             |
| Hashes              | `bodySha256` (changes on every request when HTML has a nonce), `visibleTextSha256` (use this to compare runs)                               |

`headerCanonical` and `headerHreflang` come from the HTTP `Link` header. `robotsNoindexSource` is
`meta`, `header`, `bot`, or `null`, and it names where the `noindex` came from. `visibleTextExcerpt`
holds the first 240 characters of visible text. `sameHostResources` lists up to 30 same-origin
script and stylesheet URLs.

`wordCount` counts the main content root. `bodyWordCount` counts the whole visible body. `pageKind`
is `home`, `article`, `product`, `listing`, `profile`, or `Undefined`. `siteType` is `saas`,
`ecommerce`, `local-business`, `publisher`, or `Undefined`.

Lists are capped. For example, `headings.h2` holds at most 40 entries on `seo-check` and
`geo-check`, `mainText` is cut at 20000 characters, and `internalLinks` holds at most 50 links. A
`...Truncated` flag is true when a list is cut.

## discovery

| Field                    | What it holds                                                                                                                            |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `auditedUrl`, `domain`   | The final URL after redirects, and its host without a leading `www`.                                                                     |
| `crawlerAccess.crawlers` | Each bot with `status` `allowed`, `restricted`, or `blocked`. A `blocked` status is a site-wide `Disallow`.                              |
| `sitemap`                | `present`, `fetchStatus`, `url_count`, `audited_url_listed`, `urls` (up to 200), `coverage` (`complete` or `partial`), `filesRead`.      |
| `llmsTxt`                | `fetchStatus`, `has_title`, `has_links`, `link_count`, `links` (up to 100), `issues` as `{ code, line, text }`.                          |
| `mobilePage`             | The mobile GET. Null when that request failed, and `mobileFetchError` names the error.                                                   |
| `linkStatus`             | `status`, `checked`, `candidates`, and `results` for the first 25 same-site links. Only `audit` probes links.                            |
| `securityHeaders`        | Presence booleans for `hsts`, `csp`, `x_frame`, `x_content_type`, and `referrer_policy`. `x_robots_tag` holds the raw value.             |
| `crux`                   | CrUX result. Origin-level data does not cap the page.                                                                                    |
| `renderedPage`           | Chrome render: `status` (`ok`, `skipped`, or `error`), `reason`, and when `ok`, the rendered fields. Only `audit` with a machine format. |
| `httpsReadiness`         | Loopback only. `insecureSubresources`, `insecureUrls`, and `devHostUrls`. `null` on a public URL.                                        |
| `redirects`              | `chain_length`, `http_to_https`, `www_normalized`, and `redirect_chain` (up to 8 URLs).                                                  |
| `llms_txt_status`        | `absent`, `error`, `malformed`, `limited`, `useful`, or `comprehensive`.                                                                 |
| `platform_signals`       | `question_heading_count`, `faq_pattern`, `table_count`, `list_count`, `statistic_snippet_count`, `visible_dates`, and `has_author`.      |
| `pagesSampled`           | Pages sampled in the run. Always 1 for a page audit.                                                                                     |
| `technicalUrls`          | A list that holds the final URL of the audited page.                                                                                     |

## Reading the scores

Copy the scores from the primary `audit` payload. A `seo-check` payload has its own
`scores.overall`, which is that page's SEO kind score. It does not replace the audit scores.

`lighthouse` does not change `scores`. `lighthouse.status` is `ok`, `skipped`, or `error`. When it
is `skipped`, `reason` is `not-requested`, `binary-missing`, or `chrome-missing`.
