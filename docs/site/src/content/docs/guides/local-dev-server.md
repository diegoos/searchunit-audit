---
title: Local dev server
description:
  Audit a page running on localhost before production deploy, keep private networks blocked, and
  read the HTTPS readiness findings emitted by SearchUnit CLI.
head:
  - tag: title
    content: Audit a Localhost Dev Server Safely | SearchUnit CLI
sidebar:
  order: 3
---

A local target is `localhost`, `*.localhost`, any address in `127.0.0.0/8` (such as `127.0.0.1`), or
`::1`, on any port.

Use a local target to audit a dev server before the page goes live.

```bash
searchunit audit localhost:3000
searchunit audit http://127.0.0.1:8080/blog/post
```

A target without a scheme uses `http://` on loopback.

## What changes on loopback

- Redirects, robots.txt, the sitemap, and llms.txt can stay on the same loopback port.
- SearchUnit refuses other private, link-local, and metadata hosts. It also refuses a public URL
  that redirects to loopback.
- The CLI does not call CrUX for a loopback URL, so it scores technical foundations without field
  Core Web Vitals. See [Scores](/guides/scores/).
- A loopback origin counts as a secure context. E-E-A-T and technical HTTPS checks treat it as
  HTTPS. Browsers ignore HSTS on loopback, so the CLI does not count HSTS.

## Name resolution

A loopback name can resolve to more than one address. SearchUnit pins the first address, in lookup
order, that accepts a TCP connection on the port. The probe waits 300 ms for each address. When none
accepts, it keeps the first record. You can audit a dev server that listens only on `127.0.0.1` as
`http://localhost:<port>`.

## HTTPS readiness

On a loopback target, `discovery.httpsReadiness` lists what breaks on the HTTPS production URL:

- `insecureSubresources`: `http:` resources on the page.
- `insecureUrls`: `http:` values in the canonical, `og:url`, hreflang, or JSON-LD URLs.
- `devHostUrls`: canonical, `og:url`, hreflang, and JSON-LD `url` or `@id` values that point at a
  loopback host or at the dev server's port. It also lists same-host subresources that match that
  test.

Finding `discovery:https` reports `pass`, `info`, or `warn` from these lists. Each list holds up to
10 entries. The field is `null` for a public URL.
