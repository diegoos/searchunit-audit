---
title: How it works
description:
  Understand what SearchUnit CLI fetches for one audited page, how it parses static HTML for SEO and
  GEO, and which context URLs it records as evidence.
head:
  - tag: title
    content: How SearchUnit CLI Audits Static HTML | SearchUnit
sidebar:
  order: 1
---

You pass a command and a URL. SearchUnit parses the flags and loads `.searchunit.yaml`, except for
`config`, `--help`, and `--version`. It fetches the page, reads the HTML as static markup,
calculates the scores, and prints the report on stdout.

The scores never depend on page JavaScript. JavaScript runs only in the optional Chrome render,
which adds findings.

## Targets

A public target is an `http` or `https` URL. On a public URL, `http` and `https` stay on ports 80
and 443.

A local target is `localhost`, `*.localhost`, any address in `127.0.0.0/8`, or `::1`, on any port.
See [Local dev server](/guides/local-dev-server/).

## What it fetches

For `audit`, `geo-check`, and `seo-check` on a public URL, SearchUnit fetches:

- The page you pass.
- `/robots.txt`.
- Up to 5 root sitemaps. It reads the robots.txt `Sitemap:` lines first, then sitemap links in the
  HTML, and otherwise `/sitemap.xml`. It follows index children and nested indexes, up to 25 sitemap
  files in total.
- `llms.txt` and `llms-full.txt`.
- The page again with a mobile user agent. It compares the two versions.
- On `audit` only: a status-only request to the first 25 same-site links on the page. SearchUnit
  counts outbound links and never requests them.
- The Chrome UX Report (CrUX), when a key is set. Only `audit`, `geo-check`, and `seo-check` send
  the key. See [Chrome UX Report](/guides/chrome-ux-report/).

The audit stays on the page you pass. The other URLs are evidence for that page. For example, the
sitemap shows whether the page is listed, and robots.txt shows whether it is blocked.

Narrower check commands fetch only the target page or file they inspect. `google-profile` makes no
requests. `gsc` calls the Google Search Console API.

## Body cap

The default body cap is 2 MiB. You can set it with `--max-bytes` or `max_body_bytes`, from 1 KiB to
32 MiB. A body over the cap is an error. SearchUnit never returns a truncated document.

HTML over 2 MiB triggers the `oversized_html` blocker only when you raise the cap and fetch the full
page. Even then, it triggers only if the canonical, meta robots, JSON-LD, or main content falls past
the 2 MiB cut. Googlebot indexes only the first 2 MiB of the response, headers included, so
SearchUnit cuts the body at 2 MiB minus the header bytes.

`robots.txt` feeds the score. SearchUnit reports `llms.txt` as a finding, and it does not change the
score. A missing file does not stop the page fetch.

## Page kind and site type

Page kind and site type come from schema.org types, `og:type`, and content signals. The page kind is
`home` only when the path is `/` with no query string and no more specific kind (`product`,
`article`, `profile`, or `listing`) matches first. SearchUnit also classifies a non-root page with a
listing pattern (`listingPattern`) as `listing`. When those signals do not identify the page, the
report shows `Undefined`.
