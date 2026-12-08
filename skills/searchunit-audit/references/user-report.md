# Audit report

In step 6, write `$WORK/editorial.json` (`market`, optional `businessType`, `confidenceNote`, `whatWorks`, `items`, and optional `checkNotes`), then run `scripts/render-report-md.mjs` to generate `docs/searchunit-audit/<YYYY-MM-DD_HH-MM>/audit-report.md`. `render-report-md.mjs` formats the preamble, breakdown table, `## Sample Coverage`, `## Recurrence`, `## Priority`, `## Plan`, `## Re-audit`, `## Checks`, `## Search Console`, and `## Evidence Limits` deterministically from `$WORK` artifacts and `$WORK/labels.json`.

This file defines the editorial rules for `items`, `## Severity`, `## Item Rules`, `## Plan`, and `## Fixed sentences` that `editorial.json` and the validator follow. A reader must be able to implement every fix from `audit-report.md` alone, without opening the audited page again.

## Contents

- [Editorial JSON schema](#editorial-json-schema)
- [Structure](#structure)
- [Recurrence](#recurrence)
- [What Works](#what-works)
- [Severity](#severity)
- [Item Rules](#item-rules)
- [Loopback target](#loopback-target)
- [Plan](#plan)
- [Re-audit](#re-audit)
- [Checks](#checks)
- [Search Console](#search-console)
- [Evidence Limits](#evidence-limits)
- [Fixed sentences](#fixed-sentences)

## Editorial JSON schema

Write `$WORK/editorial.json` in step 6, then run `node <skill-dir>/scripts/render-report-md.mjs --work "$WORK" --out "$RUN/audit-report.md" --editorial "$WORK/editorial.json"`.

```json
{
  "market": "<country / language>",
  "businessType": "<saas | ecommerce | publisher | local-business | agency | Undefined>",
  "confidenceNote": "<one sentence on sample coverage, recency, and directness>",
  "whatWorks": ["`<slug>` (<localized evidence>): <strength signal>"],
  "items": [
    {
      "bucket": "wrong | improve",
      "title": "<short root-cause title>",
      "summary": "<1-2 sentences with direct page quotes>",
      "severity": "critical | high | medium | low",
      "evidence": "direct | proxy | lab | mixed | inferred | insufficient",
      "cliIds": ["<kept CLI finding or blocker ids>"],
      "slugs": ["<workstream slugs covered by this item>"],
      "affected": "<localized audited URL label or template>",
      "effort": "S | M | L",
      "impact": "high | medium | low",
      "impactScope": "SEO | GEO | both | security",
      "owner": "dev | content | SEO",
      "horizon": "quick win | medium term | strategic",
      "stage": "crawl | trust | structure | depth | extraction",
      "fixKind": "markup | header | config | schema | content | gsc | judgment",
      "location": "<localized audited URL label + selector, element, or header>",
      "current": "<current value or absent>",
      "target": "<target value after fix>",
      "why": "<one sentence on SEO/GEO impact>",
      "fix": "<actionable instruction>",
      "decision": "<none. or Option A / Option B / Default>",
      "example": "<copy-pasteable fenced snippet or replacement text, or not needed.>",
      "dependsOn": [],
      "verify": ["`<target>` <is|contains> `<expected>`."],
      "confidence": "high | medium | low",
      "optional": false
    }
  ],
  "checkNotes": {
    "<slug>": "<optional localized note override for un-prefilled slugs without reuseNote>"
  }
}
```

## Structure

```markdown
# GEO + SEO Page Audit: [audited URL]

Audit date: [YYYY-MM-DD]
Target: [URL]
Scope: page. [pagesScored] page scored. Context: [contextFetches as name=value pairs].
Market: [country/language]
Sample: [count, URLs, and template names, in the report language]
Evidence used: [SearchUnit CLI audit --agent, plus every other source the report cites]
CLI readiness: [overview / geo / seo] ([overview label] / [geo label] / [seo label]).
Expected band: [<low>-<high> for <siteType> | none for <siteType>]. Portuguese: [<low>-<high> para <siteType> | nenhum para <siteType>].
Brand authority: [not measured. | <score> (presence <n>, sameAs <n|n/a>, reviews <n|n/a>, mentions <n|n/a>). Overall with brand: <n>.]
This report states no ranking, traffic, revenue, or citation outcome.
Search Console: [used | not used]. Portuguese: [usado | não usado].
Confidence: [high | medium | low, the band of scores.confidence]. [how much of the sample was read, how recent the data is, and whether the main evidence is direct]
Previous run: [none. | docs/searchunit-audit/<name>/. Text hash matches. Readiness was <overview> / <geo> / <seo>. Blockers: <ids or none>. Title matches. H1 matches. Words were <n>[, now <m>]. Canonical matches.]
Delta: [none. | overview <+n|-n|0>, geo <+n|-n|0>, seo <+n|-n|0>. page change | data freshness | page unchanged; extraction or scoring changed | no change.]
Query: [<query> | assumption. <query>]
Indexation: [Search Console inspection. <inspection sentences> | status <n>, robots <directive>, canonical <url>. This run did not read the indexed version.]

## Sample Coverage

## Recurrence

## What Works

## What Is Wrong

## What To Improve

## Priority

## Plan

## Re-audit

## Checks

## Search Console

## Evidence Limits

## Technical Appendix (auto-appended in Step 8)
```

Do not write `## Technical Appendix` during synthesis. `fill-audit-html.mjs` appends it automatically in Step 8 from `cli-audit.json` and `labels.json`.

The `Expected band:` line is context only. It never changes a label or a threshold. Its band follows the SearchUnit reading benchmarks by business type (`60-80` for `saas`, `50-70` for `ecommerce`, `65-85` for `publisher`, `40-60` for `local-business`). Copy `discovery.siteType` from the CLI. Write the band for `saas`, `ecommerce`, `publisher`, and `local-business`. Write `labels.values.none` (`none`, `nenhum` in Portuguese) for any other value, including `Undefined`. The intake type `agency` is the only exception: when `discovery.siteType` is `Undefined` and the intake says the site is an agency, write `Expected band: 70-90 for agency.` A Portuguese report uses `labels.fields.expectedBand` (`Faixa esperada:`), `para`, and `nenhum` (`Faixa esperada: 65-85 para publisher.` or `Faixa esperada: nenhum para Undefined.`). The validator requires the report-language words from `labels.json`.

Under the preamble, copy the CLI breakdown as a table with component, score, weight, and evidence, using `labels.enums.component` for each component name (including `overview` and `cliConfidence`, e.g. `Resumo (CLI)` and `Confiança do CLI` in Portuguese). Copy `kindScores` for overview, seo, and geo. The methodology has six components: the five CLI components and Brand authority. The table always ends with a `Brand authority` row. When brand is not measured, that row reads `| Brand authority | not measured | not counted | insufficient |`, and its weight stays out of the sum. When it is measured, the row reads `| Brand authority | <score> | 0.20 | proxy |`.

The `Brand authority:` line copies the value of the brief `brand:` line, computed as [`brand-authority.md`](brand-authority.md) says. When it is measured, the breakdown table uses the full methodology weights instead of the CLI weights (AI citability 0.25, Content quality 0.20, Technical foundations 0.15, Structured data 0.10, Platform optimization 0.10) and adds a `Brand authority` row with weight 0.20 and evidence `proxy`, so the weights of the scored components and Brand authority sum to 1.00. A CLI component whose score is `N/A` keeps its weight out of that sum. The `CLI readiness:` line stays the CLI numbers, and its labels are the `kindScores` labels for overview, geo, and seo, copied as printed. `Overall with brand` is a separate number and does not replace `scores.overall`.

The `Scope:` line copies `discovery.auditScope` from the primary `audit`. `level` is always `page`. Do not call the report a site audit. Context URLs from the sample step are evidence for the audited page and stay out of `pagesScored`.

The `Confidence:` line starts with the band of `scores.confidence` from the primary `audit`, copied as is. The sentence after the band is the sample reading: how much of the sample was read, how recent the data is, and whether the main evidence is direct. The band never changes the CLI score, and `scores.confidence` stays in the copied table as the `CLI confidence` row. When the band is `low`, the value of each `- Fix:` line starts with `Verify first:` and names the check that confirms the cause before the change, because confidence sets how firm the recommendations are.

Copy the `Previous run:` and `Delta:` lines worded from `$WORK/previous-diff.json` (`previous-run.mjs --cli <this run's cli-audit.json>`) using `$WORK/labels.json`. `none` (`labels.values.none`, e.g. `nenhum` in Portuguese) means no earlier `cli-audit.json` for this URL. A directory line says whether `visibleTextSha256` matches (`labels.enums.hashState`), what the earlier readiness numbers were, which blocker ids that file listed, and whether title, H1, word count, and canonical match. That line does not change the current readiness numbers. Then write the `Delta:` line for the report. It is the current minus the previous `overview`, `geo`, and `seo`, as signed integers, for example `overview +3, geo 0, seo -2`. Write the cause after the numbers from `labels.enums.deltaCause`. With an equal text hash the page did not change, so the cause is never `page change`. A readiness change then reads `page unchanged; extraction or scoring changed` (or `labels.enums.deltaCause`), because the CLI read or scored the same text in another way. It reads `data freshness` only when the numbers changed and `discovery.crux` differs. With a different or absent text hash, write `page change` when the hash, the title, the H1, the word count, or the canonical differs, and `data freshness` when none of them differs and a readiness number did. When nothing changed, write `Delta: overview 0, geo 0, seo 0.` followed by `labels.enums.deltaCause['no change']`. Show old and new whenever the word count differs: `Words were 329, now 213.` (in the report language). The validator with `--previous` rejects any other cause, number, or words clause. Without `--previous`, it still rejects a clause or a cause of another built-in language. When `Previous run:` is `labels.values.none`, write `Delta: <labels.values.none>.` (Portuguese: `Execução anterior: nenhum.` and `Variação: nenhum.`). When this run has a root `cliVersion` that differs from the earlier one, or the earlier file has none, add the scoring-method clause with `<old> → <new>` (using `labels.values.none` when missing). The validator rejects a Delta line without those version tokens.

Word the `Query:` and `Indexation:` lines in the report language from `$WORK/context-facts.json` (`prefill-checks.mjs`) and `$WORK/labels.json`. On a publisher article, that query is the top `pageQueries` query that is not only the site name, when the user named no query. `assumption` (`labels.values.assumption`, `suposição` in Portuguese) means this run had no query from the user or from `pageQueries` for the audited URL. It is a line value, not an evidence label. When `context-facts.json` has `query.assumed: true`, the Checks rows `intent`, `query-terms`, and `query-answer` have evidence `insufficient` (`labels.enums.evidence.insufficient`). Their result stays what the check found. The result is `insufficient` only when the check cannot decide it. The indexation line names Search Console inspection when `context-facts.json` has `indexation.source === "gsc-inspect"`. Otherwise it names status, robots, and canonical (`labels.values.none` when null). The Google values (verdict, coverage state, indexing state, crawl agent, crawl time) stay raw, because Search Console prints them, inside a report-language sentence, for example `Veredito PASS, cobertura "Submitted and indexed"`.

`## Sample Coverage` names the audited URL and each context URL. Each row is a bullet in this form: ``- `<role>`: <url>, <template>, HTTP <status>, SEO score <n>.`` Table rows are not used in this section. Each row names the role (`primary`, `canonical`, `canonical-2`, `hreflang`, `homepage`, `cannibal`, `sibling`, `author`, `pagination`, `breadcrumb`, `policy`, or `contrast`), the template, the HTTP status, and the SEO score. The primary row uses `kindScores.seo.value`. A context row uses `scores.overall` from that URL's `cli-seo-<n>.json`. A context score does not replace readiness. A role marked `not sampled` (`não amostrado` in Portuguese) gets a row with that status and its note. A `contrast` row carries the contrast-row sentence from [Fixed sentences](#fixed-sentences). When the user asks for a competitor comparison, the report also states the self-referential sentence from that table. It is not required in every report.

Always include the sample sentence from [Fixed sentences](#fixed-sentences): `URLs outside this sample were not read.`

## Recurrence

`## Recurrence` lists the findings that changed since the previous run. Compare `findings[].id` and `severity` in `$WORK/previous-cli-audit.json` and in this run. The previous file's `findings` are the Findings table of that run's `audit-report.md`. The HTML embed does not keep them. Take each id that is `fail` or `warn` in either run. Each id has one state:

- `new`: flagged now, not flagged before.
- `recurring`: the same severity in both runs.
- `worsened`: `warn` before, `fail` now.
- `improved`: `fail` before, `warn` now.
- `resolved`: flagged before, not now.

Write one line for each id, with the Plan id of the entry that carries it, or `none.` when no entry applies:

```markdown
- `links:status`: recurring. Plan: P2.
- `security:cross-origin-opener-policy`: recurring. Plan: none. Advisory header, it does not move the score.
```

A line with `Plan: none.` adds one sentence after it: the dismissal reason, from the `dismissed` note of that id in `merged.json`. The validator rejects `Plan: none.` with no reason.

When `Previous run:` is `none`, write the no-previous-run sentence from [Fixed sentences](#fixed-sentences). The validator checks each state when it gets `--previous`.

### Check changes

When the `Previous run:` line says `Text hash matches.`, the page text did not change, so a Checks result should not change either. `merged.json` `checkChanges` lists each slug whose result differs from the previous report. Add a `### Check changes` subheading at the end of `## Recurrence`, and write one line per entry, with the report labels of [Checks](#checks). The reason starts with its kind and a colon. One example of each kind:

```markdown
### Check changes

- `crux`: problem → ok. data: The origin LCP p75 moved from 2900 ms to 2100 ms in the CrUX data of this run.
- `citability-structure`: problem → ok. rule: The short-news exception added in this skill version makes structure not observed under 300 words.
- `site-identity`: no data → problem. correction: The previous run missed that trustPages.about and trustPages.terms are null.
```

The kind is one of three English tokens, in any report language:

- `data`: a non-text input changed. Only CrUX values, Lighthouse values, and Search Console rows count. With an equal text hash, the validator accepts `data` only for `crux` or `lighthouse-lab` when that payload part differs from the previous payload, and for `cannibalization`, `measurement`, and `url-inspection` (Search Console files are not in the previous payload).
- `rule`: the skill or CLI rule for the check changed, and the same data now gives another result.
- `correction`: the previous result was a wrong judgment under the same rules, and the evidence is the same. Use it for a judgment check that flipped on the same text, and name the evidence that settles it.

The skill rules version tells `rule` from `correction`. It is `sha256:` and the first 12 hex digits of the hash of the files that decide a check: `references/workstreams.md`, `references/verification.md`, `scripts/prefill-checks.mjs`, and `scripts/audit-vocabulary.mjs` (`rulesVersion()` in `scripts/audit-sections.mjs`). The fill embeds it in `audit-report.html`. `previous-run.mjs --checks-out` writes `previous-checks.json` as `{ "rulesVersion": "<version or null>", "checks": [...] }` and prints `rulesChanged`. The same version means no rule changed, so the merge and the validator reject `rule`: write `correction`. Another version allows `rule`. A previous report with no version (`null`) allows both. Any edit to those files changes the version, so a new version allows `rule` but does not prove that the rule of that check changed.

The reason is its own sentence: why the result changed since the previous run. It is not the Checks note. The merge and the validator reject a reason that equals the note, or that the note starts with (the `Differs from prefill:` marker and the previous-run prefix aside).

A report item follows the same rule. With the same text hash, an item keeps the severity of the previous item with the same title (the `Optional: ` prefix aside). `previous-checks.json` holds those titles and severities as `items`. When the severity must change, add one line under `### Check changes` in this form, with a typed reason. The validator rejects a changed severity with no such line. The item lines stay in the markdown: the prose `checkChanges` list holds only check slugs.

```markdown
- item "Schema points at nodes the page does not have": medium → low. correction: The fix moves no snippet or answer signal, so its impact is low.
```

Never write that data changed when the data is identical. With the same text hash, the prefill starts each judgment check from its previous result, and a worker that changes it gives the typed reason, which `checkChanges` carries as `kind` and `reason`. Copy them. Omit the subheading when `checkChanges` is empty. With `--previous`, the validator reads `previous-checks.json` next to the previous payload and rejects a changed slug with no line, no kind, or no reason. The prose `checkChanges` entries (`kind` and `reason`) and the prose `recurrence[].note` must equal the markdown line, and the validator compares them.

## What Works

`## What Works` names the highest-signal strengths the page already has. Pick **6 to 10 high-signal `ok` rows** whose note cites concrete page evidence (such as indexability/canonical, HTTPS/security, schema coverage, crawler openness, authorship/dates, or speed/CrUX) rather than listing every routine `ok` check; remaining `ok` rows stay in `## Checks`. For `sitemap-url`, cite that the audited URL is listed. Do not cite `coverage=partial` as a strength when `filesRead` is 25: that is the CLI file cap. Use this form:

```markdown
- `canonical` (direct): The canonical and og:url name the audited URL.
```

A row that is `ok` only because the check does not apply, or because the thing it checks is absent, stays in Checks only. Examples: no `sameAs` value, no `Organization` or `Person` type, no question heading, a page that is not a product page (`ecommerce-product`), a site that is not a local business (`local-readiness`), and `gbp-nap`. It states no score and no fix. Write `None.` (`Nenhum.` in Portuguese) when no such row exists. The validator rejects a line that is not in that form, a slug whose Checks row is not `ok`, and the not-applicable cases it can read from the payload.

## Severity

Every item in `## What Is Wrong`, `## What To Improve`, `## Priority`, and `## Plan` has one severity. Apply the first rule that fits the item:

- CLI blocker (`blockers[]`): `critical`.
- CLI `fail` that blocks crawling, indexing, or rendering of the audited page: `critical`. Examples: `meta:robots_meta` with noindex, `discovery:mobile` with a mobile noindex, `discovery:render`, `content:soft-404`, and a robots rule that closes the audited path to Googlebot or Bingbot.
- CLI `content:prompt-injection`: `critical`, a trust failure, only when its detail says `addressed to an AI reader`. When the detail only reports `invisible format characters`, it is `medium`. Cite the id in backticks.
- Other CLI `fail` in discovery (`discovery:*`): `high`.
- Finding `crawlers:<bot>` for a blocked training-only bot, such as Google-Extended or GPTBot, with no search or AI Overviews impact: `low`. The Decision says the choice is the client's policy.
- Other CLI `fail` (security headers, schema, content, links): `medium`.
- CLI `warn`: `medium` when the fix changes what search or an AI system reads from the page. Otherwise `low`.
- Search Console finding with no CLI id: `medium`.
- Security-header fix that waits for an owner decision (the Plan `Decision:` is not `none.`): `low`, with `Impact: low (security)`. The validator enforces it. This keeps the Plan order explainable: the order inside a phase is stage, impact, then effort, and severity does not reorder it.
- Judgment-only finding (`CLI ids: none.`): at most `medium`. It is `critical` only for a trust failure with a direct quote and a `- Trust:` line. The `Trust:` line is one of `- Trust: fabricated author or credential` or `- Trust: schema contradicts page`, placed under `- CLI ids: none.`. The validator rejects a judgment-only `high`, and a `critical` without a quote or without a `Trust:` line.

Severity does not change the CLI score. Priority order does not change severity. Severity says how serious the item is. Impact says what the fix moves, and Impact (not severity) orders the entries inside a phase and stage. A `medium` item with `Impact: low (security)` therefore sits among the `low` impact entries.

Keep the report short. A report has at most six `low` Plan entries before the Optional group. Each other `low` item is its own Plan entry, at the end of the Plan, with the title prefix `Optional: ` (`Opcional: ` in Portuguese), for example `Optional: Add COOP and CORP headers`. An Optional entry is a full entry: its own item, owner, fix kind, Source, Verify lines, and Re-audit lines. The cap never merges unrelated fixes: one Plan entry is one root cause, so content attribution, an author byline, and security headers are three entries, not one. Editorial citability improvements on the same article (block self-containment, scannable lists/subheadings, statistic sourcing, attribution context) share one editorial rewrite, so group them under `fix_key: editorial-citability` instead of splitting them into five or six separate Plan entries. Do not ask an editorial rewrite or a heading and list structure for a short news note (an `article` under 300 words): those checks are `not observed` there, as [`workstreams.md`](workstreams.md) says. The validator rejects a seventh `low` entry that has no `Optional:` prefix, and an entry that joins unrelated fixes (see [Plan](#plan)).

## Item Rules

`## What Is Wrong` lists confirmed failures. A blocker and a CLI `fail` go there. `## What To Improve` lists confirmed improvements. A CLI `warn` goes there. A CLI `fail` or `warn` that a workstream dismisses is a note, not an item. Each item has a title, the severity, the evidence label, at least one sentence, the CLI ids in backticks when they exist, and `Plan: P<n>` for its Plan entry. A content item quotes the page. A quote must support the claim it backs: if the quoted passage does not show the claim, drop the quote or change the claim.

A quote is a passage in double quotes, straight or curly. The validator finds each quote in the page text of the `cli-*.json` payloads in the work directory: any string under `discovery`, such as `mainText`, `headings`, `title`, `metaDescription`, citability block text, `images.items[].alt`, `internalLinks[].text`, `social.openGraph.title`, and `renderedPage.mainText`. Scores and finding details are CLI text, not page text, so a quote of them fails. Whitespace is collapsed before the match, so copy the passage exactly. A quote may wrap a line. An ellipsis (`...`) splits a quote, and each part must appear and hold at least 3 letters or digits. Use double quotes for a passage only, not for emphasis. Page text can hold markup. Outside a code span or a fenced block, the validator rejects an HTML tag, an HTML comment, an autolink that is not `https`, a markdown image, and a link whose target is not `https://` or `#`. Put markup and angle-bracket placeholders in backticks.

One root cause is one item. A root cause appears once, under `## What Is Wrong` or `## What To Improve`. Its Plan entry carries the fix. Priority, Checks, and Evidence Limits point to that item by title or by Plan id. Do not repeat the cause in another section. Findings that share one fix (`merged.json` items group them by CLI id and by `fixKeys`) are one item and one Plan entry, even when they come from different slugs.

A quote attributed to a page field is the literal value of that payload field. When a sentence names `title` (`título`), `og:title`, `og:description`, the meta description, or the H1 and then quotes text, the quote is copied from `auditedPage.title`, `social.openGraph.title`, `social.openGraph.description`, `auditedPage.metaDescription`, or `auditedPage.headings.h1`. Do not quote another field or the body under that name. The validator checks these five fields when the quote follows the name within 40 characters and no contrast word (`mas`, `but`) or body word (`corpo`, `body`, `abertura`, `opening`, `parágrafo`, `paragraph`, `frase`, `sentence`) sits between them. When the sentence names several fields, the quote must be in one of them: in `the title repeats the H1 plus " | Site"`, `" | Site"` must be in the title or the H1. The check covers the items, the prose items, and the Checks notes of `title-meta-alignment`, `title-length-uniqueness`, `meta-length-uniqueness`, `h1-text`, and `social-tags`.

An orphan item (`internal-links`) follows the durability rule in [`workstreams.md`](workstreams.md): when Search Console shows the URL as indexed and the sitemap lists it, the item is `low`, or it proposes a stable link from a hub, tag, or category page with a Verify on that page. On an article or a publisher site, the validator rejects a Verify of `seo-check homepage: internalLinkIndex contains audited-url` in that case, because the news home rotates.

The full audited URL appears only in the title, the `Target:` line, `## Sample Coverage`, the Re-audit command lines, and `## Search Console`. Everywhere else, write "audited URL" in the report language (for example "URL auditada"). The validator rejects the full URL in What Works, What Is Wrong, What To Improve, Priority, Plan (outside fenced examples), Checks, and the Re-audit checklist.

### Item layout

Write each item under `## What Is Wrong` or `## What To Improve` in this form:

```markdown
### [item title]

- Severity: [critical | high | medium | low].
- Evidence: [direct | proxy | lab | mixed | inferred | insufficient].
- Confidence: [high | medium | low].
- Plan: P[n]
- CLI ids: `[id]`, `[id]`. Write `none.` when no CLI id applies.
- Affected: [the words "audited URL" in the report language, a template, or a response header].

[One paragraph with at least one sentence. The first sentence states the finding. A content item quotes the page here.]
```

`Confidence` rates the item's evidence. It follows the item's Evidence label (`references/workstreams.md`). `high` means `direct`. `medium` means `mixed` or `proxy`. `low` means `lab`, `inferred`, or `insufficient`, unless the item gives a reason. `lab` is `low` because a lab run is not field data. It does not show what users of the URL see. The Priority line repeats the item's Confidence. The prose item copies it as `confidence`.

The validator and the fill script (`scripts/fill-audit-html.mjs`) check these parts:

- The item title is the `###` text. It has no final period.
- `Severity:` is one of the four words. The item has one `Plan: P<n>` that names an entry in `## Plan`.
- The paragraph is the item text. The fill script rejects an empty paragraph, and an empty title or evidence.
- Every CLI `fail` or `warn` id, and every blocker as `blocker:<id>`, appears in backticks in `audit-report.md`.

### Loopback target

When the audited host is loopback (`localhost`, `*.localhost`, `127.0.0.0/8`, `::1`), the `Target:` line ends with `(dev server)`, and the `CrUX:` evidence-limit line is `insufficient`. The CLI does not fire `blocker:no_https` on a loopback URL. The `https` Plan entry reads finding `discovery:https` and `discovery.httpsReadiness`. It names what breaks in production: insecure subresources and insecure absolute URLs (`warn` or `info`), and dev host URLs such as `localhost` in a canonical or `og:url` (`info`, with a check of the build config such as `SITE_URL`). Its Verify line is a production check. HSTS is not judged on a local URL. Technical foundations is scored without field CWV, with evidence `mixed`.

When `## What Is Wrong` or `## What To Improve` has no confirmed item, write the no-issue sentence from [Fixed sentences](#fixed-sentences).

`## Priority` orders the items the user should handle first. It lists the items in Plan order: the first line names the item of `P1`, the next line the item of `P2`, and so on. The Plan order formula is the only order, so Priority and Plan never disagree. Write one line per item in this form:

```markdown
1. [item title]. Severity: [critical | high | medium | low]. Confidence: [high | medium | low]. Plan: P[n]. [One sentence.]
```

- `[item title]` equals the `###` title of one item in `## What Is Wrong` or `## What To Improve`, character for character. The fill script rejects a line whose title matches no item.
- `Severity` and `Plan` match that item.
- The sentence is required. The fill script rejects an empty one.
- The number sets the order, and it follows the Plan ids. The validator rejects a Plan id that comes before the one on the previous line. Item titles do not end with a period.

## Plan

`## Plan` holds one entry per root cause, in the order below. Each entry is a level-3 heading with the Plan id and the action title, then these fields as a list:

```markdown
### P1. [action title]

- Severity: [critical | high | medium | low]. Phase: [1 | 2 | 3]. Effort: [S | M | L]. Impact: [high | medium | low] (SEO, GEO, both, or security). Owner: [dev | content | SEO].
- Evidence: [direct | proxy | lab | mixed | inferred | insufficient]. This is the evidence label of the item the entry fixes.
- Horizon: [quick win | medium term | strategic].
- Stage: [crawl | trust | structure | depth | extraction].
- Source: [CLI id in backticks, or `GSC: <slice>`, or `judgment: <reason>`].
- Fix kind: [markup | header | config | schema | content | gsc | judgment].
- Location: [the words "audited URL" in the report language, or a context role, plus a selector, element, template, or response header].
- Current → target: [current value] → [target value].
- Why: [why this matters for SEO or GEO, in one sentence].
- Fix: [what to change, in one to three sentences].
- Decision: [`none.` | Option A: ... Option B: ... Default: A, because ... (localize the entire line — Portuguese: `Opção A: ... Opção B: ... Padrão: A, porque ...`; Spanish: `Opción A: ... Opción B: ... Predeterminado: A, porque ...`)].
- Example: [a fenced code block under this field, or `not needed.`].
- Depends on: [P<n>, or `none`].
- Verify: [`<finding id or payload field>` is `<expected>`. | <command>: `<target>` contains `<expected>`. | manual: <what to check>.]
- Verify: [one more line for each other CLI id that Source keeps.]
```

Plan ids number the entries in Plan order: the first entry is `P1`, the next `P2`, with no gap. The validator rejects an id out of sequence.

Effort is `S` for a change in one file or one template, `M` for a change across templates or a service, `L` for a change that needs a content or product decision first. Horizon is `quick win` when effort is `S`, impact is `high`, and evidence is `direct`. It is `strategic` when effort is `L`. Otherwise it is `medium term`. Impact is `high` when the fix moves a blocker, an indexing signal, or the main answer on the page. It is `medium` for a snippet, trust, or structure signal. It is `low` for hygiene. The label in parentheses names what the fix moves: `SEO`, `GEO`, `both`, or `security`. A fix whose Source cites only `security:*` ids (CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, and the advisory headers) is `Impact: low (security)`: it does not change what search or an AI system reads, even when it moves the technical component. The validator enforces that label.

Decision is required when the fix depends on a choice, such as which URL is canonical, which hreflang locale to use, or which price is right. Name both options and the default with its reason. Write `none.` when the fix needs no choice.

Every `problem` row in `## Checks` maps to a Plan entry via its `Plan` column (`P<n>`), or its entry lists its slug in backticks, or its note starts with `No action:` (`Sem ação:` in Portuguese) and gives the reason (for example a page type that makes the check moot). Because the `Plan` column already carries `P<n>`, do not repeat `See P<n>.` or `Ver P<n>.` inside the `Note` cell. The validator rejects a `problem` row with none of the three.

A Plan entry holds one root cause. The validator rejects an entry that joins unrelated fixes:

- Its `Source:` CLI ids map to slugs of different workstream sections (the slug table in [`cli-facts.md`](cli-facts.md#page-check-findings), the sections in [`workstreams.md`](workstreams.md)).
- A `problem` row points at the entry by its Plan id, the entry `Source:` holds only CLI ids, none of them maps to that row's slug, and the entry does not name the slug in backticks. For example, `expertise` with `See P11.`, where `P11` keeps only `security:*` ids. Give that fix its own entry. `citability-statistics` and `citability-uniqueness` count only on a page with real numeric claims, as [`workstreams.md`](workstreams.md) says.

`Source:` and the item's `CLI ids:` list only the CLI ids the fix keeps. An id that the fix leaves out (for example a header the Decision does not set, or `citability:page-score` on a single-block opening rewrite) is not in `Source:` or `CLI ids:`, and its Recurrence line reads `Plan: none.` with the reason. A Recurrence line `Plan: P<n>` names an id that entry `P<n>` lists in `Source:`, and the validator rejects any other. Each CLI id in `Source:` needs a `- Verify:` line of the same entry that checks it: the Verify target is that id, or the line names the id in backticks (for example ``manual: the owner picks a COEP policy, and `security:cross-origin-embedder-policy` is `pass` after the deploy.``). Write one `- Verify:` line per kept id. The validator rejects a kept id with no Verify line. For example, a fix that sets COOP and COEP keeps both ids and has two Verify lines. A fix that sets only COOP keeps only that id, and the COEP Recurrence line reads `Plan: none.` with the reason.

A project context source that the report uses (an ADR, a repo doc) is listed in `Evidence used:`. The validator rejects an `ADR-<n>` in the report that `Evidence used:` does not name.

Owner is `dev` for code, headers, and config, `content` for words on the page, and `SEO` for titles, descriptions, and structure decisions that need a person to choose.

The example rule: a fix whose change is markup, an HTTP header, server config, or schema needs an example, at any severity. Build the snippet from payload values (see the fields named in [`cli-facts.md`](cli-facts.md)). Do not invent a value. When the payload does not carry a value the snippet needs, write the value as a placeholder in angle brackets and name the missing value in the Fix line. A JSON-LD example shows the whole node the payload knows, not a fragment. For a `Product`, that is the full `Product` node with its `offers` object. Each value the payload does not carry is a placeholder in angle brackets, for example `<priceCurrency>`. A JSON-LD value from the page writes `<` as `\u003c`, so the value cannot close the `<script>` element. The validator counts `<script` and `</script` in each fenced block, and they must match. The body of a JSON-LD `<script>` in an example holds no `<` at all. A content fix uses `not needed.` for Example, except when the finding needs replacement text. A `critical` or `high` content fix always has an Example: replacement text built from facts already on the page, or a placeholder that names the missing value. Only `medium` and `low` content fixes may use `not needed.`. A citability answer block is one case. Then Example holds that replacement text in a fenced block, built from facts already on the page. A GSC or judgment fix uses `not needed.` for Example.

Order uses this formula. Phase is `1` when severity is `critical` or `high`, or when impact is `high` and effort is `S`. Otherwise phase is `2` when impact is `high` or `medium`. Otherwise phase is `3`. Stage is the audit stage order: `crawl` for crawl fixes, `trust` for trust and rendering fixes, `structure` for title, structure, and schema fixes, `depth` for depth, authorship, and entity fixes, and `extraction` for extraction-format fixes. Plan order is phase, then stage, then impact (`high`, `medium`, `low`), then effort (`S`, `M`, `L`). When an entry depends on another, the dependency comes first.

### Verify

Each Plan `Verify:` line and each Re-audit checklist line name one check, never the command. An entry has one Verify line per kept CLI id, so it can have several. The binary and the URL live only in the Re-audit command lines. Use one of these forms:

- `` `<target>` is `<expected>`. `` reads the primary `audit` of the audited URL.
- ``seo-check <role>: `<target>` is `<expected>`.`` reads the `seo-check` of the context URL that has that role in `## Sample Coverage`.
- ``gsc: `<target>` is `<expected>`.`` reads a Search Console command. The validator does not check its value.
- `contains` in place of `is` checks that a list holds the value. `audited-url` as the value means the audited URL, compared by `pageKey`. For example: ``seo-check homepage: `internalLinkIndex` contains `audited-url`.``
- `manual: <what to check>.` for a judgment fix that no finding id or payload field measures, for example `manual: the source line links the primary report.`

Prefer the grammar to `manual:`. A `manual:` line that covers a kept CLI id states the status that id reaches after the fix, in backticks (`` `citability:citation-ready` is `pass` ``). Never use `` `citability:page-score` is `pass` `` for a localized single-block edit (such as rewriting only the opening paragraph) on a page with 3+ blocks and a low mean score (`< 55`), because changing one block cannot raise the multi-block mean to `>= 70`; verify `` `citability:citation-ready` is `pass` `` or a `manual:` opening-block check instead. The validator rejects a `manual:` line that names a kept id with no `pass`, `info`, `warn`, or `fail` after it, such as ``manual: `citability:page-score` is re-evaluated.`` When the fix may not reach that status, leave the id out of `Source:` and give its Recurrence line `Plan: none.` with the reason. A `manual:` line that only checks a CLI id the entry keeps in `Source:` is the grammar line: write `` `citability:citation-ready` is `pass`. ``, not ``manual: `citability:citation-ready` shows at least one ready block.`` The validator rejects a `manual:` line that starts with a kept id, has no other backticked span, and joins no second condition (`, and`, `, e`, or `;`).

`<target>` is a finding id (`meta:title`), a blocker as `blocker:<id>`, or a payload field path (`social.openGraph.title`, `images.items[].alt`). The validator looks the path up from the payload root, then `discovery`, then `discovery.auditedPage`. `<expected>` is a finding status (`pass`, `info`, `warn`, `fail`), `present`, `absent`, a number, `true`, `false`, or a literal value. Free text may follow the period, for example `Run after the deploy.`

The validator rejects a target the payload of that command does not have (for example `attribution`), and a target that already has the expected value (for example `content:hero-image` is `pass` while the finding already passes). Such a check proves nothing. Pick the value the fix changes, or write `manual:`.

## Re-audit

`## Re-audit` says how to check the result. It has two parts. The first part lists the commands, one line each, and each command appears once. List the public command, because the site owner reads this report: `searchunit`, or `npx --yes @searchunit/cli` when `searchunit` is not on `PATH`. This holds when the run used a local dev build (`bun <repo>/src/index.ts`). That local path may appear only in a run note, never in a Re-audit command, and the validator rejects a `bun` command there:

- `<binary> audit "<URL>" --agent --silent` for the audited page.
- `<binary> seo-check "<URL>" --agent --silent` for each context URL that a Verify line reads: a `seo-check <role>:` line (the URL of that role in `## Sample Coverage`), or a `manual:` line that names another URL or a root path on the audited host (for example `/tag/widgets/`). The validator rejects such a Verify line when no public `seo-check` command with `--agent --silent` names that URL. `robots.txt`, the sitemap, `llms.txt`, and other `.txt` or `.xml` origin files come with the `audit` command.
- `<binary> gsc "<URL>" --agent --silent` when a Verify line reads Search Console.

A reader runs these commands, so the validator accepts only this form: the binary, one read command (`audit`, `seo-check`, `geo-check`, `meta-check`, `schema-check`, `robots-check`, `llms-txt-check`, `security-headers`, or `gsc` with a subcommand), and one `http` or `https` URL in double quotes with no `$`, backtick, backslash, `!`, `'`, or space. `gsc` may take more URLs, and `gsc check` takes none. Then only these flags, with values the CLI accepts: `--agent`, `--silent`, `--json`, `--no-color`, `--fail-on fail|warn` (not on `gsc`), `--format` or `-f` with `json` or `table` (`html` and `markdown` only on `audit`, `seo-check`, and `geo-check`), `--max-bytes` with a number and an optional `kb` or `mb`, and `--init-date` and `--end-date` as `YYYY-MM-DD` (only on `gsc`). `-o` and `--output` write a file, so they are refused. Write each command line as `` - `<command>` ``. The first backticked span of a command line is the command. Any other span that runs something (a program name first, `$(`, `&&`, `||`, a pipe to a shell, a destructive bare word like `reboot` or `dd`, or whitespace, a quote, a backslash, or any of `;` `&` `|` `<` `>` `$` `(` `)` `{` `}` `[` `]` `*` `?` `!` `~` `%` `^` `=`) must be a read command too. A finding id or a payload field path such as `meta:description` or `internalLinks[].href` is not runnable. The second part is the checklist. Write one line per Verify line, with the Plan id and that Verify value:

```markdown
- P1: `meta:title` is `pass`.
- P2: seo-check homepage: `internalLinkIndex` contains `audited-url`.
- P3: manual: the source line links the primary report.
```

Every Verify line has one checklist line with the same value, so an entry with two Verify lines has two checklist lines. The validator rejects a Verify line with no checklist line. A checklist line holds no command and no URL. A check that needs a second run after a deploy says so after the period.

## Checks

`## Checks` (in the report language: `labels.sections.checks`) has one row for each slug that `node <skill-dir>/scripts/check-audit-report.mjs --slugs` prints. Each printed slug is one row. The JSON files keep the result tokens (`observed`, `not observed`, `insufficient`), defined once in [`workstreams.md`](workstreams.md) under Shared order: `observed` means the problem condition is present. The markdown shows each token as its `labels.enums.result` label in the report language:

| Token            | English (`en`)   | Portuguese (`pt`) | Spanish (`es`) |
| ---------------- | ---------------- | ----------------- | -------------- |
| `not observed`   | `ok`             | `ok`              | `ok`           |
| `observed`       | `problem`        | `problema`        | `problema`     |
| `insufficient`   | `no data`        | `sem dados`       | `sin datos`    |
| `not applicable` | `not applicable` | `não se aplica`   | `no aplica`    |

`not applicable` is valid only on `gbp-nap`, when the business type is not local. The validator rejects a raw token in the Result cell. `Evidence` (`labels.enums.evidence`), `Plan` (`P<n>` or `labels.values.none`), and `Basis` (`labels.enums.basis`) use the run label map. The table columns come from `labels.columns` (`slug`, `result`, `evidence`, `plan`, `basis`, `note`):

```markdown
| Slug                   | Result | Evidence | Plan | Basis | Note                |
| ---------------------- | ------ | -------- | ---- | ----- | ------------------- |
| `title-meta-alignment` | ok     | direct   | none | rule  | Title and H1 agree. |
```

The note is one sentence. Do not repeat `See P<n>.` / `Ver P<n>.` in the Note cell when the `Plan` column already carries `P<n>`. For a CLI `fail` or `warn` that a workstream dismissed, the note cites the finding id in backticks, for example `links:status`. A row that comes from `checks-prefill.json` keeps its result and evidence, words its note from `facts`, and includes every `mention` string verbatim. When `merged.json` sets `reuseNote: true` and `previous.lang` matches the run language, reuse `previous.note` verbatim. A row that differs from a `rule` or `band` prefill row sets `basis` to `override` (or `verified` after step 5) and explains why in 3+ words.

## Search Console

`## Search Console` copies the rows in [`google-data.md`](google-data.md), as markdown tables. A row written as loose `a | b` text fails the validator. When `gsc: not used`, the section is the reason sentence and ends with the evidence-limitation sentence from [Fixed sentences](#fixed-sentences).

## Evidence Limits

`## Evidence Limits` copies the six evidence-limit lines from the workstream returns. Write each of these lines without a list marker, with its label first and a colon after it, then the result as a report label of [Checks](#checks), for example `Backlinks: no data. This run does not fetch an off-page source.` or `Backlinks: sem dados. Esta execução não busca uma fonte fora da página.` The validator matches each line from its first character, so a line that starts with a dash and a space fails. The labels and the result wording live in [`workstreams.md`](workstreams.md). When `discovery.renderedPage.status` is not `ok`, add one sentence saying the rendered-only checks are `insufficient` and naming `discovery.renderedPage.reason`. When `lighthouse.status` is not `ok`, add one sentence saying the lab checks are `insufficient`, naming `lighthouse.reason`, and noting that lab checks require the `lighthouse` binary on `PATH` and a local Chrome install (do not tell the report reader to look up internal skill docs or a help command). When `lighthouse.reason` is `binary-missing` or `discovery.renderedPage.reason` is `chrome-missing`, add one line for each missing tool: `Lighthouse: <state>.` or `Chrome: <state>.`. The state is the one the brief records, in the report language: `not installed` (the tool is missing and this run did not need it), `declined`, `installed`, or `install failed <reason>` (Portuguese: `não instalado`, `recusado`, `instalado`, `falha na instalação <motivo>`). Never write `not needed` next to a sentence that says the tool did not run. Put those lines after the six lines. Then copy the brief `Verification:` line verbatim. The merge writes it in the report language. Its three counts cover the judgment slugs of [`verification.md`](verification.md). A Checks row that step 5 corrected keeps `Corrected in verification: <reason>` (`Corrigido na verificação:`) in its note. After them, one sentence states the Web: multimodal note from the brief. That note is observed visibility. On-site image and video citability stays on `multimodal-citability`. The next sentence is the method sentence from [Fixed sentences](#fixed-sentences), in the report language.

The next line is the `Cuts:` line from [`cli-facts.md`](cli-facts.md), copied with the tokens filled, in the report language (`Cortes:` with `completo` and `truncado` in Portuguese).

The last line is the readiness sentence from [Fixed sentences](#fixed-sentences).

## Fixed sentences

Write each fixed sentence in the report language. Use the English text for an English report and the Portuguese text for a Portuguese report. For another language, translate the English text and keep ids, field names, and numbers. The validator accepts the English or the Portuguese text of the first four sentences, word for word.

| Use                     | English                                                                                                                                          | Portuguese                                                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Outcome                 | `This report states no ranking, traffic, revenue, or citation outcome.`                                                                          | `Este relatório não afirma resultado de posição, tráfego, receita ou citação.`                                                                                              |
| Sample                  | `URLs outside this sample were not read.`                                                                                                        | `URLs fora desta amostra não foram lidas.`                                                                                                                                  |
| Contrast row            | `Contrast row: readiness of one competitor page, not a market benchmark.`                                                                        | `Linha de contraste: prontidão de uma página concorrente, não um benchmark de mercado.`                                                                                     |
| No previous run         | `No previous run. Recurrence is not measured.`                                                                                                   | `Nenhuma execução anterior. A recorrência não foi medida.`                                                                                                                  |
| Self-referential        | `This audit is self-referential. A competitor comparison needs a dedicated audit of that page or a tool such as Ahrefs, Semrush, or SimilarWeb.` | `Esta auditoria é autorreferente. Uma comparação com concorrente precisa de uma auditoria dedicada daquela página ou de uma ferramenta como Ahrefs, Semrush ou SimilarWeb.` |
| No issue                | `No confirmed issues found. Evidence limitation: [short note].`                                                                                  | `Nenhum problema confirmado. Limitação de evidência: [nota curta].`                                                                                                         |
| Search Console not used | `Evidence limitation: insufficient.`                                                                                                             | `Limitação de evidência: sem dados.`                                                                                                                                        |
| Readiness               | `Readiness scores stay the CLI numbers.`                                                                                                         | `As notas de prontidão são os números do CLI.`                                                                                                                              |

The method sentence, in English:

```txt
The sample judgment reads static HTML. When the HTML is a shell and discovery.renderedPage.mainText is set with status ok, that text is rendered evidence from the CLI. The internal link list is cut at 50. Outbound links are cut at 40. The audit probed the status of up to 25 same-site links. Outbound links are counted, never requested. Citability keeps the 12 highest scores and the 12 lowest scores outside that list. Besides the sample GET, the audit fetches robots.txt, llms.txt, up to 25 sitemap files, and a mobile snapshot of the page. The Chrome render and the Lighthouse lab load the page again when they run. With a CrUX key and a public URL, the CLI also queries the CrUX API. Lighthouse, when status is ok, is lab evidence from Chrome. Lighthouse failed audits do not change the readiness score.
```

The method sentence, in Portuguese:

```txt
O julgamento da amostra lê HTML estático. Quando o HTML é uma casca e discovery.renderedPage.mainText vem com status ok, esse texto é evidência renderizada do CLI. A lista de links internos é cortada em 50. Os links de saída são cortados em 40. A auditoria testou o status de até 25 links do mesmo site. Os links de saída são contados, nunca requisitados. A citabilidade guarda as 12 maiores notas e as 12 menores fora dessa lista. Além do GET da amostra, a auditoria busca robots.txt, llms.txt, até 25 arquivos de sitemap e um snapshot mobile da página. O render no Chrome e o laboratório Lighthouse carregam a página de novo quando rodam. Com uma chave CrUX e uma URL pública, o CLI também consulta a API CrUX. O Lighthouse, com status ok, é evidência de laboratório do Chrome. Auditorias reprovadas no Lighthouse não mudam a nota de prontidão.
```

## Report language labels

Every structural string that the skill writes — headings (`sections`), field labels (`fields`), Checks columns (`columns`), enum values (`enums`: `result`, `evidence`, `severity`, `confidence`, `impact`, `impactScope`, `effort`, `owner`, `horizon`, `stage`, `fixKind`, `recurrence`, `changeKind`, `basis`, `band`, `hashState`, `deltaCause`, `cut`, `install`, `gsc`, `scopeLevel`, `template`, `trust`), short markers (`values`: `none`, `notNeeded`, `notMeasured`, `notCounted`, `notAvailable`, `notSampled`, `assumption`, `optional`, `verifyFirst`, `item`, `emptyList`), `Verify:` grammar (`verify`: `is`, `contains`, `manual`), brand part names (`brandParts`), evidence-limit labels (`evidenceLimits`), and HTML UI strings (`ui`, `dataKeys`) — comes from the run label map `$WORK/labels.json`.

`scripts/labels.mjs --lang "<BCP 47 tag>" --work "$WORK"` writes `$WORK/labels.json` from the built-in maps in `labels/en.json`, `labels/pt.json`, and `labels/es.json`. For any other language, the writer writes `$WORK/labels.json` with the same keys as `labels/en.json` and `"lang": "<BCP 47 tag>"`, and `labels.mjs` checks completeness and uniqueness within each parsed group.

Keep these untranslated in every report language:

- CLI finding and blocker ids (`meta:title`, `blocker:no_https`), finding `code` values (`meta.title.length`), payload field paths (`auditedPage.title`), `http_<n>` codes, and raw Google Search Console inspection values (`PASS`, `NEUTRAL`, etc.). When a status/reason code such as `binary-missing` or `not_found` appears in prose, word it in the report language or put it in backticks.
- JSON result and enum tokens inside `checks-prefill.json`, `returns/*.json`, `verification/*.json`, and `merged.json` (`observed`, `not observed`, `insufficient`, `not applicable`, `critical`, `direct`, `quick win`, etc.).
- Template tokens in `Cuts:` (`main`, `sitemap`, `links`, `outbound`, `headings`, `images`, `citability`, `llms`, `render`, `lighthouse`), paired with `labels.enums.cut` (`complete`/`truncated` in `en`, `completo`/`truncado` in `pt`, `completo`/`truncado` in `es`), and `ok` or backticked `` `<status> <reason>` `` for `render`/`lighthouse`.
- The `Lighthouse:` and `Chrome:` labels for install lines, paired with `labels.enums.install` (`not installed`, `declined`, `installed`, `install failed <reason>` in the report language).

The validator (`scripts/check-audit-report.mjs`) reads `$WORK/labels.json`, checks every heading, field, column, enum, `Verify:` operator, and `Cuts:`/`Verification:`/install line against it, and runs `scripts/language-check.mjs` across prose strings in `audit-report.md` to reject sentences written in another built-in language.
