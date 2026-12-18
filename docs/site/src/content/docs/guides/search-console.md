---
title: Search Console
description:
  Read Google Search Console inspection and performance data for one URL with the gsc command, using
  either a service account JSON file or an access token.
head:
  - tag: title
    content: Google Search Console (gsc) Guide | SearchUnit CLI
sidebar:
  order: 5
---

`gsc` reads Google Search Console for one URL through the
[googleapis](https://www.npmjs.com/package/googleapis) client. It prints the data for that URL.
`audit` never calls Search Console.

```bash
searchunit gsc check
searchunit gsc https://example.com
searchunit gsc pages https://example.com
searchunit gsc query-pages https://example.com
searchunit gsc inspect https://example.com
```

A URL with no subcommand runs every read except `check` and `inspect`. A subcommand runs one read.
See [Commands](/reference/commands/#gsc) for the full list.

Each URL after the target is a sampled URL:

```bash
searchunit gsc page-queries https://example.com https://example.com/blog/post
```

SearchUnit keeps the sampled URLs on the target host, and a leading `www` does not count. It drops
other hosts, refused URLs, and duplicates. The list holds at most 9 URLs, including the target.
`sampled-pages`, `page-queries`, and `inspect` read each sampled URL. The full read (`gsc URL`) runs
`sampled-pages` and `page-queries` for them too.

The command skips and exits 0 when the credential is missing or when no property matches the URL. It
also skips when the token has a scope outside the allowed set. SearchUnit refuses a private,
link-local, or non-http URL.

## Date window

The default window is 28 finalized days in Pacific Time, and it ends three days ago. `--init-date`
and `--end-date` take `YYYY-MM-DD`. One date fills the other side with 30 days. Both dates form the
window. `sitemaps` and `inspect` ignore the window.

```bash
searchunit gsc pages https://example.com --init-date=2026-01-01
```

## Service account (recommended)

1. Create a Google Cloud project. Enable the Google Search Console API.
2. Create a service account. Download its JSON key.
3. In Search Console, open the property. Go to Settings, then Users and permissions. Add the key's
   `client_email`.
4. Point SearchUnit at the file.

```bash
# Environment variable
export GSC_CREDENTIALS=/path/to/credentials.json

# Global config (writes $HOME/.searchunit.yaml)
searchunit config set -g gsc_credentials /path/to/credentials.json
searchunit gsc check
```

SearchUnit passes the file to `googleapis`, which requests only
`https://www.googleapis.com/auth/webmasters.readonly`. SearchUnit uses
`GOOGLE_APPLICATION_CREDENTIALS` when the file has `"type": "service_account"`. SearchUnit never
prints the private key.

SearchUnit sends the service account `project_id` as `x-goog-user-project` unless you set a quota
project.

## OAuth access token

An access token lasts about one hour.

Get one from `gcloud`:

```bash
gcloud auth application-default login --scopes="openid,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform"
gcloud auth application-default set-quota-project PROJECT_ID
gcloud auth application-default print-access-token
```

Set the token and the quota project:

```bash
# Environment variables
export GSC_ACCESS_TOKEN=TOKEN
export GSC_QUOTA_PROJECT=PROJECT_ID

# Global config
searchunit config set -g gsc_access_token TOKEN
searchunit config set -g gsc_quota_project PROJECT_ID
```

Allowed scopes are `openid`, `email`, `profile`, `https://www.googleapis.com/auth/userinfo.email`,
`https://www.googleapis.com/auth/userinfo.profile`,
`https://www.googleapis.com/auth/cloud-platform`, and
`https://www.googleapis.com/auth/webmasters.readonly`.

A token from `gcloud auth application-default print-access-token` has no quota project, so Search
Console returns HTTP 403. You must set `GSC_QUOTA_PROJECT`, `gsc_quota_project`, or
`GOOGLE_CLOUD_QUOTA_PROJECT`. When those are unset, SearchUnit reads `quota_project_id` from
Application Default Credentials. The account needs permission to use the project
(`roles/serviceusage.serviceUsageConsumer`).

An access token overrides the credentials file.

## Where to keep secrets

`gsc_access_token`, `gsc_quota_project`, `gsc_credentials`, and `crux_api_key` are home-only keys. A
project `.searchunit.yaml` cannot set them.

Keep the token and the JSON key out of the repository.
