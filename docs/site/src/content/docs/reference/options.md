---
title: Options
description:
  Reference of every command-line flag supported by SearchUnit CLI, including defaults, valid
  ranges, output format options, and --fail-on behavior.
head:
  - tag: title
    content: Command-Line Flags and Options | SearchUnit CLI Docs
sidebar:
  order: 2
---

Flags override `.searchunit.yaml`.

| Flag                                           | Description                                                                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `-f`, `--format <table\|json\|html\|markdown>` | Stdout format. Default `table`. `html` and `markdown` work on `audit`, `geo-check`, and `seo-check`.                                                   |
| `-o`, `--output <file>`                        | Writes the report to that file. The `.json` or `.md` extension picks the file body. Stdout stays `--format`. `config` rejects `-o` with exit 2.        |
| `--json`                                       | Same as `--format=json`.                                                                                                                               |
| `--agent`                                      | Prints plain markdown of the check or audit data on stdout. It works with every command and overrides `--format` on stdout. `-o` still writes a file.  |
| `--silent`                                     | Suppress progress, `Wrote ...`, `Created ...` / `Updated ...` (`config`), and missing-binary `note:` lines on stderr.                                  |
| `--fail-on <fail\|warn>`                       | Exit 1 at or below the threshold. See [CI and `--fail-on`](/guides/ci-and-fail-on/).                                                                   |
| `--max-bytes <n>`                              | Response body cap. Integer bytes, or an integer with a `kb` or `mb` suffix. Default `2mb`. Range 1 KiB to 32 MiB. A body over the cap causes an error. |
| `--init-date <YYYY-MM-DD>`                     | `gsc` only: query start. One date fills the other side with 30 days. Other commands exit 2.                                                            |
| `--end-date <YYYY-MM-DD>`                      | `gsc` only: query end. One date fills the other side with 30 days. Other commands exit 2.                                                              |
| `-g`, `--global`                               | `config`: read and write `$HOME/.searchunit.yaml`.                                                                                                     |
| `--color` / `--no-color`                       | Force ANSI color on or off.                                                                                                                            |
| `-h`, `--help`                                 | Show help.                                                                                                                                             |
| `-V`, `--version`                              | Print the version.                                                                                                                                     |

## Formats

- `table` is the default for people at a terminal.
- `json` prints the full payload. Site text in it is untrusted data. JSON output drops invisible
  format characters and C1 controls.
- `html` prints a report page on stdout.
- `markdown` writes a Markdown report.

`--agent` prints the same data as plain markdown. It opens with a notice that site text is
untrusted, and it prints every string as a JSON string literal.

## Exit codes

- `0`: the command ran. A `gsc` skip, such as a missing credential, also exits 0.
- `1`: `--fail-on` matched a blocker or finding (see [CI and `--fail-on`](/guides/ci-and-fail-on/)),
  or `searchunit config remove <key>` ran when the key was not set in the selected file.
- `2`: a usage error, such as an unknown flag, `-o` with `config`, or `--init-date` with another
  command. It also covers a runtime error.
