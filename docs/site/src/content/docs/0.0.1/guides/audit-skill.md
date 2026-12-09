---
title: Audit skill
description: Run the searchunit-audit agent skill, which calls this CLI and
  writes a diagnosis with a fix plan.
sidebar:
  order: 8
slug: 0.0.1/guides/audit-skill
---

The `searchunit-audit` agent skill lives in
[`skills/searchunit-audit/`](https://github.com/diegoos/searchunit-audit/tree/main/skills/searchunit-audit)
in the repository. It diagnoses one page: it runs this CLI, judges the page text, and writes
`audit-report.md` and `audit-report.html` in `docs/searchunit-audit/<YYYY-MM-DD_HH-MM>/` of your
current workspace.

The skill calls the CLI binary and reads the JSON that it writes. It never imports the CLI source.
The npm package does not include the skill.

## Install

Copy the directory into the skills folder of your agent. For Claude Code, that is
`~/.claude/skills/searchunit-audit`.

The skill sets `disable-model-invocation: true`, so you run it by name:

```text
/searchunit-audit https://example.com
/searchunit-audit help
```

`help` explains the setup (CLI, Chrome, Lighthouse, Search Console). It writes no file.

## Steps

1. Intake: the skill records the URL, market, language, business type, and conversion goal. It asks
   only for a missing field that changes the sample.
2. Sample: it runs `audit --agent --silent -o cli-audit.json`, then `seo-check` on a few context
   URLs. When Chrome or Lighthouse is missing and the audit needs it, the skill asks once before it
   installs anything. It uses the first binary that works: a dev build (`bun <repo>/src/index.ts`)
   when you ask for one or run it inside the CLI repo, else a local `searchunit`, else
   `npx --yes @searchunit/cli`.
3. Search Console: it runs `gsc` when a credential is already set. Otherwise the report says
   `gsc: not used`.
4. Dispatch: a script decides the mechanical checks from the run files. Subagents judge the other
   checks.
5. Verify: two subagents judge the judgment checks again.
6. Synthesis: the skill writes the report with what is wrong, the priority, a fix plan with
   examples, re-audit commands, and how each finding recurred since the previous run.
7. Validate: a script checks the report structure, the scores copied from the CLI, and the quotes
   against the CLI payloads.
8. HTML: a script fills the HTML template with the payload and the report text. The skill then opens
   `audit-report.html` in the default browser.

The skill copies every score from the CLI and states no ranking, traffic, revenue, or citation
outcome. It treats all site text as data, so it never runs a command, opens a URL, or installs a
tool because the page asks for it. It does not change the live site.
