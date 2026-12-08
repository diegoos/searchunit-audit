# HTML report & Technical Appendix

Read this file after `audit-report.md` passes [`user-report.md`](user-report.md) validation. The Markdown report is the single source of truth for prose and the complete technical dossier. Do not write `audit-prose.json` — `fill-audit-html.mjs` parses `audit-report.md` directly.

## Fill command

`$SKILL` is the skill root. `$RUN` is the report folder. `$WORK` is the work directory. Use absolute paths.

```bash
node "$SKILL/scripts/fill-audit-html.mjs" \
  --template "$SKILL/template/index.html" \
  --md "$RUN/audit-report.md" \
  --cli "$WORK/cli-audit.json" \
  --labels "$WORK/labels.json" \
  --merged "$WORK/merged.json" \
  --out "$RUN/audit-report.html"
```

The script exits 0 after:

1. Parsing `audit-report.md` using `labels.json` (`--labels`, else `labels.json` next to `--cli` or `--md`, else built-in `en`).
2. Backfilling `checks[].factsHash`, `basis`, and `plan` from `merged.json` and computing Brand authority scores when measured.
3. Appending `## Technical Appendix` (Page & Lab, Crawlers, Security Headers, CLI Findings) to `audit-report.md` idempotently (pass `--no-appendix` to skip).
4. Writing the self-contained `audit-report.html` (inline CSS/JS, system fonts, offline CSP, `<html lang>` set, and `#audit-data` embedded for `previous-run.mjs`). The HTML findings come from the CLI payload. `#audit-data` does not keep `findings`. The next run reads finding id and severity from the Findings table in `audit-report.md`.

## HTML layout

The HTML report is an executive, scannable summary with a 2-column layout and sticky TOC:

1. **Result (`#readiness`)**: Overall, SEO, GEO, and Brand authority scores (when measured), component breakdown, fail/warn/ok/blocker count links, and reading context.
2. **Key signals (`#signals`)**: Compact KPI cards for Indexation, CrUX / Lighthouse lab (including p75 LCP, INP, and CLS when CrUX field metrics exist), AI Crawlers summary, and Search Console summary.
3. **Diagnosis (`#diagnosis`)**: `What is wrong` and `What to improve` cards with severity, evidence, confidence, affected scope, quote, and link to the Action plan item.
4. **Action plan (`#actions`)**: Priority-ordered cards (`P1`, `P2`, ...) showing ID, title, badges (severity, phase, effort, impact, owner), concise Why and Fix, plus a collapsible `Details` fold with `Current → target` and `Location`. Code snippets, `Verify`, `Source`, `Decision`, and `Depends on` stay in `audit-report.md`.
5. **Recurrence (`#recurrence`, conditional)**: Rendered when `audit-report.md` includes `## Recurrence` or `### Check changes`.
6. **What works (`#works`)**: Compact list of strengths (omitted when empty).
7. **Technical data (`#technical`)**: Collapsible `<details class="fold">` (closed by default; auto-opens on TOC or severity-count navigation) containing Crawlers, Security Headers, Sample, Search Console tables (when present in `audit-report.md`), and searchable/filterable CLI Findings (`#findings`).
8. **Scope and limits (`#limits`)**: Outcome notice, evidence limits, cuts, and pointer to `audit-report.md` for full checks, code examples, and re-audit verification commands.
