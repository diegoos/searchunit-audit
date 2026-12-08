---
title: Chrome UX Report
description: Add a CrUX API key to include field Core Web Vitals in the technical foundations score.
sidebar:
  order: 6
---

The Chrome UX Report (CrUX) gives field data from real Chrome users. The key is optional. Set it in
the environment, or save it in your home config.

```bash
export CRUX_API_KEY=YOUR_KEY

# or, once, in $HOME/.searchunit.yaml
searchunit config set -g crux_api_key YOUR_KEY
```

`CRUX_API_KEY` overrides `crux_api_key`. The CLI does not print the key. The `audit`, `geo-check`,
and `seo-check` reports, and the JSON of the check commands (for example `meta-check` and
`schema-check`), include `cruxApiKeyAvailable`, which is `true` when a key is set.

## What the key changes

`audit`, `geo-check`, and `seo-check` send the key to the CrUX API. No other command sends it. The
technical foundations score then includes field data for:

- Largest Contentful Paint (LCP)
- Interaction to Next Paint (INP)
- Cumulative Layout Shift (CLS)

Those three metrics make up a quarter of that component, when Google returns a rating. A `poor` LCP
or INP caps the component at 50 (`poor_core_web_vitals`), but only when the record is for the
audited URL. A `poor` CLS lowers the score but does not cap it. Origin-level data (the whole site)
feeds the score and never caps it. Field data changes over time, so the same URL can score
differently on a later run.

## Without field data

Field data is missing when there is no key, when the URL is a loopback URL, or when CrUX has no
record for the URL or its origin. Then technical foundations moves the Core Web Vitals weight to its
other parts, and its evidence is `mixed`. Core Web Vitals is a risk estimate, not a measurement.

`schema-check`, `robots-check`, `meta-check`, `llms-txt-check`, `security-headers`, and
`google-profile` do not call CrUX. Their scores ignore the key.
