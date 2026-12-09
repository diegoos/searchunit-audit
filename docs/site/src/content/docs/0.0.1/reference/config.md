---
title: Config
description: Keys, files, and environment variables for .searchunit.yaml and
  $HOME/.searchunit.yaml.
sidebar:
  order: 3
slug: 0.0.1/reference/config
---

Local settings live in `.searchunit.yaml` in the current directory. Global settings live in
`$HOME/.searchunit.yaml`. `searchunit config set -g` writes the global file. Without `-g`, it writes
the local file.

## Precedence

The CLI reads `$HOME/.searchunit.yaml` first, then `.searchunit.yaml` in the current directory. The
local file overlays the home file, except for the home-only keys. `output` and `max_body_bytes`
overlay from the current directory.

Flags override YAML. These environment variables set or override a key:

| Environment variable             | Key it sets                                                              |
| -------------------------------- | ------------------------------------------------------------------------ |
| `CRUX_API_KEY`                   | `crux_api_key`                                                           |
| `GSC_ACCESS_TOKEN`               | `gsc_access_token`                                                       |
| `GSC_QUOTA_PROJECT`              | `gsc_quota_project`                                                      |
| `GSC_CREDENTIALS`                | `gsc_credentials`                                                        |
| `GOOGLE_APPLICATION_CREDENTIALS` | Service account file, used only when its `type` is `service_account`     |
| `GOOGLE_CLOUD_QUOTA_PROJECT`     | None. Read as a quota project fallback when `GSC_QUOTA_PROJECT` is unset |

## Keys

Copy
[`.searchunit.yaml.example`](https://github.com/diegoos/searchunit-audit/blob/main/.searchunit.yaml.example)
to start:

```bash
cp .searchunit.yaml.example .searchunit.yaml
```

```yaml
crux_api_key: ''
gsc_access_token: ''
gsc_quota_project: ''
gsc_credentials: ''
output: table
max_body_bytes: 2mb
```

| Key                 | Default for             | Values                                                             |
| ------------------- | ----------------------- | ------------------------------------------------------------------ |
| `crux_api_key`      | Optional CrUX           | String. A missing key is not a failure.                            |
| `gsc_access_token`  | Optional Search Console | OAuth access token. Home file or environment only.                 |
| `gsc_quota_project` | Optional Search Console | Google Cloud project id or number. Home file or environment only.  |
| `gsc_credentials`   | Optional Search Console | Path to a service account JSON key. Home file or environment only. |
| `output`            | `--format`              | `table`, `json`, `html`, or `markdown`.                            |
| `max_body_bytes`    | `--max-bytes`           | Bytes, or `kb` or `mb`. Default `2mb`.                             |

## Home-only keys

`crux_api_key`, `gsc_access_token`, `gsc_quota_project`, and `gsc_credentials` belong in the home
file. A project `.searchunit.yaml` cannot set them. `config set` and `config remove` reject them
without `-g` and leave the local file unchanged.

Keep tokens and keys out of the repository. Do not commit `.searchunit.yaml`.

## Commands

```bash
searchunit config                     # every key: Local, Global, Default, Effective
searchunit config list                # keys in the local file
searchunit config list -g             # keys in the home file
searchunit config output              # one key
searchunit config set output json
searchunit config remove output
searchunit config set -g crux_api_key YOUR_KEY
searchunit config remove -g crux_api_key
```

`config` prints both file paths. A missing value shows as `not set`. A set `crux_api_key` or
`gsc_access_token` shows as `[redacted]` in the table and in JSON. When you set or remove a key, the
CLI reprints the table and writes `Created` or `Updated` with the file path on stderr. `config` does
not write report files.
