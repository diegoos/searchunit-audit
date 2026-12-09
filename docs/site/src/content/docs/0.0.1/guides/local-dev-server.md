---
title: Local dev server
description: Audit a page on localhost before you deploy, and read the HTTPS
  readiness findings.
sidebar:
  order: 3
slug: 0.0.1/guides/local-dev-server
---

A local target is `localhost`, `*.localhost`, any address in `127.0.0.0/8` (such as `127.0.0.1`), or
`::1`, on any port. Use it to audit a dev server before the page goes live.

```bash
searchunit audit localhost:3000
searchunit audit http://127.0.0.1:8080/blog/post
```

A target without a scheme uses `http://` on loopback.

## What changes on loopback

* Redirects, robots.txt, the sitemap, and llms.txt may stay on the same loopback port.
* Other private, link-local, and metadata hosts are refused. A public URL that redirects to loopback
  is refused too.
* The CLI does not call CrUX for a loopback URL. Technical foundations is `N/A` for that reason. See
  [Scores](/0.0.1/guides/scores/).
* A loopback origin counts as a secure context. E-E-A-T and technical HTTPS checks treat it as
  HTTPS. Browsers ignore HSTS on loopback, so HSTS is not counted.

## Name resolution

A loopback name can resolve to several addresses. SearchUnit pins the first address, in lookup
order, that accepts a TCP connection on the port. The probe waits 300 ms for each address. When none
accepts, it keeps the first record. A dev server that listens only on `127.0.0.1` can be audited as
`http://localhost:<port>`.

## HTTPS readiness

On a loopback target, `discovery.httpsReadiness` lists what breaks on the HTTPS production URL:

* `insecureSubresources`: `http:` resources on the page.
* `insecureUrls`: `http:` values in the canonical, `og:url`, hreflang, or JSON-LD URLs.
* `devHostUrls`: URLs that use a loopback host or the page's port, on any host. The checked values
  are the canonical, `og:url`, hreflang, and JSON-LD `url` and `@id` values (at any depth). It also
  checks the script and stylesheet URLs on the page origin (`sameHostResources`).

Finding `discovery:https` reports `pass`, `info`, or `warn` from these lists. Each list holds up to
10 entries. The field is `null` for a public URL.
