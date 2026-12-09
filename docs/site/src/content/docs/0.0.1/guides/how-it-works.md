---
title: How it works
description: What SearchUnit fetches for one page, how it reads the HTML, and
  which URLs it adds as evidence.
sidebar:
  order: 1
slug: 0.0.1/guides/how-it-works
---

You pass a command and a URL. SearchUnit parses the flags and loads `.searchunit.yaml`, except for
`config`, `--help`, and `--version`. It fetches the page, reads the HTML as static markup,
calculates the scores, and prints the report on stdout.

The scores never depend on page JavaScript. JavaScript runs only in the optional Chrome render,
which adds findings.

## Targets

A public target is an `http` or `https` URL. On a public URL, `http` and `https` stay on ports 80
and 443.

A local target is `localhost`, `*.localhost`, any address in `127.0.0.0/8` (such as `127.0.0.1`), or
`::1`, on any port. See [Local dev server](/0.0.1/guides/local-dev-server/).

## What it fetches

On a public URL, SearchUnit fetches:

* The page you pass.
* `/robots.txt`.
* Up to 5 root sitemaps. It reads robots `Sitemap:` lines first, then sitemap links in the HTML, and
  otherwise `/sitemap.xml`. It follows index children and nested indexes, up to 25 sitemap files in
  total.
* `llms.txt` and `llms-full.txt`.
* The page again with a mobile user agent. It compares the two versions.
* On `audit` only: a status-only request to the first 25 same-site links on the page. Outbound links
  are counted, never requested.
* The Chrome UX Report (CrUX), when a key is set. See [Chrome UX Report](/0.0.1/guides/chrome-ux-report/).

The audit stays on the page you pass. The other URLs are evidence for that page. For example, the
sitemap shows whether the page is listed, and robots.txt shows whether it is blocked.

## Body cap

The default body cap is 2 MiB. Set it with `--max-bytes` or `max_body_bytes`, from 1 KiB to 32 MiB.
A body over the cap is an error. SearchUnit never returns a truncated document.

HTML over 2 MiB is a finding (`oversized_html`) only when you raise the cap and fetch the full page.
Googlebot indexes only the first 2 MiB of uncompressed HTML.

`robots.txt` and `llms.txt` are scored when they are present. A missing file does not stop the page
fetch.

## Page kind and site type

Page kind and site type come from schema.org types and `og:type`. The page kind is `home` only when
the path is `/`. When those signals do not identify the page, the report shows `Undefined`.
