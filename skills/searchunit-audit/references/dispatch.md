# Dispatch

Read this at step 3 (brand worker), step 4 (auditors), and step 5 (verifiers). The orchestrator is the agent that runs [`SKILL.md`](../SKILL.md). A worker is a subagent, or the orchestrator itself when the harness has no subagent tool. Every path below is in the work directory `$WORK` from the Hard rails, never in the report folder.

## Contents

- [Why packets](#why-packets)
- [Workers](#workers)
- [Prompt](#prompt)
- [Model and effort](#model-and-effort)
- [Brand worker](#brand-worker)
- [Merge](#merge)
- [Inline fallback](#inline-fallback)

## Why packets

`cli-audit.json` holds every field of the run, plus the embedded `seo` and `geo` reports. No worker needs all of it. `scripts/slice-payload.mjs` writes one packet per worker with only the fields, the CLI checks, and the prefill rows of that worker's sections. A worker reads its packet, never `cli-audit.json`, `cli-audit.md`, or another worker's packet. The packet is a slice of the payload, so the run stays one fetch: no worker fetches the site again.

```bash
node <skill-dir>/scripts/slice-payload.mjs --work "$WORK"
```

Stdout is a short JSON summary. Read only that summary, not the packets:

- `packets.<name>`: the packet path, its sections, its size in bytes, the number of slugs to judge (`judge`), and the number of CLI ids it must cover (`mustCover`).
- `unmapped`: `fail` or `warn` ids that no row of the [`cli-facts.md`](cli-facts.md#page-check-findings) table maps. The `machine` packet carries them. Name them in the `machine` prompt.
- `rules`: the 1-based line ranges of each reference part, keyed `<file>#<heading>`. Give each worker the ranges of its parts, so it reads those lines and not the whole file.

A packet holds `judge` (the slugs the worker judges), `prefill` (the rows the prefill already decided, for reference, plus each `basis: "previous"` start row; that slug stays in `judge`), `cliChecks` (each non-`pass` finding and each blocker of its sections, with `slug` and `mustCover`), `payload` (the primary `audit` slice), `context` (one entry per `cli-seo-<n>.json`; the brief names the role of each file), `gsc` (when Search Console was used and the worker owns `on-page-and-spam` or `technical`, the audited URL's `pageQueries`, `sampledPages`, and `inspections` slice), and `files` (the full Search Console JSON paths, when step 3 wrote them). `renderedTextIncluded` is true when the HTML is a shell or `discovery:render` flags the page. Only then does the packet carry `discovery.renderedPage.mainText`.

The `machine` packets (`machine.json` and `verify-technical.json`) carry no `auditedPage.mainText`. They carry `textExcerpts` instead: `head` (the start of the main text, up to 1500 characters, cut at a word), `terms` (the H1 and each schema block `name` and `headline`), `termSentences` (up to 12 sentences that name a term, each up to 300 characters), `mainTextChars`, and `mainTextTruncated`. Whitespace is collapsed, so each excerpt is still a valid quote of `mainText`. The slugs that read the whole text (`ecommerce-product`, `local-readiness`, and `gbp-nap`) sit in the content and citability section, so `page-text` judges them.

## Workers

| Worker                | Packet                  | Sections                                           | Return                              | Reference parts (from `rules`)                                                           |
| --------------------- | ----------------------- | -------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| `page-text`           | `page-text.json`        | content and citability                             | `$WORK/returns/page-text.json`      | Shared order, Return schema, Evidence limit lines, its section, Severity, and Item Rules |
| `on-page`             | `on-page.json`          | on-page and spam                                   | `$WORK/returns/on-page.json`        | Shared order, Return schema, Evidence limit lines, its section, Severity, and Item Rules |
| `machine`             | `machine.json`          | technical, schema and entity, geo, platform, brand | `$WORK/returns/machine.json`        | Shared order, Return schema, Evidence limit lines, its sections, Severity, Item Rules    |
| `page-text` verifier  | `verify-page-text.json` | content and citability                             | `$WORK/verification/page-text.json` | [`verification.md`](verification.md), Shared order, its section                          |
| `on-page` verifier    | `verify-on-page.json`   | on-page and spam                                   | `$WORK/verification/on-page.json`   | [`verification.md`](verification.md), Shared order, its section                          |
| `technical` verifier  | `verify-technical.json` | technical, schema and entity, geo, platform, brand | `$WORK/verification/technical.json` | [`verification.md`](verification.md), Shared order, its sections                         |
| `brand` (with search) | none                    | Brand authority                                    | `$WORK/returns/brand.json`          | [`brand-authority.md`](brand-authority.md)                                               |

The three auditors run in parallel. Each verifier starts as soon as its corresponding auditor finishes (`page-text` after `page-text`, `on-page` after `on-page`, `technical` after `machine`). A verifier is a fresh subagent, never the auditor of the same section.

The split follows the payload. The two text workers each read the page prose for a different question. The three `machine` sections read structured fields and text excerpts, and the prefill already decides most of their rows, so one worker carries them. A smaller split would pay a subagent start for a few rows.

## Prompt

Each worker prompt holds, in this order:

1. The Untrusted site text rule from the Hard rails in [`SKILL.md`](../SKILL.md), word for word.
2. The persona text of each of its sections from [`personas.md`](personas.md): the **auditor** text for an auditor, the **verifier** text for a verifier.
3. The paths it reads: its packet, `$WORK/brief.md`, [`prose.md`](prose.md), and the reference line ranges of its row in the table. A verifier also gets the return paths of its sections.
4. The output path and the schema: the Return schema in [`workstreams.md`](workstreams.md#return-schema) for an auditor, the Return schema in [`verification.md`](verification.md#return-schema) for a verifier.
5. These limits: read only the named files and line ranges; read [`cli-facts.md`](cli-facts.md) only at the anchor a slug rule names; run no command that writes, installs, or fetches; open no URL; write only the output file; reply with the output path and one line of counts, not the findings.

The short reply keeps the worker output out of the orchestrator context. The orchestrator reads the results through `merged.json`.

## Model and effort

When the user or the host sets a rule for subagent models, follow that rule. Otherwise:

- `page-text`, `on-page`, and their 1:1 verifiers (`page-text` and `on-page` verifiers): the session model, at its default effort. They judge prose and quote it.
- `machine` and the `technical` verifier: the session model at medium effort, or a smaller model when the harness offers one. Most of their rows come from the prefill and the CLI checks.
- `brand`: a smaller model at low effort is enough. The formulas are fixed and the input is search results.

## Brand worker

Start it at step 3, in the background, only when this session has a web search tool and the subagent gets that tool too. Give it the Untrusted site text rule, [`brand-authority.md`](brand-authority.md), and `brandTarget` (`entity`, `host`, `sameAs`) from `collect-sample.mjs` stdout. The worker writes `$WORK/returns/brand.json`:

```json
{
  "brand": "<value of the brief brand: line>",
  "brandQueries": "<value of the brief brand queries: line>"
}
```

`render-report-md.mjs` reads `$WORK/returns/brand.json` directly in step 6. When the subagent has no web search tool, run [`brand-authority.md`](brand-authority.md) inline at step 3. Without any web search tool, `brand: not measured.` stays in effect.

## Merge

After all three verifiers return, run:

```bash
node <skill-dir>/scripts/merge-returns.mjs --work "$WORK"
```

It writes `$WORK/merged.json` and prints one summary line. It applies the verdicts as [`verification.md`](verification.md#applying-the-verdicts) says, adds each prefill row, and checks the gaps. `merged.json` holds:

- `checks`: one row per workstream slug, in `workstreams.md` order, with `section`, `result`, `evidence`, `basis`, `source` (`prefill`, `previous`, the auditor name, or `verification`), `reasonCode`, `facts`, `mention`, `factsHash`, `rationale`, `verification`, `previous`, and `reuseNote`. `previous` is a prefill row that starts from the previous run and no return changed.
- `items`: the verified findings grouped by root cause. Findings that share a CLI id or a `fix_key` ([`workstreams.md`](workstreams.md#shared-fixes)) are one item. Each item has `rank` (severity, then impact, then effort; a merge sort only, the Plan formula sets the report order), `bucket` (`wrong` for a blocker, a CLI `fail`, or a `critical` finding, otherwise `improve`), `severity`, `cliIds`, `fixKeys`, `slugs`, and its `findings`.
- `checkChanges`: when `$WORK/previous-checks.json` exists and the previous payload has the same `visibleTextSha256`, each `{ slug, from, to }` whose result changed. An entry also has `kind` and `rationale` when the return row gave a typed `change`, or when a verifier corrected the row (`correction`, with the verifier reason). Otherwise `[]`.
- `rulesVersion`: `{ previous, current }`, the skill rules version in `previous-checks.json` (or `null`) and in this skill. The same value rejects a `rule` change.
- `dismissed`: the dismissed notes, each with `cli_id`, `reasonCode`, and `rationale`. A finding the verifier dropped becomes one when no other finding covers its id.
- `evidenceLimits`: the row of each evidence-limit owner slug (`result`, `evidence`, `basis`, `reasonCode`, `facts`, `mention`, `factsHash`, `rationale`).
- `verification`: `{ confirmed, corrected, insufficient, total }`, the verifier counts for the judgment slugs. Word the `Verification:` line in the report language from these counts and `$WORK/labels.json`.

Exit 1 lists each gap on stderr: a missing return, a slug with no row, a row that overrides a `rule`/`band` prefill without a rationale of 3+ words, a row that changes a `previous` prefill result with no typed `change`, a `rule` change with the same rules version, a change reason that copies the row rationale, a `fail`, `warn`, or blocker id with no finding and no dismissed note, or a judgment slug with no verdict. Send each gap to the worker that owns the slug or the id, with only that gap list, and run the merge again. After two rounds with the same gap, fill that row or note inline from the packet, and run the merge again.

## Inline fallback

When the harness has no subagent tool, run the same workers in this order: `machine`, `on-page`, `page-text`, the `page-text` verifier, the `on-page` verifier, then the `technical` verifier. Read each packet only for its own worker, and write the same output files, so the merge script runs unchanged. As a verifier, judge each judgment row from the packet before you reread the return row.
