---
title: Config
description:
  Configuration keys, precedence rules, and environment variables for .searchunit.yaml and home-only
  secrets in $HOME/.searchunit.yaml for SearchUnit CLI.
head:
  - tag: title
    content: YAML Config and Environment Variables | SearchUnit
sidebar:
  order: 3
---

Local settings live in `.searchunit.yaml` in the current directory. Global settings live in
`$HOME/.searchunit.yaml`. `searchunit config set -g` writes the global file. Without `-g`, it writes
the local file.

## Precedence

The CLI reads `$HOME/.searchunit.yaml` first, then `.searchunit.yaml` in the current directory. The
local file overlays the home file, except for the home-only keys. `output` and `max_body_bytes`
overlay from the current directory.

Flags override YAML. These environment variables set or override a key:

| Environment variable             | Key it sets                                                          |
| -------------------------------- | -------------------------------------------------------------------- |
| `CRUX_API_KEY`                   | `crux_api_key`                                                       |
| `GSC_ACCESS_TOKEN`               | `gsc_access_token`                                                   |
| `GSC_QUOTA_PROJECT`              | `gsc_quota_project`                                                  |
| `GSC_CREDENTIALS`                | `gsc_credentials`                                                    |
| `GOOGLE_CLOUD_QUOTA_PROJECT`     | None. Fallback when `GSC_QUOTA_PROJECT` is unset                     |
| `GOOGLE_APPLICATION_CREDENTIALS` | Service account file, used only when its `type` is `service_account` |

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

| Key                 | Default for             | Values                                                                                                                                                                               |
| ------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `crux_api_key`      | Optional CrUX           | String. A missing key is not a failure.                                                                                                                                              |
| `gsc_access_token`  | Optional Search Console | OAuth access token. Home file or environment only.                                                                                                                                   |
| `gsc_quota_project` | Optional Search Console | Google Cloud project id or number. Home file or environment only.                                                                                                                    |
| `gsc_credentials`   | Optional Search Console | Path to a service account JSON key. Home file or environment only.                                                                                                                   |
| `output`            | `--format`              | `table`, `json`, `html`, or `markdown`. `html` and `markdown` apply to `audit`, `geo-check`, and `seo-check`. Other commands fall back to `table`, and `config` always uses `table`. |
| `max_body_bytes`    | `--max-bytes`           | Bytes, or `kb` or `mb`. Default `2mb`.                                                                                                                                               |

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

`config list` and `config list -g` print only the selected file path. `config`, `config <key>`,
`config set`, and `config remove` print both file paths. A missing value shows as `not set`. When
you set or remove a key, the CLI reprints the table and writes `Created` or `Updated` with the file
path on stderr. `config` does not write report files.

`config` prints `[redacted]` in place of a set value for `crux_api_key` and `gsc_access_token`. This
applies to the table and to the JSON output.
