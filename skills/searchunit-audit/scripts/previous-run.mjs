import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rulesVersion } from './audit-sections.mjs';
import { CHECK_RESULTS } from './audit-vocabulary.mjs';
import { pageKey } from './page-key.mjs';

// Finds the previous saved run of a URL and writes its CLI payload to --out (sample.md Previous run).
// A report folder keeps only audit-report.md and audit-report.html, so the payload comes from the
// audit-data JSON that the fill embeds in the HTML. That JSON does not keep findings. Finding id,
// severity, title, and detail are read from the Findings table in audit-report.md, which is the
// complete record. An older folder that still holds cli-audit.json is read from that file, and its
// findings stay when the markdown has no Findings table.
// With --checks-out, the Checks rows of that report (prose `checks` in the same audit-data JSON) go
// to that file as { rulesVersion, lang, checks, items }, so a run whose text hash matches can list each
// check whose result changed. Each row is { slug, result, evidence, basis, note, factsHash }; a legacy
// row whose result is a report label reads as its token, and a missing field is null. `items` are the
// { title, severity } of the What Is Wrong and What To Improve items, so an item whose severity changed
// on the same text needs a typed reason. `rulesVersion` is the skill rules version that the fill
// embedded, and `lang` the report language tag, or null for an older report.
// Stdout: {"dir":"<root>/<name>/","source":"cli-audit.json"|"audit-report.html"}, or {"dir":null}.
// With --checks-out, stdout also has "checks": the number of rows written (0 when none), and
// "rulesChanged": true or false against this skill's rules version, or null when the old report has none.
// With --cli <this run's cli-audit.json>, stdout also has "diff": the previousDiff facts of the
// `Previous run:` and `Delta:` lines (null without a previous run). The writer writes both lines from
// it. The diff also goes to --diff-out (default previous-diff.json next to --out).
// Usage: previous-run.mjs --root <docs/searchunit-audit> --url <url> --exclude <run folder name> --out <file> [--checks-out <file>] [--cli <file>] [--diff-out <file>]
const RUN_NAME = /^(\d{4}-\d{2}-\d{2}_\d{2}-\d{2})(?:-(\d+))?$/;
const AUDIT_DATA = /<script type="application\/json" id="audit-data">([\s\S]*?)<\/script>/;
const FINDING_SEVERITY = new Set(['fail', 'warn', 'pass', 'info']);
const args = process.argv.slice(2);

function argValue(name) {
  const index = args.indexOf(name);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? null : value;
}

// Run folder names, newest first: by the timestamp, then by the numeric suffix (no suffix is 1).
export function runOrder(names) {
  return names
    .map((name) => ({ name, match: name.match(RUN_NAME) }))
    .filter((entry) => entry.match)
    .sort(
      (a, b) =>
        b.match[1].localeCompare(a.match[1]) || Number(b.match[2] ?? 1) - Number(a.match[2] ?? 1),
    )
    .map((entry) => entry.name);
}

// One markdown table row, with `\|` kept as a pipe inside a cell.
function splitMdRow(line) {
  const cells = [];
  let current = '';

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '\\' && next === '|') {
      current += '|';
      index += 1;
    } else if (char === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current.trim());

  return cells.filter((cell, index) => cell !== '' || (index !== 0 && index !== cells.length - 1));
}

// Finding rows of the Technical Appendix. The first cells are the CLI severity and the backticked id.
// The heading is localized, so the row shape is the signal. An empty list means the file has no table.
export function appendixFindings(markdown) {
  const findings = [];

  for (const line of String(markdown).split('\n')) {
    const trimmed = line.trim();

    if (!trimmed.startsWith('|')) continue;

    const cells = splitMdRow(trimmed);
    const severity = cells[0];
    const id = cells[1]?.replace(/^`|`$/g, '') ?? '';

    if (!FINDING_SEVERITY.has(severity) || !id.includes(':')) continue;

    findings.push({
      id,
      severity,
      title: cells[2] ?? '',
      detail: cells[3] ?? '',
    });
  }

  return findings;
}

// The markdown appendix is the source of truth for findings. A folder without that table keeps the
// findings already on the payload (a legacy cli-audit.json).
function withMarkdownFindings(dir, cli) {
  const path = join(dir, 'audit-report.md');

  if (!existsSync(path)) return cli;

  const findings = appendixFindings(readFileSync(path, 'utf8'));

  if (findings.length === 0) return cli;

  return { ...cli, findings };
}

// The CLI payload of one run folder, or null when the folder has none that parses.
export function runPayload(dir) {
  try {
    const json = join(dir, 'cli-audit.json');

    if (existsSync(json)) {
      return {
        cli: withMarkdownFindings(dir, JSON.parse(readFileSync(json, 'utf8'))),
        source: 'cli-audit.json',
      };
    }

    const html = join(dir, 'audit-report.html');
    const data = existsSync(html) ? readFileSync(html, 'utf8').match(AUDIT_DATA)?.[1] : null;
    const parsed = data == null ? null : JSON.parse(data);
    const checks = Array.isArray(parsed?.prose?.checks) ? parsed.prose.checks : [];
    const items = ['wrong', 'improve']
      .flatMap((key) => (Array.isArray(parsed?.prose?.[key]) ? parsed.prose[key] : []))
      .filter((item) => typeof item?.title === 'string')
      .map(({ title, severity }) => ({ title, severity: severity ?? null }));

    const version = typeof parsed?.rulesVersion === 'string' ? parsed.rulesVersion : null;
    const lang = typeof parsed?.prose?.lang === 'string' ? parsed.prose.lang : null;

    return parsed?.cli == null
      ? null
      : {
          cli: withMarkdownFindings(dir, parsed.cli),
          checks,
          items,
          rulesVersion: version,
          lang,
          source: 'audit-report.html',
        };
  } catch {
    return null;
  }
}

// Comparable text-hash pair: prefers `mainTextSha256` when both payloads carry it so
// cookie-banner or sidebar changes outside main content do not break comparisons.
export function textHashPair(previous, current) {
  const prevMain = page(previous).mainTextSha256 ?? null;
  const currMain = page(current).mainTextSha256 ?? null;

  if (prevMain != null && currMain != null) {
    return [prevMain, currMain];
  }

  return [page(previous).visibleTextSha256 ?? null, page(current).visibleTextSha256 ?? null];
}

// True when both payloads carry the same comparable text hash for the audited page.
export function textHashMatches(previous, current) {
  const [before, after] = textHashPair(previous, current);

  return before != null && before === after;
}

// The report items ({ title, severity }) of a previous-checks.json value, or [] when it has none.
export function previousItems(value) {
  return Array.isArray(value?.items) ? value.items : [];
}

function previousCheck(row) {
  const known = CHECK_RESULTS.has(row.result) || row.result === 'not applicable';

  return {
    slug: row.slug,
    result: known ? row.result : null,
    evidence: row.evidence ?? null,
    basis: row.basis ?? null,
    note: row.note ?? null,
    factsHash: row.factsHash ?? null,
  };
}

// The rows of a previous-checks.json value: { rulesVersion, lang, checks }, or an older bare array.
export function previousChecksRows(value) {
  const rows = Array.isArray(value) ? value : value?.checks;

  if (!Array.isArray(rows)) return null;

  return rows.filter((row) => row != null && typeof row === 'object').map(previousCheck);
}

// The row of one slug in a previous-checks.json value, or null.
export function previousCheckRow(value, slug) {
  return previousChecksRows(value)?.find((row) => row.slug === slug) ?? null;
}

// The report language tag of a previous-checks.json value, or null for an older one.
export function previousChecksLang(value) {
  return typeof value?.lang === 'string' ? value.lang : null;
}

// The skill rules version of a previous-checks.json value, or null when it has none.
export function previousRulesVersion(value) {
  return typeof value?.rulesVersion === 'string' ? value.rulesVersion : null;
}

// The checks whose result changed between the previous rows (or a previous-checks.json value) and
// a list of { slug, result } rows.
export function changedChecks(previous, current) {
  const before = new Map((previousChecksRows(previous) ?? []).map((row) => [row.slug, row.result]));

  return (current ?? [])
    .filter((row) => before.has(row.slug) && before.get(row.slug) !== row.result)
    .map((row) => ({ slug: row.slug, from: before.get(row.slug), to: row.result }));
}

// True when a change reason only repeats the row note (user-report.md Check changes).
export function reasonCopiesNote(reason, note) {
  const squash = (text) =>
    String(text ?? '')
      .replace(/\s+/g, ' ')
      .replace(/[.\s]+$/, '')
      .trim()
      .toLowerCase();
  const said = squash(reason);
  const body = squash(note);

  return said !== '' && body !== '' && (body.startsWith(said) || said.startsWith(body));
}

const KINDS = ['overview', 'geo', 'seo'];
const page = (cli) => cli?.discovery?.auditedPage ?? {};
const kindValue = (cli, kind) => cli?.kindScores?.[kind]?.value;

// The page fields the Previous run line compares, in the order of that line.
export function pageFields(cli) {
  const p = page(cli);

  return {
    title: p.title ?? null,
    h1: Array.isArray(p.headings?.h1) ? p.headings.h1.join(' ') : null,
    words: p.wordCount ?? null,
    canonical: p.canonicalUrl ?? null,
  };
}

// Signed readiness changes, current minus previous: { overview, geo, seo } as numbers.
export function readinessDelta(previous, current) {
  return Object.fromEntries(
    KINDS.map((kind) => [kind, (kindValue(current, kind) ?? 0) - (kindValue(previous, kind) ?? 0)]),
  );
}

export const PAGE_UNCHANGED_CAUSE = 'page unchanged; extraction or scoring changed';

// The cause token of the Delta line (the run map `enums.deltaCause` gives the report label). With an
// equal text hash the page did not change, so a difference came from the CLI (extraction or
// scoring), or from field data (CrUX).
export function deltaCause(previous, current) {
  const before = pageFields(previous);
  const after = pageFields(current);
  const fieldsDiffer = Object.keys(before).some((key) => before[key] !== after[key]);
  const numbersDiffer = Object.values(readinessDelta(previous, current)).some((n) => n !== 0);
  const cruxDiffers =
    JSON.stringify(previous?.discovery?.crux ?? null) !==
    JSON.stringify(current?.discovery?.crux ?? null);

  if (textHashMatches(previous, current)) {
    if (fieldsDiffer) return PAGE_UNCHANGED_CAUSE;
    if (!numbersDiffer) return 'no change';

    return cruxDiffers ? 'data freshness' : PAGE_UNCHANGED_CAUSE;
  }

  const hashes = textHashPair(previous, current);

  if (hashes[0] != null && hashes[1] != null) return 'page change';
  if (fieldsDiffer) return 'page change';

  return numbersDiffer ? 'data freshness' : 'no change';
}

// The text hash state of the previous run against this one: `matches`, `changed`, or `absent`
// (the previous payload has neither mainTextSha256 nor visibleTextSha256).
export function hashState(previous, current) {
  const [before] = textHashPair(previous, current);

  if (before == null) return 'absent';

  return textHashMatches(previous, current) ? 'matches' : 'changed';
}

const readiness = (cli) =>
  Object.fromEntries(KINDS.map((kind) => [kind, kindValue(cli, kind) ?? null]));

// The facts of the `Previous run:` and `Delta:` lines (user-report.md Previous run). The writer
// writes both lines from it in the report language, and the validator checks them against it.
// `items` are the { title, severity } of the previous report items. Null when no previous run exists.
export function previousDiff(dir, previous, current, items = []) {
  if (previous == null) return null;

  const before = pageFields(previous);
  const after = pageFields(current);
  const field = (key) => ({
    before: before[key],
    after: after[key],
    same: before[key] != null && before[key] === after[key],
  });
  const cliBefore = previous?.cliVersion ?? null;
  const cliAfter = current?.cliVersion ?? null;

  return {
    dir,
    hash: hashState(previous, current),
    readiness: { before: readiness(previous), after: readiness(current) },
    delta: readinessDelta(previous, current),
    cause: deltaCause(previous, current),
    blockersBefore: (previous.blockers ?? []).map((blocker) => blocker.id),
    fields: {
      title: field('title'),
      h1: field('h1'),
      words: field('words'),
      canonical: field('canonical'),
    },
    cliVersion: {
      before: cliBefore,
      after: cliAfter,
      changed: cliAfter != null && cliBefore !== cliAfter,
    },
    items,
  };
}

export function previousRun(root, url, exclude) {
  if (!existsSync(root)) return null;

  const names = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== exclude)
    .map((entry) => entry.name);

  for (const name of runOrder(names)) {
    const found = runPayload(join(root, name));

    if (found?.cli?.url != null && pageKey(found.cli.url) === pageKey(url)) {
      return { dir: `${join(root, name)}/`, ...found };
    }
  }

  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = argValue('--root');
  const url = argValue('--url');
  const out = argValue('--out');
  const checksOut = argValue('--checks-out');
  const cliPath = argValue('--cli');

  if (root == null || url == null || out == null) {
    process.stderr.write(
      'Usage: previous-run.mjs --root <docs/searchunit-audit> --url <url> --exclude <run folder name> --out <file> [--checks-out <file>] [--cli <file>] [--diff-out <file>]\n',
    );
    process.exitCode = 1;
  } else {
    const found = previousRun(root, url, argValue('--exclude'));
    const checks = previousChecksRows(found?.checks ?? []);
    const summary = found ? { dir: found.dir, source: found.source } : { dir: null };

    if (found) writeFileSync(out, `${JSON.stringify(found.cli, null, 1)}\n`);
    if (found && checksOut != null && checks.length > 0) {
      const value = {
        rulesVersion: found.rulesVersion ?? null,
        lang: found.lang ?? null,
        checks,
        items: found.items ?? [],
      };

      writeFileSync(checksOut, `${JSON.stringify(value, null, 1)}\n`);
    }

    if (checksOut != null) {
      summary.checks = checks.length;
      summary.rulesChanged =
        found?.rulesVersion == null ? null : found.rulesVersion !== rulesVersion();
    }

    if (cliPath != null) {
      const current = JSON.parse(readFileSync(cliPath, 'utf8'));
      const diff = found ? previousDiff(found.dir, found.cli, current, found.items ?? []) : null;
      const diffOut = argValue('--diff-out') ?? join(dirname(out), 'previous-diff.json');

      writeFileSync(diffOut, `${JSON.stringify(diff, null, 1)}\n`);
      summary.diff = diff;
    }

    process.stdout.write(`${JSON.stringify(summary)}\n`);
  }
}
