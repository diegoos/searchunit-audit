# Verification

Read this at step 5. Three fresh subagents give the judgment of step 4 a second reading 1:1 with the auditors before synthesis. The CLI, the prefill, and the step 7 validator already check the rest, so a verifier reads only the un-prefilled judgment rows and findings of its sections (skipping `basis: "previous"` rows kept unchanged on matching page text).

| Verifier    | Sections                                           | Personas                                |
| ----------- | -------------------------------------------------- | --------------------------------------- |
| `page-text` | content and citability                             | the verifier text of that section       |
| `on-page`   | on-page and spam                                   | the verifier text of that section       |
| `technical` | technical, schema and entity, geo, platform, brand | the verifier text of the three sections |

Each verifier takes the **verifier** text of each of its sections from [`personas.md`](personas.md), and applies the persona of a row's section to that row.

## Inputs

Give each verifier the prompt in [`dispatch.md`](dispatch.md#prompt): its packet `$WORK/packets/verify-<verifier>.json`, `$WORK/brief.md`, `$WORK/returns/<worker>.json` for each auditor of its sections, this file, and the line ranges of its sections in [`workstreams.md`](workstreams.md). The packet holds the payload fields, the CLI checks, the prefill rows, the context fields, and the Search Console paths of its sections. A verifier reads only those files and writes its return. It runs no command that writes, installs, or fetches, and it opens no URL.

## Judgment slugs

The CLI cannot decide these rows: the result depends on reading the page text, comparing pages, or weighing intent. For each one, judge the row from the payload first, with the slug rule in [`workstreams.md`](workstreams.md). Then compare with the auditor's row — or, when the slug already came prefilled in the packet (`prefill` with `basis: "rule"`), compare with that prefill row instead of expecting a duplicate row in `returns/<worker>.json`: result polarity (`observed` means the problem condition is present), evidence label, and note. Never mark a prefilled `basis: "rule"` row as `corrected` solely because the auditor omitted it; list it in `confirmedRows` when the prefill result and evidence match the payload.

- `technical`: `http-status-robots`, `canonical`, `js-rendering`
- `on-page and spam`: `title-meta-alignment`, `html-lang`, `hidden-text`, `intent`, `query-answer`, `internal-links`, `image-alt`, `freshness-dates`, `discover-editorial`, `helpful-content`, `site-reputation`
- `content and citability`: `promise-delivery`, `experience`, `expertise`, `authoritativeness`, `trustworthiness`, `citability-answer-block`, `citability-self-containment`, `citability-structure`, `citability-statistics`, `citability-uniqueness`, `citability-attribution`, `promotional-language`, `claim-proof`, `multimodal-citability`, `site-identity`, `thin-pages`, `ecommerce-product`, `local-readiness`
- `schema and entity`: `schema-type-match`, `schema-visible-fields`, `schema-template-type`, `schema-deprecated`
- `geo, platform, brand`: `fetch-vs-citation`, `platform-perplexity`, `platform-gemini`, `platform-claude`

## Findings

For each finding of its sections, the verifier confirms what only a reader can tell:

- the quote shows the claim it backs;
- a note that says only one field has a value (`só`, `only`) is true: no other field of that object shares the value;
- the severity follows the rubric in [`user-report.md`](user-report.md);
- `current` matches the payload field it names;
- `example` and the replacement text add no fact the page does not state;
- `verify` names a target the payload has and a value the fix changes, or `manual:`, with one value per CLI id the fix keeps; a `manual:` value that only checks a kept CLI id is the grammar value `` `<id>` is `pass`. ``, and a `manual:` value that names a kept id states the status it reaches (`pass`, `info`, `warn`, or `fail`); when an entry has a `Decision` with a `Default` option, its `verify` lines match only what the `Default` option changes (do not require a CLI id that the `Default` option omits); a localized single-block rewrite (e.g. rewriting only the opening paragraph) never claims `` `citability:page-score` is `pass` `` when the page has 3 or more blocks and a low mean score (`< 55`) — correct it to `` `citability:citation-ready` is `pass` `` or `manual:` on the opening block;
- editorial findings never propose rewriting or changing words inside direct quotes from interviewees/sources, and press-conference or original-interview reporting by the outlet itself is not flagged for lacking an outbound source link when the named speaker/event is credited in prose;
- `fix_key` is set when the same change fixes a finding of another slug, and it uses a key from [`workstreams.md`](workstreams.md#shared-fixes).

## Return schema

Write one JSON file, `$WORK/verification/<verifier>.json`. Write every `reason` in the report language from `$WORK/brief.md` / `$WORK/labels.json` (keeping CLI ids, payload fields, and codes in backticks), because `render-report-md.mjs` prints `reason` directly in the final `Checks` note. List confirmed slugs and finding ids in `confirmedRows` / `confirmedFindings`, and put only `corrected`, `insufficient`, or `dropped` entries in `rows` / `findings`:

```json
{
  "verifier": "page-text | on-page | technical",
  "confirmedRows": ["<confirmed judgment slug>"],
  "rows": [
    {
      "item": "<judgment slug>",
      "verdict": "corrected | insufficient",
      "result": "<final result>",
      "evidence": "<final evidence label>",
      "reason": "<one sentence that cites the field or quotes the page>"
    }
  ],
  "confirmedFindings": ["<confirmed finding id>"],
  "findings": [
    {
      "id": "<finding id from the return>",
      "verdict": "corrected | dropped",
      "changes": { "<field>": "<new value>" },
      "reason": "<one sentence>"
    }
  ]
}
```

Give one row per judgment slug of its sections, and one entry per finding of its sections. `corrected` gives the full corrected row, or each changed finding field in `changes`. `insufficient` means the run files cannot decide the row, so its result becomes `insufficient`. `dropped` means the finding has no support in the run files. A dropped finding of a CLI `fail` or `warn` becomes a dismissed note that cites the id.

## Applying the verdicts

`scripts/merge-returns.mjs` applies the verdicts ([`dispatch.md`](dispatch.md#merge)). The verifier's verdict wins. A `corrected` row takes the verifier's result and evidence, sets `basis: "verified"`, and records `verification: { verdict: "corrected", reason }` so the writer notes the correction in the Checks note in the report language. An `insufficient` row becomes `insufficient`, sets `basis: "verified"`, and records `verification: { verdict: "insufficient", reason }`. A `corrected` finding takes each field in `changes`. The merge writes `verification: { confirmed, corrected, insufficient, total }` in `merged.json`, and the writer formats the `Verification:` line in the report language using `$WORK/labels.json` (`Verification: <n> confirmed, <n> corrected, <n> insufficient.` in English; `Verificação: <n> confirmadas, <n> corrigidas, <n> sem dados.` in Portuguese). Copy it into the brief. The three counts cover the judgment slugs above, so they add up to the number that `check-audit-report.mjs --judgment-slugs` prints.

A `citability-answer-block` row that the prefill decided from the opening score band stays as it is: the validator rejects a result against the band. A row that starts from the previous run (`basis: "previous"`) changes only with a reason. A `corrected` or `insufficient` verdict on it becomes a `correction` line under `### Check changes`, with your reason.

When the harness cannot run subagents, verify inline as [`dispatch.md`](dispatch.md#inline-fallback) says, the `page-text` verifier first. Judge each judgment row from the packet before you reread the return row.
