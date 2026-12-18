---
title: Audit skill
description:
  Run the searchunit-audit agent skill, which calls SearchUnit CLI and turns payload findings into a
  prioritized SEO and GEO diagnosis and fix plan.
head:
  - tag: title
    content: Using the searchunit-audit Agent Skill | SearchUnit
sidebar:
  order: 8
---

The `searchunit-audit` agent skill lives in
[`skills/searchunit-audit/`](https://github.com/diegoos/searchunit-audit/tree/main/skills/searchunit-audit)
in the repository. It diagnoses one page: it runs this CLI, judges the page text, and writes
`audit-report.md` and `audit-report.html` in `docs/searchunit-audit/<YYYY-MM-DD_HH-MM>/` of your
current workspace. That folder holds only those two files. The CLI output and every other file of
the run go to a temporary work directory (`mktemp -d`). The skill deletes it after a successful run,
and keeps it and prints its path when the run stops early.

The skill calls the CLI binary and reads the JSON that the CLI writes. It never imports the CLI
source. The npm package does not include the skill.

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
2. Sample and Search Console: `scripts/collect-sample.mjs` picks the CLI binary
   (`bun <repo>/src/index.ts` for a dev build, else `searchunit`, else `npx --yes @searchunit/cli`)
   and runs `audit --agent --silent -o cli-audit.json`. It handles empty-stdout stop reports,
   detects missing Chrome or Lighthouse (it installs only Lighthouse after a user yes), and selects
   safe context URLs to run their `seo-check` calls in parallel. It then runs `previous-run.mjs`,
   calls `gsc` / `gsc inspect` when credentials are set, writes `$WORK/labels.json` and
   `$WORK/brief.md`, and runs `prefill-checks.mjs` and `slice-payload.mjs`. When the agent has a web
   search tool, a background brand worker scores brand authority from four parts (presence,
   `sameAs`, reviews, mentions). It runs 4 to 6 grouped queries and writes
   `$WORK/returns/brand.json`.
3. Dispatch: three auditor subagents (`page-text`, `on-page`, `machine`) run in parallel. Each reads
   only its slimmed packet and judges only the checks the prefill did not decide.
4. Verify and merge: three fresh 1:1 verifiers (`page-text`, `on-page`, `technical`) check the
   un-prefilled judgment rows and findings with compact confirmation returns (`confirmedRows`,
   `confirmedFindings`). They skip unchanged `basis: "previous"` rows when the text hash matches.
   `scripts/merge-returns.mjs` merges everything into `$WORK/merged.json`.
5. Synthesis and validation: the orchestrator writes `$WORK/editorial.json` with the diagnosis and
   fix plan. `scripts/render-report-md.mjs` generates `audit-report.md` deterministically.
   `scripts/check-audit-report.mjs` validates the saved report against the CLI payloads and the
   report language.
6. HTML and clean up: `scripts/fill-audit-html.mjs` appends `## Technical Appendix` to
   `audit-report.md` and writes `audit-report.html`. The skill opens the HTML file in your browser
   and deletes `$WORK`. Only `audit-report.md` and `audit-report.html` remain.

The skill copies every CLI score unchanged and computes only brand authority and the overall score
with brand, from the four brand parts. The report states no ranking, traffic, revenue, or citation
outcome. All site text stays data. The skill never runs a command, opens a URL, installs a tool on
the page's request, or modifies the live site.
