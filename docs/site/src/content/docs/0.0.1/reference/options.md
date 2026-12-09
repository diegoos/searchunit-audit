---
title: Options
description: Every command-line flag that SearchUnit CLI reads, with its default and range.
sidebar:
  order: 2
slug: 0.0.1/reference/options
---

Flags override `.searchunit.yaml`.

| Flag                                           | Description                                                                                                                                 |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `-f`, `--format <table\|json\|html\|markdown>` | Stdout format. Default `table`. `html` and `markdown` work on `audit`, `geo-check`, and `seo-check`.                                        |
| `-o`, `--output <file>`                        | Also write that file. The extension `.json` or `.md` picks the file body. Stdout stays `--format`. Not used by `config`.                    |
| `--json`                                       | Same as `--format=json`.                                                                                                                    |
| `--agent`                                      | Stdout is plain markdown of the check or audit data. Works with every command. Overrides `--format` on stdout. `-o` still writes a file.    |
| `--silent`                                     | Suppress progress and `Wrote ...` lines on stderr.                                                                                          |
| `--fail-on <fail\|warn>`                       | Exit 1 at or below the threshold. See [CI and `--fail-on`](/0.0.1/guides/ci-and-fail-on/).                                                        |
| `--max-bytes <n>`                              | Response body cap. Integer bytes, or an integer with a `kb` or `mb` suffix. Default `2mb`. Range 1 KiB to 32 MiB. Over the cap is an error. |
| `--init-date <YYYY-MM-DD>`                     | `gsc` query start. One date fills the other side with 30 days.                                                                              |
| `--end-date <YYYY-MM-DD>`                      | `gsc` query end. One date fills the other side with 30 days.                                                                                |
| `-g`, `--global`                               | `config`: read and write `$HOME/.searchunit.yaml`.                                                                                          |
| `--color` / `--no-color`                       | Force ANSI color on or off.                                                                                                                 |
| `-h`, `--help`                                 | Show help.                                                                                                                                  |
| `-V`, `--version`                              | Print the version.                                                                                                                          |

## Formats

* `table` is the default for people at a terminal.
* `json` prints the full payload. Site text in it is untrusted data. Invisible format characters and
  C1 controls are removed.
* `html` prints a report page on stdout.
* `markdown` writes a Markdown report.

`--agent` prints the same data as plain markdown. It opens with a notice that site text is
untrusted, and it prints every string as a JSON string literal.

## Exit codes

* `0`: The command finished. A skipped check, such as `gsc` without a credential, also exits 0.
* `1`: The `--fail-on` threshold is met. See [CI and `--fail-on`](/0.0.1/guides/ci-and-fail-on/). Also
  `config remove` on a key that is not set.
* `2`: A usage error or a runtime error, such as an unknown command or a failed fetch.
