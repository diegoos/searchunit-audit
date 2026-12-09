import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  findingSlugMatcher,
  judgmentSlugs,
  rulesVersion,
  workstreamSections,
  workstreamSlugs,
} from './audit-sections.mjs';
import {
  answerBlockBand,
  EXAMPLE_KINDS,
  findingLevel,
  isLoopbackUrl,
  NOT_APPLICABLE_SLUGS,
  OPENING_ANSWER_KINDS,
  openingAnswerBlock,
  SITE_TYPE_BANDS,
} from './audit-vocabulary.mjs';
import { brandAuthorityScore, overallWithBrand } from './brand-authority.mjs';
import { checkLabels, enumLabel, enumToken, primaryTag } from './labels.mjs';
import { pageKey } from './page-key.mjs';
import { parsePriorityLine, stripTechnicalAppendix } from './parse-audit-md.mjs';
import { foreignSentences } from './language-check.mjs';
import {
  changedChecks,
  previousChecksRows,
  previousDiff,
  previousItems,
  previousRulesVersion,
  reasonCopiesNote,
  textHashMatches,
} from './previous-run.mjs';

// Checks an audit-report.md against the run data: the CLI payload, the run label map, and, when
// present, merged.json, context-facts.json, checks-prefill.json, and the previous run.
// It checks facts, not phrasing: every heading, field label, enum value, and marker comes from the
// run label map (labels.json), and the writer words every sentence in the report language.
// `--slugs` prints the workstream slugs, and `--judgment-slugs` the step 5 judgment slugs.
// Without them, exit 1 means the report failed. Defaults next to --cli: labels.json (required),
// merged.json, context-facts.json, checks-prefill.json, gsc-inspect.json. --previous-checks
// defaults to previous-checks.json next to --previous.
const USAGE =
  'Usage: check-audit-report.mjs --slugs | --judgment-slugs | --md <audit-report.md> --cli <cli-audit.json> [--labels <labels.json>] [--merged <merged.json>] [--context <context-facts.json>] [--prefill <checks-prefill.json>] [--previous <previous cli-audit.json>] [--previous-checks <previous-checks.json>] [--gsc-inspect <gsc-inspect.json>]';
const REFERENCES = new URL('../references/', import.meta.url);
const args = process.argv.slice(2);
// Report sections in order (user-report.md), by label map key.
const SECTION_KEYS = [
  'sampleCoverage',
  'recurrence',
  'whatWorks',
  'whatIsWrong',
  'whatToImprove',
  'priority',
  'plan',
  'reaudit',
  'checks',
  'searchConsole',
  'evidenceLimits',
];
const ITEM_SECTIONS = ['whatIsWrong', 'whatToImprove'];
const CHECK_COLUMNS = ['slug', 'result', 'evidence', 'plan', 'basis', 'note'];
// Preamble lines with no check of their own beyond being there.
const PREAMBLE_FIELDS = [
  'auditDate',
  'target',
  'scope',
  'market',
  'sample',
  'evidenceUsed',
  'expectedBand',
  'searchConsole',
  'previousRun',
  'delta',
  'query',
  'indexation',
];
const ITEM_FIELDS = ['severity', 'evidence', 'confidence', 'cliIds', 'affected'];
const PLAN_FIELDS = [
  'evidence',
  'horizon',
  'stage',
  'source',
  'fixKind',
  'location',
  'currentTarget',
  'why',
  'fix',
  'decision',
  'example',
  'dependsOn',
  'verify',
];
// These rows depend on the query. An assumed query makes their evidence insufficient.
const QUERY_SLUGS = ['intent', 'query-terms', 'query-answer'];
// user-report.md ## Order formula: within a phase, stage, then impact, then effort.
const IMPACT_RANK = { high: 0, medium: 1, low: 2 };
const STAGE_RANK = { crawl: 0, trust: 1, structure: 2, depth: 3, extraction: 4 };
const EFFORT_RANK = { S: 0, M: 1, L: 2 };
// A missing tool needs one Evidence Limits line with its install state (references/sample.md).
const INSTALL_TOOLS = [
  ['Lighthouse', (cli) => cli.lighthouse?.reason === 'binary-missing'],
  ['Chrome', (cli) => cli.discovery?.renderedPage?.reason === 'chrome-missing'],
];
// Checks that read non-text data. With an equal text hash, `data` fits only when that data differs.
// Search Console files are not in the previous payload, so those slugs accept `data`.
const NON_TEXT_DATA = {
  crux: (payload) => payload?.discovery?.crux ?? null,
  'lighthouse-lab': (payload) => payload?.lighthouse ?? null,
};
const GSC_DATA_SLUGS = new Set(['cannibalization', 'measurement', 'url-inspection']);
const CUT_TOKENS = [
  'main',
  'sitemap',
  'links',
  'outbound',
  'headings',
  'images',
  'citability',
  'llms',
];
const MAX_LOW_ENTRIES = 6;
// A quote with fewer than three letters or digits matches almost any payload, so it proves nothing.
const MIN_QUOTE_LETTERS = 3;
// CLI codes that the writer words in the report language or puts in backticks. Blocker ids are
// added from cli-facts.md. `http_<n>` and `x:y` ids are matched by pattern.
const CLI_CODES = [
  'binary-missing',
  'chrome-missing',
  'not-requested',
  'too_large',
  'needs_improvement',
  'not_found',
  'no_data',
  'invalid_url',
  'missing_api_key',
  'token-missing',
  'token-invalid',
  'scopes-not-readonly',
  'gsc-scope-missing',
  'quota-project-missing',
  'quota-project-invalid',
  'credentials-invalid',
  'no-property',
  'bad-url',
  'http-error',
];
// Single-word CLI status codes. Outside code they are English words, so only a report in another
// language rejects them.
const ENGLISH_CODES =
  /(?<![\p{L}\p{N}_-])(?:present|missing|skipped|absent|blocked|allowed|restricted|completed|timeout)(?![\p{L}\p{N}_-])/giu;
// Page fields whose literal value a quote that follows the backticked field name must be.
const ATTRIBUTED_FIELD =
  /`(title|metaDescription|headings\.h1|social\.openGraph\.title|social\.openGraph\.description)`[\s:]*(?:"([^"\n]+)"|\u{201C}([^\u{201C}\u{201D}\n]+)\u{201D})/gu;
// A backticked payload path, a short gap with no backtick, and a backticked literal.
const VALUE_CLAIM =
  /`([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*|\[\d*\])*)`([^`\n]{0,20})`(null|true|false|-?\d+(?:\.\d+)?)`/gu;

const wordCount = (text) =>
  String(text ?? '')
    .split(/\s+/)
    .filter(Boolean).length;
const dropPeriod = (text) =>
  String(text ?? '')
    .trim()
    .replace(/\.$/, '')
    .trim();
// True when two label texts are equal, case and trailing period aside.
const sameLabel = (a, b) => dropPeriod(a).toLowerCase() === dropPeriod(b).toLowerCase();

const BEFORE_WORD = /[\p{L}\p{N}_-]$/u;
const AFTER_WORD = /^[\p{L}\p{N}_-]/u;

function hasWord(text, word) {
  const haystack = String(text ?? '').toLowerCase();
  const needle = String(word ?? '').toLowerCase();

  if (!needle) return false;

  let pos = haystack.indexOf(needle);

  while (pos !== -1) {
    if (
      !BEFORE_WORD.test(haystack.slice(0, pos)) &&
      !AFTER_WORD.test(haystack.slice(pos + needle.length))
    ) {
      return true;
    }

    pos = haystack.indexOf(needle, pos + 1);
  }

  return false;
}

function numberCount(text, value) {
  const haystack = String(text ?? '');
  const needle = String(value ?? '');

  if (!needle) return 0;

  let count = 0;
  let pos = haystack.indexOf(needle);

  while (pos !== -1) {
    const before = haystack[pos - 1] ?? '';
    const after = haystack[pos + needle.length] ?? '';

    if (!/[\d.]/.test(before) && !/\d/.test(after)) {
      count += 1;
      pos = haystack.indexOf(needle, pos + needle.length);
    } else {
      pos = haystack.indexOf(needle, pos + 1);
    }
  }

  return count;
}

function argValue(name) {
  const index = args.indexOf(name);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? null : value;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// An explicit path must exist. Otherwise the file next to the CLI JSON is read when it exists.
function readOptional(explicit, fallback) {
  if (explicit != null) return readJson(explicit);

  return existsSync(fallback) ? readJson(fallback) : null;
}

// Splits lines into blocks at each heading that starts with `prefix`. Fenced code is skipped.
function splitBy(lines, prefix) {
  const blocks = [];
  let current = null;
  let fenced = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;

    if (!fenced && line.startsWith(prefix)) {
      current = { title: line.slice(prefix.length).trim(), lines: [] };
      blocks.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }

  return blocks;
}

function splitRow(line) {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim());
}

// Table rows of a block: the header first, the separator rows dropped.
function tableRows(lines) {
  return lines
    .filter((line) => line.trim().startsWith('|'))
    .map(splitRow)
    .filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell)));
}

// The value after `<label>:` on the first line that starts with it, with its index, or null.
function fieldLine(lines, label) {
  const prefix = `${label}:`;
  const index = lines.findIndex((line) => line.trim().startsWith(prefix));

  return index === -1 ? null : { index, value: lines[index].trim().slice(prefix.length).trim() };
}

// The values of every `- <label>:` line.
function listValues(lines, label) {
  const prefix = `- ${label}:`;

  return lines
    .map((line) => line.trim())
    .filter((line) => line.startsWith(prefix))
    .map((line) => line.slice(prefix.length).trim());
}

function readRef(name) {
  return readFileSync(new URL(name, REFERENCES), 'utf8');
}

// The report split by the label map: the preamble (before the first ## heading), the sections by
// key, the heading order, and every line outside fenced code with its section key.
function parseReport(md, L) {
  const lines = md.split('\n');
  const keyOf = new Map(Object.entries(L.sections).map(([key, title]) => [title, key]));
  const blocks = splitBy(lines, '## ');
  const sections = new Map();

  for (const block of blocks) {
    const key = keyOf.get(block.title);

    if (key != null && !sections.has(key)) sections.set(key, block.lines);
  }

  const first = lines.findIndex((line) => line.startsWith('## '));
  const body = [];
  let fenced = false;
  let section = 'preamble';

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (line.startsWith('## ')) section = keyOf.get(line.slice(3).trim()) ?? line.slice(3).trim();
    body.push({ line, section });
  }

  return {
    lines,
    sections,
    order: blocks.map((block) => keyOf.get(block.title) ?? null).filter(Boolean),
    preamble: first === -1 ? lines : lines.slice(0, first),
    body,
  };
}

const sectionLines = (report, key) => report.sections.get(key) ?? [];
const trimmedLines = (lines) => lines.map((line) => line.trim()).filter(Boolean);

const VERIFY_CHECK_LINE =
  /^(?:(audit|seo-check [a-z][a-z0-9-]*|gsc(?: [a-z-]+)?):\s+)?`([^`]+)`\s+(.+)$/u;

function parseVerifyCheck(line, L) {
  const m = String(line ?? '').match(VERIFY_CHECK_LINE);

  if (!m) return null;

  const [, scope, target, afterField] = m;
  const ops = [L.verify.is, L.verify.contains].sort((a, b) => b.length - a.length);

  for (const opLabel of ops) {
    if (!afterField.startsWith(`${opLabel} \``)) continue;

    const rest = afterField.slice(opLabel.length + 2);
    const endTick = rest.indexOf('`');

    if (endTick === -1) continue;

    const expected = rest.slice(0, endTick);
    const tail = rest.slice(endTick + 1);

    if (!tail.startsWith('.')) continue;

    return { command: scope, target, opLabel, expected, tail: tail.slice(1) };
  }

  return null;
}

// The Verify grammar of the run language.
function verifyPatterns(L) {
  const manualPrefix = `${L.verify.manual}:`;

  return {
    parseCheck: (line) => parseVerifyCheck(line, L),
    isCheck: (line) => parseVerifyCheck(line, L) !== null,
    isManual(line) {
      const text = String(line ?? '');

      return (
        text.startsWith(manualPrefix) &&
        /^\s*\S+(?:\s+\S+){2,}/u.test(text.slice(manualPrefix.length))
      );
    },
    template: `"\`<finding id or payload field>\` ${L.verify.is} \`<expected>\`." or "${L.verify.manual}: <what to check>."`,
  };
}

function checkStructure(report, { L, cli }, problems) {
  const f = L.fields;
  const title = `# ${L.title}: ${cli.url}`;

  if (report.lines.find((line) => line.trim() !== '')?.trim() !== title) {
    problems.push(`title must read "${title}"`);
  }
  for (const key of SECTION_KEYS) {
    if (!report.sections.has(key)) problems.push(`missing ## ${L.sections[key]}`);
  }

  const seen = [...new Set(report.order)].filter((key) => SECTION_KEYS.includes(key));

  if (seen.join() !== SECTION_KEYS.filter((key) => seen.includes(key)).join()) {
    problems.push(
      `sections out of order. Order: ${SECTION_KEYS.map((key) => L.sections[key]).join(', ')}`,
    );
  }
  for (const key of PREAMBLE_FIELDS) {
    if (fieldLine(report.preamble, f[key]) == null) problems.push(`missing ${f[key]}: line`);
  }

  const date = fieldLine(report.preamble, f.auditDate)?.value;

  if (date != null && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    problems.push(`${f.auditDate}: write the date as YYYY-MM-DD`);
  }

  const scope = fieldLine(report.preamble, f.scope)?.value;
  const page = L.enums.scopeLevel.page;
  const scored = cli.discovery?.auditScope?.pagesScored ?? 1;

  if (scope != null && !scope.toLowerCase().startsWith(`${page.toLowerCase()}.`)) {
    problems.push(`${f.scope}: the line starts with "${page}."`);
  } else if (scope != null && numberCount(scope, scored) === 0) {
    problems.push(
      `${f.scope}: name the ${scored} scored page(s) (discovery.auditScope.pagesScored)`,
    );
  }

  const gsc = fieldLine(report.preamble, f.searchConsole)?.value;

  if (gsc != null && !Object.values(L.enums.gsc).some((label) => sameLabel(gsc, label))) {
    problems.push(
      `${f.searchConsole}: write "${L.enums.gsc.used}" or "${L.enums.gsc['not used']}"`,
    );
  }
}

// Readiness line order is overview / geo / seo, with the band labels of kindScores in that order.
function checkReadiness(report, { L, cli }, problems) {
  const f = L.fields;
  const prefix = `${f.cliReadiness}:`;
  const line = report.preamble.find((text) => text.startsWith(prefix)) ?? '';
  const found = line.startsWith(prefix)
    ? line
        .slice(prefix.length)
        .match(
          /^\s*(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)\s*\(([^()/]+?)\s*\/\s*([^()/]+?)\s*\/\s*([^()/]+?)\)\./u,
        )
    : null;

  if (found == null) {
    problems.push(`missing ${f.cliReadiness} line (numbers, then band labels in parentheses)`);

    return;
  }

  const kinds = ['overview', 'geo', 'seo'];

  kinds.forEach((kind, index) => {
    const value = Number(found[index + 1]);
    const label = found[index + 4];
    const score = cli.kindScores?.[kind];
    const expectedValue = kind === 'overview' ? cli.scores?.overall : score?.value;
    const expectedLabel =
      score?.band != null ? enumLabel(L, 'band', score.band) : (score?.label ?? null);

    if (expectedValue != null && value !== expectedValue) {
      problems.push(`${f.cliReadiness} ${kind} ${value} differs from the payload ${expectedValue}`);
    }
    if (expectedLabel != null && label !== expectedLabel) {
      problems.push(`${f.cliReadiness} ${kind} label "${label}" must be "${expectedLabel}"`);
    }
  });
}

// The Confidence line starts with the band of scores.confidence.
function checkConfidence(report, { L, cli }, problems) {
  const f = L.fields;
  const line = fieldLine(report.preamble, f.confidence)?.value;
  const token = line == null ? null : enumToken(L, 'confidence', line.split('.')[0]);

  if (token == null) {
    problems.push(
      `missing or malformed ${f.confidence} line (starts with ${Object.values(L.enums.confidence).join(', ')})`,
    );
  } else if (token !== cli.scores?.confidence) {
    problems.push(
      `${f.confidence} ${token} differs from scores.confidence ${cli.scores?.confidence}`,
    );
  }
}

// The Expected band line holds the site type band ("<low>-<high>", or `none`) and the siteType
// token. The intake type agency is accepted only when the CLI siteType is Undefined.
function checkExpectedBand(report, { L, cli }, problems) {
  const f = L.fields;
  const line = fieldLine(report.preamble, f.expectedBand)?.value;

  if (line == null) return;

  const siteType = cli.discovery?.siteType ?? 'Undefined';
  const band =
    siteType !== 'agency' && Object.hasOwn(SITE_TYPE_BANDS, siteType)
      ? SITE_TYPE_BANDS[siteType]
      : null;
  const holds = (range, type) =>
    (range == null ? hasWord(line, L.values.none) : line.includes(`${range[0]}-${range[1]}`)) &&
    hasWord(line, type);
  const agency = siteType === 'Undefined' && holds(SITE_TYPE_BANDS.agency, 'agency');

  if (!holds(band, siteType) && !agency) {
    problems.push(
      `${f.expectedBand}: the line holds ${band == null ? `"${L.values.none}"` : `"${band[0]}-${band[1]}"`} and the site type ${siteType}`,
    );
  }
}

function parseBrandPartsText(partsText, L) {
  const p = L.brandParts;
  const partEntries = [
    ['presence', p.presence],
    ['sameAs', p.sameAs],
    ['reviews', p.reviews],
    ['mentions', p.mentions],
  ];
  const segments = partsText.split(', ');

  if (segments.length !== partEntries.length) return null;

  const parts = {};

  for (let i = 0; i < partEntries.length; i += 1) {
    const [key, label] = partEntries[i];
    const partPrefix = `${label} `;

    if (!segments[i].startsWith(partPrefix)) return null;

    const val = segments[i].slice(partPrefix.length);

    if (/^\d+$/.test(val)) {
      parts[key] = Number(val);
    } else if (val === 'n/a' || val === L.values.notAvailable) {
      parts[key] = null;
    } else {
      return null;
    }
  }

  return parts;
}

function parseBrandSummaryLine(line, L) {
  const f = L.fields;
  const prefix = `${f.brandAuthority}:`;

  if (typeof line !== 'string' || !line.startsWith(prefix)) return null;

  const rest = line.slice(prefix.length).trim();

  if (rest === `${L.values.notMeasured}.`) return { measured: false };

  const m = rest.match(/^(\d+) \(([^)]+)\)\. (.+)$/u);

  if (!m) return null;

  const [, score, partsText, tail] = m;
  const overallPrefix = `${f.overallWithBrand}: `;

  if (!tail.startsWith(overallPrefix)) return null;

  const overallMatch = tail.slice(overallPrefix.length).match(/^(\d+)\.$/);
  const parts = overallMatch ? parseBrandPartsText(partsText, L) : null;

  if (!parts) return null;

  return { measured: true, score, parts, overall: overallMatch[1] };
}

// The brand score and the overall with brand are recomputed from the parts on the line. The line
// right after it is the outcome notice. Returns the parts (null when not measured), or undefined
// when the line is unusable.
function checkBrandAuthority(report, { L, cli }, problems) {
  const f = L.fields;
  const index = report.lines.findIndex((line) => line.startsWith(`${f.brandAuthority}:`));
  const brand = index === -1 ? null : parseBrandSummaryLine(report.lines[index], L);
  const next = index === -1 ? '' : (report.lines[index + 1] ?? '').trim();
  const labels = Object.values(f).map((label) => `${label}:`);

  if (
    index !== -1 &&
    (next === '' || /^[#|-]/.test(next) || labels.some((l) => next.startsWith(l)))
  ) {
    problems.push(
      `missing the outcome notice: the line right after ${f.brandAuthority} says the report states no ranking, traffic, revenue, or citation outcome`,
    );
  }
  checkBrandRow(report, L, brand, problems);
  if (brand == null) {
    problems.push(
      `missing or malformed ${f.brandAuthority} line ("${L.values.notMeasured}." or the score, four parts, and ${f.overallWithBrand})`,
    );

    return undefined;
  }
  if (!brand.measured) return null;

  const { score, parts, overall } = brand;

  if (parts.presence == null) {
    problems.push(`${f.brandAuthority}: presence must be 0-100 when web search runs`);

    return undefined;
  }
  if (Object.values(parts).some((value) => value != null && value > 100)) {
    problems.push(`${f.brandAuthority}: parts must be 0-100 or ${L.values.notAvailable}`);

    return undefined;
  }

  const expected = brandAuthorityScore(parts);

  if (Number(score) !== expected) {
    problems.push(`${f.brandAuthority} ${score} differs from the parts, which give ${expected}`);
  }

  const expectedOverall = overallWithBrand(cli.scores?.breakdown, expected);

  if (expectedOverall == null) {
    problems.push(
      `${f.overallWithBrand} needs a scored CLI component. Write the brand line as ${L.values.notMeasured}`,
    );
  } else if (Number(overall) !== expectedOverall) {
    problems.push(
      `${f.overallWithBrand} ${overall} differs from the methodology-weighted overall ${expectedOverall}`,
    );
  }

  return parts;
}

// The component table has one brand row: score, 0.20, proxy when measured.
function checkBrandRow(report, L, brand, problems) {
  const f = L.fields;
  const row = report.lines.find(
    (line) => line.startsWith('|') && splitRow(line)[0] === f.brandAuthority,
  );

  if (row == null) {
    problems.push(`missing ${f.brandAuthority} row in the component table`);

    return;
  }
  if (brand == null) return;

  const cells = splitRow(row);
  const want = !brand.measured
    ? [L.values.notMeasured, L.values.notCounted, L.enums.evidence.insufficient]
    : [brand.score, '0.20', L.enums.evidence.proxy];

  if (cells.slice(1, 4).join('|') !== want.join('|')) {
    problems.push(`${f.brandAuthority} row must read ${want.join(', ')}`);
  }
}

// The CLI never fires blocker:no_https on a loopback target, so only the Target line is checked.
function checkLoopback(report, { L, cli }, problems) {
  if (!isLoopbackUrl(cli.url)) return;

  const target = fieldLine(report.preamble, L.fields.target)?.value ?? '';

  if (!target.includes('(dev server)')) {
    problems.push(`${L.fields.target} line needs (dev server) for a loopback target`);
  }
}

// ---- Checks table -------------------------------------------------------------------------

function parseCheckRow(cells, L) {
  const [slugCell = '', result = '', evidence = '', plan = '', basis = '', ...rest] = cells;
  const none = sameLabel(plan, L.values.none);

  return {
    cells,
    slugCell,
    slug: slugCell.replace(/`/g, '').trim(),
    resultLabel: result,
    result: enumToken(L, 'result', result),
    evidenceLabel: evidence,
    evidence: enumToken(L, 'evidence', evidence),
    planCell: plan,
    planNone: none,
    plans: none ? [] : plan.split(/\s*,\s*/).filter(Boolean),
    planOk: none || /^P\d+(?:,\s*P\d+)*$/.test(plan.trim()),
    basisLabel: basis,
    basis: enumToken(L, 'basis', basis),
    note: rest.join(' | ').trim(),
  };
}

function parseChecks(report, L, problems) {
  const [header, ...body] = tableRows(sectionLines(report, 'checks'));
  const columns = CHECK_COLUMNS.map((key) => L.columns[key]);

  if (header == null) {
    problems.push(`${L.sections.checks}: no table`);

    return [];
  }
  if (header.join(' | ') !== columns.join(' | ')) {
    problems.push(`${L.sections.checks}: the table header reads "| ${columns.join(' | ')} |"`);
  }

  return body.map((cells) => parseCheckRow(cells, L));
}

function checkCheckRows(rows, { L }, planIds, assumedQuery, problems) {
  const slugs = workstreamSlugs();
  const rowSlugs = rows.map((row) => row.slug);
  const results = Object.values(L.enums.result).join(', ');
  const evidence = Object.values(L.enums.evidence).join(', ');

  for (const slug of slugs) {
    if (!rowSlugs.includes(slug)) problems.push(`Checks: no row for slug ${slug}`);
  }
  for (const slug of new Set(rowSlugs)) {
    if (!slugs.includes(slug)) problems.push(`Checks: unknown slug ${slug}`);
  }
  rowSlugs.forEach((slug, index) => {
    if (rowSlugs.indexOf(slug) !== index) problems.push(`Checks: repeats slug ${slug}`);
  });

  for (const row of rows) {
    const name = `Checks ${row.slug}`;

    if (row.cells.length < CHECK_COLUMNS.length) {
      problems.push(`${name}: the row needs ${CHECK_COLUMNS.length} cells`);
    }
    if (!/^`[a-z][a-z0-9-]*`$/.test(row.slugCell))
      problems.push(`${name}: put the slug in backticks`);
    if (row.result == null) {
      problems.push(`${name}: result "${row.resultLabel}" must be one of ${results}`);
    } else if (row.result === 'not applicable' && !NOT_APPLICABLE_SLUGS.has(row.slug)) {
      problems.push(`${name}: ${row.resultLabel} fits only gbp-nap`);
    }
    if (row.evidence == null) {
      problems.push(`${name}: evidence "${row.evidenceLabel}" must be one of ${evidence}`);
    }
    if (row.basis == null) {
      problems.push(
        `${name}: basis "${row.basisLabel}" must be one of ${Object.values(L.enums.basis).join(', ')}`,
      );
    }
    if (!row.planOk) {
      problems.push(
        `${name}: Plan "${row.planCell}" must be P<n>, P<n>, P<n>, or ${L.values.none}`,
      );
    }
    for (const id of row.plans) {
      if (/^P\d+$/.test(id) && !planIds.has(id)) problems.push(`${name}: Plan ${id} has no entry`);
    }
    if (row.result === 'observed' && row.planNone && row.note === '') {
      problems.push(
        `${name}: a problem row with Plan ${L.values.none} needs a note that says why no fix is planned`,
      );
    }

    if (/\b(?:see|ver)\s+P\d+\b/i.test(row.note)) {
      problems.push(
        `${name}: omit redundant "See P<n>" / "Ver P<n>" from the Note column; the Plan column already carries the plan id`,
      );
    }
    if (assumedQuery && QUERY_SLUGS.includes(row.slug) && row.evidence !== 'insufficient') {
      problems.push(
        `${name}: the query is assumed, so the evidence is ${L.enums.evidence.insufficient}`,
      );
    }
  }
}

// Each Checks row carries the merged.json facts: result, evidence, basis, and the mention tokens in
// its note. A note whose facts did not change since the previous run (same report language) is the
// previous note.
function checkMergedRows(rows, merged, { L }, problems) {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));

  for (const want of Array.isArray(merged?.checks) ? merged.checks : []) {
    const row = bySlug.get(want?.slug);

    if (row == null) continue;

    const name = `Checks ${row.slug}`;

    for (const [key, group] of [
      ['result', 'result'],
      ['evidence', 'evidence'],
      ['basis', 'basis'],
    ]) {
      if (row[key] != null && want[key] != null && row[key] !== want[key]) {
        problems.push(
          `${name}: ${key} "${row[`${key}Label`]}", merged.json says "${enumLabel(L, group, want[key])}"`,
        );
      }
    }

    const plain = row.note.replace(/`/g, '');

    for (const token of Array.isArray(want.mention) ? want.mention : []) {
      if (!plain.includes(String(token))) {
        problems.push(`${name}: the note must name "${token}" (merged.json mention)`);
      }
    }
    if (
      want.reuseNote === true &&
      want.previous?.lang === L.lang &&
      typeof want.previous?.note === 'string' &&
      normalizeText(row.note) !== normalizeText(want.previous.note)
    ) {
      problems.push(
        `${name}: the facts did not change since the previous run, so the note is the previous note: "${want.previous.note}"`,
      );
    }
  }
}

// A row that differs from checks-prefill.json says why in its basis: override or verified for a
// rule or band row, judgment or verified for a previous row whose result changed.
function checkPrefill(rows, prefill, { L }, problems) {
  const bySlug = new Map(rows.map((row) => [row.slug, row]));

  for (const base of Array.isArray(prefill) ? prefill : []) {
    const row = bySlug.get(base?.slug);

    if (row == null || row.basis == null) continue;

    const previous = base.basis === 'previous';
    const differs = previous
      ? row.result !== base.result
      : row.result !== base.result || row.evidence !== base.evidence;
    const allowed = previous ? ['judgment', 'verified'] : ['override', 'verified'];

    if (differs && !allowed.includes(row.basis)) {
      problems.push(
        `Checks ${row.slug}: differs from checks-prefill.json (${base.result}, ${base.evidence}), so the basis is ${allowed.map((token) => enumLabel(L, 'basis', token)).join(' or ')}`,
      );
    }
  }
}

// ---- Plan, items, Priority ------------------------------------------------------------------

function stripOptionalPrefix(title, L) {
  const prefix = L.values.optional;

  if (title.slice(0, prefix.length).toLowerCase() !== prefix.toLowerCase()) return title;

  const rest = title.slice(prefix.length).match(/^\s*:\s*(.*)$/s);

  return rest ? rest[1] : title;
}

function isOptionalPlanTitle(title, L) {
  const afterId = title.match(/^P\d+\.\s*(.*)$/)?.[1];

  return afterId != null && stripOptionalPrefix(afterId, L) !== afterId;
}

function planEntry(block, L) {
  const f = L.fields;
  const id = block.title.match(/^(P\d+)\./)?.[1] ?? null;
  const text = block.lines.join('\n');
  const lines = block.lines.map((line) => line.trim());
  const one = (key) => listValues(lines, f[key])[0] ?? null;
  const head = lines.find((line) => line.startsWith(`- ${f.severity}:`)) ?? '';
  const headParts = head.replace(/^- /, '').split(/\.\s+/);
  const part = (key) => {
    const prefix = `${f[key]}:`;

    for (const segment of headParts) {
      const trimmed = segment.replace(/\.$/, '');

      if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length).trim();
    }

    return null;
  };
  const impact = part('impact');
  const scoped = impact?.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
  const phase = part('phase');
  const source = one('source') ?? '';

  return {
    id,
    title: block.title,
    text,
    lines,
    severity: enumToken(L, 'severity', part('severity')),
    phase: /^[123]$/.test(phase ?? '') ? Number(phase) : null,
    effort: enumToken(L, 'effort', part('effort')),
    impact: enumToken(L, 'impact', scoped?.[1] ?? impact),
    scope: enumToken(L, 'impactScope', scoped?.[2]),
    owner: enumToken(L, 'owner', part('owner')),
    evidence: enumToken(L, 'evidence', one('evidence')),
    horizon: enumToken(L, 'horizon', one('horizon')),
    stage: enumToken(L, 'stage', one('stage')),
    fixKind: enumToken(L, 'fixKind', one('fixKind')),
    source,
    sourceIds: [...source.matchAll(/`([^`]+)`/g)].map((match) => match[1]),
    decision: one('decision'),
    examples: listValues(lines, f.example),
    fixes: listValues(lines, f.fix),
    dependsOn: [...(one('dependsOn') ?? '').matchAll(/P\d+\b/g)].map((match) => match[0]),
    verifies: listValues(lines, f.verify),
  };
}

function expectedPhase({ severity, effort, impact }) {
  if (severity === 'critical' || severity === 'high') return 1;
  if (impact === 'high' && effort === 'S') return 1;
  if (impact === 'high' || impact === 'medium') return 2;

  return 3;
}

// quick win: small, high impact, and proven by a direct read. strategic: a large effort.
function expectedHorizon({ effort, impact, evidence }) {
  if (effort === 'S' && impact === 'high' && evidence === 'direct') return 'quick win';
  if (effort === 'L') return 'strategic';

  return 'medium term';
}

function compareOrder(a, b) {
  return (
    IMPACT_RANK[a.impact] - IMPACT_RANK[b.impact] || EFFORT_RANK[a.effort] - EFFORT_RANK[b.effort]
  );
}

function checkPlan(entries, ctx, problems) {
  const f = ctx.L.fields;
  let previousPhase = 0;
  let previous = null;
  const indexById = new Map(entries.map((entry, index) => [entry.id, index]));

  for (const [index, entry] of entries.entries()) {
    const label = entry.id ?? entry.title;
    const missing = ['severity', 'phase', 'effort', 'impact', 'owner']
      .filter((key) => entry[key] == null)
      .map((key) => f[key]);

    if (entry.id == null)
      problems.push(`${ctx.L.sections.plan} heading needs P<n>.: ${entry.title}`);
    else if (entry.id !== `P${index + 1}`) {
      problems.push(
        `${entry.id}: Plan ids number the entries in order, so this entry is P${index + 1}`,
      );
    }
    if (missing.length > 0) {
      problems.push(`${label}: missing or unknown ${missing.join(', ')} in the first line`);
      continue;
    }

    const expected = expectedPhase(entry);

    if (entry.phase !== expected) {
      problems.push(
        `${label}: ${f.phase} ${entry.phase}, but severity ${entry.severity}, impact ${entry.impact}, effort ${entry.effort} give ${f.phase} ${expected}`,
      );
    }
    if (entry.phase < previousPhase) {
      problems.push(
        `${label}: ${f.phase} ${entry.phase} follows ${f.phase} ${previousPhase}. Order by phase`,
      );
    }
    previousPhase = Math.max(previousPhase, entry.phase);

    // A dependency comes first. An entry that depends on the previous one may sort ahead of it.
    for (const dep of entry.dependsOn) {
      if (indexById.has(dep) && indexById.get(dep) > index) {
        problems.push(`${label}: depends on ${dep}, which comes later. A dependency comes first`);
      }
    }
    if (
      previous != null &&
      previous.phase === entry.phase &&
      !entry.dependsOn.includes(previous.id)
    ) {
      const stageOf = (item) => STAGE_RANK[item.stage] ?? 0;

      if (stageOf(entry) < stageOf(previous)) {
        problems.push(
          `${label}: stage ${entry.stage} follows ${previous.id} (stage ${previous.stage}) in phase ${entry.phase}. Order is stage, impact, then effort`,
        );
      } else if (stageOf(entry) === stageOf(previous) && compareOrder(entry, previous) < 0) {
        problems.push(
          `${label}: impact ${entry.impact}, effort ${entry.effort} follows ${previous.id} (impact ${previous.impact}, effort ${previous.effort}) in phase ${entry.phase}. Order is stage, impact, then effort`,
        );
      }
    }
    previous = entry;
    checkPlanFields(entry, ctx, problems);
  }
}

// A CLI id in backticks on the Source line: a finding id or `blocker:<id>`. `gsc:<slice>` and
// `judgment` are not CLI ids.
const CLI_ID = /^(?!judgment:|gsc:)[a-z][a-z0-9-]*:[A-Za-z0-9_.:-]+$/;
const STATUS_SPAN = /`(?:pass|info|warn|fail)`/;

const ENGLISH_DECISION = /^(?:Option [AB]:|Default:)|\bDefault:\s*[AB],?\s+because\b/i;

function isSingleBlockPageScoreVerify(entry, ctx) {
  const citability = ctx.cli?.discovery?.auditedPage?.citability;
  const totalBlocks = (citability?.blocks?.length ?? 0) + (citability?.weakBlocks?.length ?? 0);

  if (
    totalBlocks < 3 ||
    typeof citability?.page_score !== 'number' ||
    citability.page_score >= 55
  ) {
    return false;
  }

  const slugOf = findingSlugMatcher();
  const linked = new Set([
    ...entry.sourceIds.filter((id) => CLI_ID.test(id)).map((id) => slugOf(id)),
    ...(ctx.rows ?? []).filter((row) => row.plans.includes(entry.id)).map((row) => row.slug),
  ]);

  return (
    linked.has('citability-answer-block') &&
    !['citability-structure', 'citability-self-containment', 'citability-statistics'].some((s) =>
      linked.has(s),
    )
  );
}

function checkPlanFields(entry, ctx, problems) {
  const { L } = ctx;
  const f = L.fields;

  for (const key of PLAN_FIELDS) {
    if (!entry.lines.some((line) => line.startsWith(`- ${f[key]}:`))) {
      problems.push(`${entry.id}: missing field ${f[key]}:`);
    }
  }
  for (const verify of entry.verifies) {
    checkVerify(verify, `${entry.id}: ${f.verify}`, problems, ctx);
    const matched = ctx.verify.parseCheck(verify.trim());

    if (
      matched != null &&
      (matched.command ?? 'audit') === 'audit' &&
      matched.target === 'citability:page-score' &&
      matched.expected === 'pass' &&
      isSingleBlockPageScoreVerify(entry, ctx)
    ) {
      problems.push(
        `${entry.id}: rewriting one opening block cannot raise \`citability:page-score\` (${ctx.cli.discovery.auditedPage.citability.page_score}) to pass across blocks. Verify \`citability:citation-ready\` or a manual opening-block check instead`,
      );
    }
  }
  if (primaryTag(L.lang) !== 'en') {
    for (const decision of listValues(entry.lines, f.decision)) {
      if (ENGLISH_DECISION.test(decision)) {
        problems.push(
          `${entry.id}: ${f.decision} uses English boilerplate ("Option A / Default / because") in a ${L.lang} report`,
        );
      }
    }
  }
  checkVerifyCoverage(entry, ctx, problems);
  if (
    entry.sourceIds.length > 0 &&
    entry.sourceIds.every((id) => id.startsWith('security:')) &&
    (entry.impact !== 'low' || entry.scope !== 'security')
  ) {
    problems.push(
      `${entry.id}: a security header fix is ${f.impact}: ${L.enums.impact.low} (${L.enums.impactScope.security}). It does not change what search or an AI system reads`,
    );
  }
  if (EXAMPLE_KINDS.has(entry.fixKind) && !entry.text.includes('```')) {
    problems.push(`${entry.id}: fix kind ${entry.fixKind} needs a fenced example`);
  }
  if (
    entry.fixKind === 'content' &&
    ['critical', 'high'].includes(entry.severity) &&
    entry.examples.some((value) => sameLabel(value, L.values.notNeeded))
  ) {
    problems.push(`${entry.id}: a critical or high content fix needs an ${f.example}`);
  }
  if (entry.evidence == null) problems.push(`${entry.id}: ${f.evidence} must be an evidence label`);
  if (entry.stage == null) {
    problems.push(`${entry.id}: ${f.stage} must be ${Object.values(L.enums.stage).join(', ')}`);
  }
  if (entry.horizon == null) {
    problems.push(`${entry.id}: ${f.horizon} must be ${Object.values(L.enums.horizon).join(', ')}`);
  } else if (entry.effort != null && entry.impact != null) {
    const expected = expectedHorizon(entry);

    if (entry.horizon !== expected) {
      problems.push(
        `${entry.id}: ${f.horizon} ${enumLabel(L, 'horizon', entry.horizon)}, but effort ${entry.effort}, impact ${entry.impact}, evidence ${entry.evidence} give ${enumLabel(L, 'horizon', expected)}`,
      );
    }
  }
  checkExampleScripts(entry, problems);
}

// Low confidence turns each fix into a check to run first. Every Fix value starts with verifyFirst.
function checkVerifyFirst(entries, { L }, problems) {
  const prefix = `${L.values.verifyFirst}:`;

  for (const entry of entries) {
    if (entry.fixes.some((fix) => !fix.startsWith(prefix))) {
      problems.push(`${entry.id}: ${L.fields.fix} starts with "${prefix}" when confidence is low`);
    }
  }
}

const JSON_LD_SCRIPT = /<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script/gi;

// A value that holds `</script>` closes the example's script element early when a reader pastes it.
// A JSON-LD body needs no `<` at all: a value writes it as `\u003c`.
function checkExampleScripts(entry, problems) {
  for (const [block] of entry.text.matchAll(/```[\s\S]*?```/g)) {
    const opened = block.match(/<script\b/gi)?.length ?? 0;
    const closed = block.match(/<\/script/gi)?.length ?? 0;

    if (opened !== closed) {
      problems.push(
        `${entry.id}: example has ${opened} <script> and ${closed} </script>. Escape < in values as \\u003c`,
      );
    }
    for (const [, body] of block.matchAll(JSON_LD_SCRIPT)) {
      if (body.includes('<')) {
        problems.push(`${entry.id}: example JSON-LD holds <. Escape < in values as \\u003c`);
      }
    }
  }
}

// A manual Verify checks a kept id only when it states the status the id reaches after the id.
function verifyChecksId(verify, id, ctx) {
  const span = `\`${id}\``;

  if (ctx.verify.isCheck(verify)) return verify.includes(span);

  const at = verify.indexOf(span);

  return at !== -1 && STATUS_SPAN.test(verify.slice(at + span.length));
}

// Each CLI id that Source keeps has a Verify line of the same entry that checks it. A manual line
// whose only spans are a kept id and its status is the grammar line.
function checkVerifyCoverage(entry, ctx, problems) {
  const { L } = ctx;
  const kept = entry.sourceIds.filter((value) => CLI_ID.test(value));

  for (const id of kept) {
    const named = entry.verifies.some((verify) => verify.includes(`\`${id}\``));

    if (named && !entry.verifies.some((verify) => verifyChecksId(verify, id, ctx))) {
      problems.push(
        `${entry.id}: the manual ${L.fields.verify} names \`${id}\` but states no expected status. Write the status it reaches after the fix, or leave the id out of ${L.fields.source}`,
      );
    } else if (!named) {
      problems.push(
        `${entry.id}: ${L.fields.source} keeps \`${id}\`, but no ${L.fields.verify} line checks it. Add one ${L.fields.verify} line per kept id, or leave the id out and write its Recurrence line with ${L.fields.plan}: ${L.values.none} and the reason`,
      );
    }
  }
  for (const verify of entry.verifies) {
    if (!ctx.verify.isManual(verify)) continue;

    const spans = commandSpans(verify);

    if (
      spans.length === 2 &&
      kept.includes(spans[0]) &&
      ['pass', 'info', 'warn', 'fail'].includes(spans[1])
    ) {
      problems.push(
        `${entry.id}: the manual ${L.fields.verify} only checks \`${spans[0]}\`. Write the grammar line "\`${spans[0]}\` ${L.verify.is} \`${spans[1]}\`."`,
      );
    }
  }
}

// Returns the item blocks of What Is Wrong and What To Improve with their parsed fields.
function checkItems(report, ctx, planIds, problems) {
  const { L } = ctx;
  const f = L.fields;
  const items = [];
  const linked = new Set();

  for (const key of ITEM_SECTIONS) {
    for (const block of splitBy(sectionLines(report, key), '### ')) {
      const lines = block.lines.map((line) => line.trim());
      const value = (field) => listValues(lines, f[field])[0] ?? null;
      const name = `${L.sections[key]} "${block.title}"`;
      const item = {
        section: key,
        title: block.title,
        block,
        severity: enumToken(L, 'severity', value('severity')),
        evidence: enumToken(L, 'evidence', value('evidence')),
        confidence: enumToken(L, 'confidence', value('confidence')),
      };
      const refs = listValues(lines, f.plan)
        .map((text) => text.match(/^(P\d+)\b/)?.[1])
        .filter(Boolean);
      const cliIds = value('cliIds');
      const trust = value('trust');

      items.push(item);
      if (block.title.endsWith('.')) problems.push(`${name}: title ends with a period`);
      for (const field of ITEM_FIELDS) {
        if (value(field) == null) problems.push(`${name}: missing - ${f[field]}: line`);
      }
      if (value('severity') != null && item.severity == null) {
        problems.push(
          `${name}: ${f.severity} must be ${Object.values(L.enums.severity).join(', ')}`,
        );
      }
      if (value('evidence') != null && item.evidence == null) {
        problems.push(
          `${name}: ${f.evidence} must be ${Object.values(L.enums.evidence).join(', ')}`,
        );
      }
      if (value('confidence') != null && item.confidence == null) {
        problems.push(
          `${name}: ${f.confidence} must be ${Object.values(L.enums.confidence).join(', ')}`,
        );
      }
      if (trust != null && enumToken(L, 'trust', trust) == null) {
        problems.push(`${name}: ${f.trust} must be ${Object.values(L.enums.trust).join(', ')}`);
      }
      if (!lines.some((line) => line !== '' && !line.startsWith('- '))) {
        problems.push(`${name}: no sentence`);
      }
      // A judgment-only item has no CLI id. It is at most medium; critical needs a Trust line and a
      // direct quote.
      if (cliIds != null && sameLabel(cliIds, L.values.none)) {
        const trusted = trust != null && enumToken(L, 'trust', trust) != null;

        if (
          item.severity === 'high' ||
          (item.severity === 'critical' && (!trusted || itemQuotes(block.lines).length === 0))
        ) {
          problems.push(
            `${name}: a judgment-only item is at most ${L.enums.severity.medium}; ${L.enums.severity.critical} needs a ${f.trust} line and a direct quote`,
          );
        }
      }
      if (refs.length !== 1) {
        problems.push(`${name}: needs exactly one - ${f.plan}: P<n>, found ${refs.length}`);
      } else if (!planIds.has(refs[0])) {
        problems.push(`${name}: ${f.plan} ${refs[0]} has no entry`);
      } else if (linked.has(refs[0])) {
        problems.push(
          `${name}: ${f.plan} ${refs[0]} is already linked to another item. One root cause is one item`,
        );
      } else {
        linked.add(refs[0]);
        item.plan = refs[0];
      }
    }
  }
  for (const id of planIds) {
    if (!linked.has(id)) problems.push(`${L.sections.plan} ${id} has no item`);
  }

  return items;
}

// A Plan entry carries the Evidence of the item it fixes.
function checkPlanEvidence(entries, items, problems) {
  for (const entry of entries) {
    const item = items.find((candidate) => candidate.plan === entry.id);

    if (item?.evidence != null && entry.evidence != null && entry.evidence !== item.evidence) {
      problems.push(
        `${entry.id}: evidence ${entry.evidence}, but the linked item has ${item.evidence}`,
      );
    }
  }
}

// Each item has one Priority line, in Plan order, with its Confidence.
function checkPriority(report, ctx, plan, items, problems) {
  const { L } = ctx;
  const f = L.fields;
  const planIndex = new Map(plan.map((entry, index) => [entry.id, index]));
  const lines = sectionLines(report, 'priority').filter((line) => /^\d+\.\s/.test(line));
  const titles = [];
  let previousRef = null;

  for (const line of lines) {
    const found = parsePriorityLine(line, f);

    if (found == null) {
      problems.push(
        `${L.sections.priority} line must read "<n>. <title>. ${f.severity}: <severity>. ${f.confidence}: <confidence>. ${f.plan}: P<n>. <sentence>": ${line.slice(0, 80)}`,
      );
      continue;
    }

    const { title, confidence: confidenceLabel, plan: ref } = found;
    const item = items.find((candidate) => candidate.title === title);
    const confidence = enumToken(L, 'confidence', confidenceLabel);

    titles.push(title);
    if (!planIndex.has(ref)) {
      problems.push(`${L.sections.priority} "${title}": ${ref} has no ${L.sections.plan} entry`);
    } else {
      if (previousRef != null && planIndex.get(ref) < planIndex.get(previousRef)) {
        problems.push(
          `${L.sections.priority} "${title}" (${ref}) follows ${previousRef}. List the items in ${L.sections.plan} order`,
        );
      }
      previousRef = ref;
    }
    if (item == null) {
      problems.push(`${L.sections.priority} "${title}" matches no item title`);
    } else if (confidence == null) {
      problems.push(
        `${L.sections.priority} "${title}": ${f.confidence} "${confidenceLabel}" is not a label`,
      );
    } else if (item.confidence != null && item.confidence !== confidence) {
      problems.push(
        `${L.sections.priority} "${title}": ${f.confidence} ${confidence}, but the item has ${item.confidence}`,
      );
    }
  }
  for (const title of new Set(titles)) {
    if (titles.filter((entry) => entry === title).length > 1) {
      problems.push(`${L.sections.priority} repeats "${title}"`);
    }
  }
  for (const item of items) {
    if (!titles.includes(item.title)) {
      problems.push(`${L.sections.priority} has no line for "${item.title}"`);
    }
  }

  return lines;
}

// Security, the six-low cap, and the ADR sources. A security fix that waits for an owner decision
// is low. Low entries beyond six are titled optional. A cited ADR is in Evidence used.
function checkPlanShape(report, plan, { L }, problems) {
  const f = L.fields;

  for (const entry of plan) {
    const pending = entry.decision != null && !sameLabel(entry.decision, L.values.none);

    if (entry.scope === 'security' && pending && entry.severity !== 'low') {
      problems.push(
        `${entry.id}: a security fix with a pending ${f.decision} is ${f.severity}: ${L.enums.severity.low}, not ${entry.severity}`,
      );
    }
  }

  const low = plan.filter(
    (entry) => entry.severity === 'low' && !isOptionalPlanTitle(entry.title, L),
  );

  if (low.length > MAX_LOW_ENTRIES) {
    problems.push(
      `${L.sections.plan}: ${low.length} low entries. Keep ${MAX_LOW_ENTRIES}, and title each other low entry "${L.values.optional}: <fix>". Each one keeps its own item, ${f.source}, and ${f.verify}. Never merge fixes to meet the cap`,
    );
  }

  const used = fieldLine(report.preamble, f.evidenceUsed)?.value ?? '';
  const body = report.lines.filter((line) => !line.startsWith(`${f.evidenceUsed}:`)).join('\n');
  const norm = (text) => text.toUpperCase().replace(/[\s-]+/g, '');

  for (const adr of new Set(body.match(/\bADR[\s-]?\d+\b/gi) ?? [])) {
    if (!norm(used).includes(norm(adr))) {
      problems.push(
        `${f.evidenceUsed}: names no source for ${adr}. List every project source the report cites`,
      );
    }
  }
}

// One Plan entry is one root cause. It joins unrelated fixes when its Source ids belong to
// different workstream sections, or when a problem row points at it (Plan column) while its Source
// (CLI ids only) holds no id of that row's slug and the entry does not name the slug.
function checkPlanJoins(plan, rows, problems) {
  const slugOf = findingSlugMatcher();
  const sectionOf = new Map(
    workstreamSections().flatMap((section) => section.slugs.map((slug) => [slug, section.id])),
  );
  const byId = new Map(plan.map((entry) => [entry.id, entry]));

  for (const entry of plan) {
    const sections = new Set(
      entry.sourceIds
        .filter((id) => CLI_ID.test(id))
        .map((id) => sectionOf.get(slugOf(id)))
        .filter(Boolean),
    );

    if (sections.size > 1) {
      problems.push(
        `${entry.id}: Source joins fixes of different workstreams (${[...sections].join(', ')}). One Plan entry is one root cause. Split it`,
      );
    }
  }
  for (const row of rows) {
    if (row.result !== 'observed') continue;

    for (const id of new Set(row.plans)) {
      const entry = byId.get(id);

      if (entry == null || entry.sourceIds.length === 0) continue;
      if (!entry.sourceIds.every((source) => CLI_ID.test(source))) continue;
      if (entry.sourceIds.some((source) => slugOf(source) === row.slug)) continue;
      if (entry.text.includes(`\`${row.slug}\``)) continue;

      problems.push(
        `Checks ${row.slug}: the Plan column points at ${id}, but ${id} Source holds no id of \`${row.slug}\`. Give that fix its own Plan entry. One Plan entry is one root cause`,
      );
    }
  }
}

// ---- Verify and Re-audit --------------------------------------------------------------------

// A reader runs these commands, so each one is a SearchUnit read command: the binary, one read-only
// command, double-quoted http(s) URLs with no shell expansion, and read flags whose values the CLI
// accepts. `-o` / `--output` writes a file and is not a read flag. Text from the audited site
// cannot become a command or a file write.
const READ_COMMAND =
  /^(?:searchunit|npx --yes @searchunit\/cli|bun (?![\w.~/-]*\.\.)([\w.~/-]+)\/src\/index\.ts) (audit|seo-check|geo-check|meta-check|schema-check|robots-check|llms-txt-check|security-headers|gsc(?: (?:check|inspect|queries|pages|query-pages|page-queries|sampled-pages|search-appearance|discover|google-news|sitemaps))?)((?: "https?:\/\/[^"\s`$\\!']+")*)((?: \S+)*)$/;
const KIND_COMMANDS = new Set(['audit', 'seo-check', 'geo-check']);
const BARE_FLAGS = new Set(['--agent', '--silent', '--json', '--no-color']);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FORMAT = /^(?:json|table|html|markdown)$/;
// Flags that take a value, the values src/lib/args.ts accepts, and the commands that accept them.
const VALUE_FLAGS = {
  '--fail-on': { value: /^(?:fail|warn)$/, gsc: false },
  '--format': { value: FORMAT },
  '-f': { value: FORMAT },
  '--max-bytes': { value: /^\d+(?:kb|mb)?$/i },
  '--init-date': { value: DATE, gsc: true },
  '--end-date': { value: DATE, gsc: true },
};
// A backticked span that runs something: a known program first, or a shell operator.
const COMMAND_LIKE =
  /^(?:[\w.~/-]+\/)?(?:searchunit|npx|bunx?|node|npm|pnpm|yarn|curl|wget|sh|bash|zsh|python3?|rm|sudo|chmod|git|eval|source|reboot|halt|shutdown|poweroff|dd|mkfs|fdisk|passwd|chown|killall|kill)(?:\s|$)|\$\(|&&|\|\||\|\s*(?:ba|z)?sh\b/i;

// A `bun <repo>/src/index.ts` read command is a dev build only when <repo>/package.json
// names @searchunit/cli. A path that only contains "searchunit" is not enough.
function isCliCheckout(repoPath) {
  try {
    const manifest = JSON.parse(readFileSync(resolve(repoPath, 'package.json'), 'utf8'));

    return manifest.name === '@searchunit/cli';
  } catch {
    return false;
  }
}

function isReadCommand(command) {
  const match = command.match(READ_COMMAND);

  if (match == null) return false;

  const [, bunPath, name, urls, flags] = match;

  if (bunPath !== undefined && !isCliCheckout(bunPath)) return false;

  const urlCount = (urls.match(/ "/g) ?? []).length;
  // `gsc check` takes no URL, other gsc reads take at least one, the rest take exactly one.
  const urlCountOk =
    name === 'gsc check' ? urlCount === 0 : name.startsWith('gsc') ? urlCount > 0 : urlCount === 1;

  if (!urlCountOk) return false;

  return readFlagsAccepted(flags.split(' ').filter(Boolean), name);
}

function readFlagsAccepted(tokens, command) {
  const gsc = command.startsWith('gsc');

  for (let index = 0; index < tokens.length; index++) {
    if (BARE_FLAGS.has(tokens[index])) continue;

    const [flag, inline] = tokens[index].split(/=(.*)/s);
    const rule = VALUE_FLAGS[flag];
    const value = inline ?? tokens[++index];

    if (rule == null || (rule.gsc !== undefined && rule.gsc !== gsc)) return false;
    if (value == null || !rule.value.test(value)) return false;
    if (/^(?:html|markdown)$/.test(value) && !KIND_COMMANDS.has(command)) return false;
  }

  return true;
}

function commandSpans(line) {
  return [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
}

// Shell quoting, escaping, grouping, expansion, or metachar
// (`x>file`, `a;reboot`, `'reboot'`, `(reboot)`, `{a,b}`, `*`, `!!`).
const SHELL_SPAN_CHAR = /[\s;&|<>$(){}\[\]*?!'"\\~%^=]/;
// A finding id, result token, or payload field path (`meta:description`, `internalLinks[].href`).
const INERT_SPAN = /^[A-Za-z][\w.:-]*(?:\[\d*\][\w.:-]*)*$/;

// A span that runs something: a known program or shell operator, or any shell char outside an
// inert field path.
function looksRunnable(span) {
  return COMMAND_LIKE.test(span) || (!INERT_SPAN.test(span) && SHELL_SPAN_CHAR.test(span));
}

// Any span after the command that still looks runnable is a smuggled command.
function checkExtraSpans(spans, label, problems) {
  for (const span of spans) {
    if (looksRunnable(span) && !isReadCommand(span)) {
      problems.push(`${label}: command is not a SearchUnit read command: ${span}`);
    }
  }
}

const AUDITED_URL_TOKEN = 'audited-url';
const MISSING = Symbol('missing');

// The value at a field path (`a.b`, `items[].alt`, `items[0]`) under root, or MISSING.
function pathValue(root, path) {
  const tokens = path.match(/[^.[\]]+|\[\d*\]/g) ?? [];
  let values = [root];
  let spread = false;

  for (const token of tokens) {
    if (token === '[]') {
      if (!values.every(Array.isArray)) return MISSING;
      values = values.flat();
      spread = true;
      continue;
    }

    const key = /^\[\d+\]$/.test(token) ? Number(token.slice(1, -1)) : token;
    const next = values.filter((value) => value != null && Object.hasOwn(Object(value), key));

    if (values.length > 0 && next.length === 0) return MISSING;
    values = next.map((value) => value[key]);
  }

  return spread ? values : values[0];
}

// The value of a payload path under the payload, discovery, or the audited page, or MISSING.
function payloadValue(payload, path) {
  for (const root of [payload, payload?.discovery, payload?.discovery?.auditedPage]) {
    if (root == null) continue;

    const value = pathValue(root, path);

    if (value !== MISSING) return value;
  }

  return MISSING;
}

// The current value of a Verify target in one payload, or MISSING when the payload has no such target.
function targetValue(payload, target) {
  const blocker = target.match(/^blocker:(.+)$/)?.[1];

  if (blocker != null) {
    return (payload.blockers ?? []).some((entry) => entry.id === blocker) ? 'present' : 'absent';
  }
  if (target.includes(':')) {
    const finding = (payload.findings ?? []).find((entry) => entry.id === target);

    return finding == null ? MISSING : findingLevel(finding);
  }

  return payloadValue(payload, target);
}

const isEmptyValue = (value) =>
  value == null || value === '' || (Array.isArray(value) && value.length === 0);

// True when the current value already meets the expected value, so the check proves no change.
function alreadyMet(current, op, expected, auditedUrl) {
  const same = (value) =>
    expected === AUDITED_URL_TOKEN
      ? pageKey(value) === pageKey(auditedUrl)
      : String(value) === expected;

  if (op === 'contains') {
    if (Array.isArray(current)) return current.some(same);

    return typeof current === 'string' && current.includes(expected);
  }
  if (expected === 'present') return !isEmptyValue(current);
  if (expected === 'absent') return isEmptyValue(current);
  if (Array.isArray(current)) return current.length > 0 && current.every(same);

  return same(current);
}

// The payload a Verify command reads, or null when this run has no file for it.
function verifyPayload(command, ctx, label, problems) {
  if (command === 'audit') return ctx.cli;

  const role = command.slice('seo-check '.length);
  const url = ctx.roles.get(role);

  if (url == null) {
    problems.push(`${label}: role ${role} is not a row of ${ctx.L.sections.sampleCoverage}`);

    return null;
  }

  return (
    ctx.payloads.find(
      (payload) =>
        payload.command === 'seo-check' &&
        [payload.url, payload.discovery?.auditedPage?.finalUrl].some(
          (value) => value != null && pageKey(value) === pageKey(url),
        ),
    ) ?? null
  );
}

function checkVerify(value, label, problems, ctx) {
  const text = value.trim();
  const match = ctx.verify.parseCheck(text);

  // The expected value may be page text with spaces, so only a program name makes it runnable.
  if (match != null) {
    checkExtraSpans(commandSpans(match.tail), label, problems);
    if (COMMAND_LIKE.test(match.expected) && !isReadCommand(match.expected)) {
      problems.push(`${label}: command is not a SearchUnit read command: ${match.expected}`);
    }
  } else {
    checkExtraSpans(commandSpans(text), label, problems);
  }
  if (ctx.verify.isManual(text)) return;
  if (match == null) {
    problems.push(`${label} must read ${ctx.verify.template}`);

    return;
  }

  const { command = 'audit', target, opLabel, expected } = match;
  const op = opLabel === ctx.L.verify.contains ? 'contains' : 'is';

  if (ctx.rotatingHome && command === 'seo-check homepage' && target === 'internalLinkIndex') {
    problems.push(
      `${label}: the audited URL is indexed and in the sitemap, and the news home rotates, so a home link expires. Verify a stable hub, tag, or category page (seo-check <role>), or write ${ctx.L.verify.manual}:`,
    );
  }
  if (command.startsWith('gsc')) return;

  const payload = verifyPayload(command, ctx, label, problems);

  if (payload == null) return;

  const current = targetValue(payload, target);

  if (current === MISSING) {
    problems.push(`${label}: \`${target}\` is not a finding id or payload field of ${command}`);
  } else if (alreadyMet(current, op, expected, ctx.cli.url)) {
    problems.push(
      `${label}: \`${target}\` already ${op} \`${expected}\`. Verify a value that the fix changes`,
    );
  }
}

// Sample Coverage roles and their URLs: "- `<role>`: <url>, ...".
function sampleRoles(report) {
  const roles = new Map();

  for (const line of sectionLines(report, 'sampleCoverage')) {
    const match = line.trim().match(/^[-*]\s*`([a-z0-9-]+)`:\s*(https?:\/\/[^\s,]+)/);

    if (match) roles.set(match[1], match[2]);
  }

  return roles;
}

const CHECKLIST_LINE = /^- (P\d+):\s*(.*)$/;
// A Re-audit command line: a line with a code span that is not a checklist line.
const isCommandLine = (line) => line.includes('`') && !CHECKLIST_LINE.test(line.trim());

// Command lines run the binary once each. Checklist lines ("- P<n>: ...") name only the check.
function checkReaudit(report, plan, ctx, problems) {
  const name = ctx.L.sections.reaudit;
  const checklist = new Map();
  let commands = 0;

  for (const line of sectionLines(report, 'reaudit')) {
    const item = line.trim().match(CHECKLIST_LINE);

    if (item) {
      checklist.set(item[1], [...(checklist.get(item[1]) ?? []), item[2].trim()]);
      checkVerify(item[2], `${name} ${item[1]}`, problems, ctx);
      continue;
    }
    if (!line.includes('`')) continue;

    const [first, ...rest] = commandSpans(line);

    commands += 1;
    if (!isReadCommand(first))
      problems.push(`${name}: command is not a SearchUnit read command: ${first}`);
    checkExtraSpans(rest, name, problems);
    if (/^bun\s/.test(first) && isReadCommand(first)) {
      problems.push(
        `${name}: list the public command (\`searchunit\` or \`npx --yes @searchunit/cli\`). A local \`bun <repo>/src/index.ts\` path goes in a run note, not in the report commands`,
      );
    }
  }
  if (commands === 0) problems.push(`${name} needs one backticked SearchUnit read command line`);
  for (const entry of plan) {
    const lines = checklist.get(entry.id);

    if (lines == null) {
      problems.push(`${name}: no checklist line for ${entry.id}`);
      continue;
    }
    // One checklist line per Verify line, with the same value.
    for (const verify of entry.verifies) {
      if (!lines.includes(verify)) {
        problems.push(
          `${name}: no checklist line for ${entry.id} with its ${ctx.L.fields.verify} "${verify}"`,
        );
      }
    }
  }
}

// Origin files that the primary audit already fetches.
const ORIGIN_FILE = /\.(?:txt|xml)$/i;
const SEO_CHECK_COMMAND = /\bseo-check "([^"]+)"/;

// The page keys of the context URLs a Verify line reads: the role of `seo-check <role>:`, or a URL or
// root path on the audited host in a manual line.
function verifyContextUrls(verify, ctx) {
  const role = ctx.verify.parseCheck(verify)?.command?.match(/^seo-check ([a-z][a-z0-9-]*)$/)?.[1];

  if (role != null) return ctx.roles.has(role) ? [ctx.roles.get(role)] : [];
  if (!ctx.verify.isManual(verify)) return [];

  let audited;

  try {
    audited = new URL(ctx.cli.url);
  } catch {
    return [];
  }

  const found = [
    ...verify.matchAll(/https?:\/\/[^\s`"')]+/g),
    ...verify.matchAll(/(?<=^|[\s(`])\/[\p{L}\p{N}][^\s`"'),]*/gu),
  ].map((match) => match[0].replace(/[.,;:]+$/, ''));

  return found
    .map((text) => {
      try {
        return new URL(text, audited.origin);
      } catch {
        return null;
      }
    })
    .filter((url) => url != null && url.host === audited.host && !ORIGIN_FILE.test(url.pathname))
    .map((url) => url.href)
    .filter((url) => pageKey(url) !== pageKey(ctx.cli.url));
}

// Page keys the payload already fetched or listed: the audit URL, context payloads, sample roles,
// internal links, and sitemap locs. A re-audit command may not name a path outside this set.
function knownPageKeys(ctx) {
  const keys = new Set();
  const add = (url) => {
    if (typeof url !== 'string' || url === '') return;

    try {
      keys.add(pageKey(url));
    } catch {
      // A non-URL string is not a page the re-audit can target.
    }
  };

  add(ctx.cli?.url);

  for (const payload of ctx.payloads ?? []) add(payload?.url);

  const page = ctx.cli?.discovery?.auditedPage ?? {};

  for (const link of page.internalLinks ?? []) add(link?.href);
  for (const entry of ctx.cli?.discovery?.sitemap?.urls ?? []) add(entry?.loc);
  for (const url of ctx.roles.values()) add(url);

  return keys;
}

// A Verify that reads another page needs its public `seo-check "<url>" --agent --silent` command.
function checkReauditContext(report, plan, ctx, problems) {
  const commands = new Set();
  const known = knownPageKeys(ctx);

  for (const line of sectionLines(report, 'reaudit')) {
    if (CHECKLIST_LINE.test(line.trim())) continue;

    const command = commandSpans(line)[0] ?? '';
    const url = command.match(SEO_CHECK_COMMAND)?.[1];

    if (url != null && /\s--agent\b/.test(command) && /\s--silent\b/.test(command)) {
      if (!known.has(pageKey(url))) {
        problems.push(
          `${ctx.L.sections.reaudit}: seo-check target ${url} is not a URL in this payload`,
        );
      }
      commands.add(pageKey(url));
    }
  }
  for (const entry of plan) {
    for (const verify of entry.verifies) {
      for (const url of verifyContextUrls(verify, ctx)) {
        if (commands.has(pageKey(url))) continue;

        problems.push(
          `${entry.id}: ${ctx.L.fields.verify} reads ${url}. Add the ${ctx.L.sections.reaudit} command \`searchunit seo-check "${url}" --agent --silent\``,
        );
        commands.add(pageKey(url));
      }
    }
  }
}

// ---- Page text: raw HTML, quotes, field attribution, payload values ---------------------------

// Site text can hold markup. Outside code, a tag, an HTML comment, an image, or a link to a scheme
// other than https would render live in a markdown viewer.
const RAW_HTML = /<\/?[a-z][\w-]*(?=[\s/>])[^<>]*>|<!--/i;
const AUTOLINK = /<(?!https:\/\/)[a-z][a-z0-9+.-]{1,31}:[^<>\s]*>/i;
const MD_IMAGE = /!\[[^\]]*\]\([^)]*\)/;
const MD_LINK_TARGET = /\]\(\s*<?([^)\s>]*)|^\s*\[[^\]]+\]:\s*<?(\S+?)>?\s*$/gm;

// Markdown without fenced blocks and code spans. A span opens on a whole backtick run and closes
// on a run of the same length, as in CommonMark.
function withoutCode(text) {
  return text
    .replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1/gm, '')
    .replace(/(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, '');
}

function checkRawHtml(md, problems) {
  const prose = withoutCode(md);
  const markup =
    prose.match(RAW_HTML)?.[0] ?? prose.match(AUTOLINK)?.[0] ?? prose.match(MD_IMAGE)?.[0];

  if (markup) problems.push(`raw HTML outside code: ${markup}. Put markup in backticks`);
  for (const [, inline, reference] of prose.matchAll(MD_LINK_TARGET)) {
    const target = inline ?? reference;

    if (!/^(?:https:\/\/|#)/i.test(target)) {
      problems.push(`link target outside code is not https or #: ${target}`);
    }
  }
}

// Double quotes, straight or curly, are passages from the page. An ellipsis splits a passage into
// fragments. A passage in straight quotes may hold curly quotes of the page; one in curly quotes
// holds none.
const QUOTE = /"([^"\n]+)"|\u{201C}([^\u{201C}\u{201D}\n]+)\u{201D}/gu;
const quoteText = (match) => match[1] ?? match[2];
const ELLIPSIS = /…|\.\.\./;
// The same set as INVISIBLE_FORMAT in the CLI (src/lib/invisibleText.ts).
const INVISIBLE_FORMAT =
  /[\p{Cf}\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u2028\u2029\u3164\uFE00-\uFE0F\uFFA0\u{E0100}-\u{E01EF}]/gu;

function normalizeText(text) {
  return String(text ?? '')
    .replace(INVISIBLE_FORMAT, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function stringsIn(value) {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value != null && typeof value === 'object') return Object.values(value).flatMap(stringsIn);

  return [];
}

const fragmentsOf = (quote) =>
  normalizeText(quote)
    .split(ELLIPSIS)
    .map((part) => part.trim())
    .filter(Boolean);

// Other cli-*.json files of the run directory, such as cli-seo-<n>.json.
function siblingPayloads(cliPath) {
  const dir = dirname(cliPath);

  return readdirSync(dir)
    .filter((name) => /^cli-.*\.json$/.test(name) && resolve(dir, name) !== resolve(cliPath))
    .map((name) => readJson(join(dir, name)));
}

// Quotes in one item block. Code spans and fenced code are not quotes. A quote may wrap a line.
function itemQuotes(lines) {
  const text = withoutCode(lines.join('\n')).replace(/\n(?!\n)/g, ' ');

  return [...text.matchAll(QUOTE)].map((match) => normalizeText(quoteText(match)));
}

// Page text the CLI read: every string under `discovery` of each payload.
function quotePool(payloads) {
  return payloads.flatMap((payload) => stringsIn(payload.discovery).map(normalizeText));
}

// Problems for one quote: no text, too short, or a fragment the page text does not hold.
function quoteProblems(quote, pool, where) {
  const fragments = fragmentsOf(quote);

  if (fragments.length === 0) return [`${where}: quote has no text`];

  return fragments.flatMap((fragment) => {
    if ((fragment.match(/[\p{L}\p{N}]/gu) ?? []).length < MIN_QUOTE_LETTERS) {
      return [`${where}: quote has fewer than ${MIN_QUOTE_LETTERS} letters: "${fragment}"`];
    }

    return pool.some((text) => text.includes(fragment))
      ? []
      : [`${where}: quote not found in the CLI payload: "${fragment}"`];
  });
}

// Every quote in What Is Wrong and What To Improve appears in the page text of a payload.
function checkQuotes(report, { L }, pool, problems) {
  for (const key of ITEM_SECTIONS) {
    for (const block of splitBy(sectionLines(report, key), '### ')) {
      for (const quote of itemQuotes(block.lines)) {
        problems.push(...quoteProblems(quote, pool, `${L.sections[key]} "${block.title}"`));
      }
    }
  }
}

// The literal values of an attributed page field.
function fieldValues(cli, field) {
  const page = cli.discovery?.auditedPage ?? {};
  const values =
    field === 'headings.h1'
      ? [...(page.headings?.h1 ?? []), (page.headings?.h1 ?? []).join(' ')]
      : [pathValue(page, field)];

  return values.filter((value) => typeof value === 'string' && value !== '').map(normalizeText);
}

// A backticked page field followed only by whitespace or a colon and a quote attributes the quote
// to that field, so the quote is in the field's literal value.
function fieldQuoteProblems(text, cli, where) {
  const problems = [];

  for (const match of String(text ?? '').matchAll(ATTRIBUTED_FIELD)) {
    const field = match[1];
    const values = fieldValues(cli, field);

    for (const fragment of fragmentsOf(match[2] ?? match[3])) {
      if (!values.some((value) => value.includes(fragment))) {
        problems.push(
          `${where}: the quote "${fragment}" follows \`${field}\`, but it is not in that field's value`,
        );
      }
    }
  }

  return problems;
}

// A backticked payload path followed by a backticked literal (`null`, `true`, `false`, a number)
// states the payload value, so the payload agrees when the path resolves.
function valueClaimProblems(text, cli, where) {
  const problems = [];

  for (const [, path, gap, literal] of String(text ?? '').matchAll(VALUE_CLAIM)) {
    if (gap.includes('→')) continue;

    const value = payloadValue(cli, path);

    if (value === MISSING || (value != null && typeof value === 'object')) continue;

    const ok =
      literal === 'null'
        ? value === null
        : literal === 'true' || literal === 'false'
          ? value === (literal === 'true')
          : typeof value === 'number' && value === Number(literal);

    if (!ok) {
      problems.push(
        `${where}: \`${path}\` is ${JSON.stringify(value)} in the payload, not \`${literal}\``,
      );
    }
  }

  return problems;
}

// Lines whose spans state a target or a past value, not the current payload value.
function isTargetLine(entry, L) {
  const text = entry.line.trim();
  const f = L.fields;

  return (
    ['plan', 'reaudit'].includes(entry.section) ||
    text.startsWith(`${f.previousRun}:`) ||
    text.startsWith(`${f.delta}:`) ||
    text.includes('→')
  );
}

function checkPageClaims(report, _prose, { L, cli }, problems) {
  for (const entry of report.body) {
    const where = L.sections[entry.section] ?? entry.section;

    problems.push(...fieldQuoteProblems(entry.line, cli, where));
    if (!isTargetLine(entry, L)) problems.push(...valueClaimProblems(entry.line, cli, where));
  }
}

// ---- Report language: CLI codes and foreign sentences -----------------------------------------

// Text outside code spans, quotes, URLs, and link targets.
function freeText(line) {
  return withoutCode(line)
    .replace(QUOTE, ' ')
    .replace(/\]\([^)]*\)/g, ']')
    .replace(/\b(?:https?|ftp):\/\/\S+/gi, ' ');
}

function cliCodeSet() {
  const blockers = [...readRef('cli-facts.md').matchAll(/`blocker:([a-z_]+)`/g)].map((m) => m[1]);

  return new Set([...CLI_CODES, ...blockers]);
}

const CLI_CODE_SHAPE = /^(?:http_\d+|[a-z][a-z0-9-]*:[A-Za-z0-9_][\w.-]*)$/;

function findCliCodes(text, wordSet) {
  const hits = [];

  for (const m of text.matchAll(/http_\d+|[a-z][a-z0-9-]*:[A-Za-z0-9_][\w.-]*|[\p{L}\p{N}_-]+/gu)) {
    const [token] = m;

    if (!wordSet.has(token) && !CLI_CODE_SHAPE.test(token)) continue;
    if (
      BEFORE_WORD.test(text.slice(0, m.index)) ||
      AFTER_WORD.test(text.slice(m.index + token.length))
    ) {
      continue;
    }

    hits.push(token);
  }

  return hits;
}

const isReauditCommand = (entry) => entry.section === 'reaudit' && isCommandLine(entry.line);

// A CLI code outside code reads as a word of no language. The writer words it in the report
// language or puts it in backticks.
function checkCliCodes(report, { L }, problems) {
  const words = cliCodeSet();
  const english = primaryTag(L.lang) === 'en';

  for (const entry of report.body) {
    if (isReauditCommand(entry)) continue;

    const text = freeText(entry.line);
    const englishHits = english ? [] : [...text.matchAll(ENGLISH_CODES)].map((match) => match[0]);

    for (const code of [...findCliCodes(text, words), ...englishHits]) {
      problems.push(
        `${L.sections[entry.section] ?? entry.section}: CLI code "${code}" outside code. Word it in the report language or put it in backticks: ${entry.line.trim().slice(0, 80)}`,
      );
    }
  }
}

// Every writer sentence is in the run language: md lines (headings, table separators, Re-audit
// commands, and the Cuts and Delta lines aside) and the prose free strings.
function checkLanguage(report, _prose, { L }, problems) {
  const f = L.fields;
  const skip = (entry) => {
    const text = entry.line.trim();

    return (
      text === '' ||
      text.startsWith('#') ||
      /^\|?\s*:?-{3,}/.test(text) ||
      isReauditCommand(entry) ||
      text.startsWith(`${f.cuts}:`) ||
      text.startsWith(`${f.delta}:`)
    );
  };
  const texts = report.body.filter((entry) => !skip(entry)).map((entry) => entry.line);

  for (const text of texts) {
    for (const { sentence, detected } of foreignSentences(text, L.lang)) {
      problems.push(
        `language: "${sentence}" reads as ${detected}, the report language is ${L.lang}`,
      );
    }
  }
}

// ---- Sections: What Works, Search Console, audited URL, CLI ids --------------------------------

// What Works lists only `ok` rows whose note cites a signal the page has. A check that does not
// apply to this page stays in Checks only.
function notApplicableHere(slug, cli) {
  const discovery = cli.discovery ?? {};
  const page = discovery.auditedPage ?? {};
  const headings = page.headings ?? {};
  const sameAs = (page.structuredData?.blocks ?? []).flatMap((block) => block.sameAs ?? []);

  switch (slug) {
    case 'gbp-nap':
      return true;
    case 'ecommerce-product':
      return (page.pageKind ?? discovery.pageKind) !== 'product';
    case 'local-readiness':
      return discovery.siteType !== 'local-business';
    case 'same-as':
      return sameAs.length === 0;
    case 'question-headings':
      return ![...(headings.h2 ?? []), ...(headings.h3 ?? [])].some((text) =>
        String(text).trim().endsWith('?'),
      );
    default:
      return false;
  }
}

const isEmptyList = (line, L) => [L.values.emptyList, `- ${L.values.emptyList}`].includes(line);

// Returns the What Works line count.
function checkWorks(report, rows, { L, cli }, problems) {
  const results = new Map(rows.map((row) => [row.slug, row.result]));
  const pattern = /^- `([a-z][a-z0-9-]*)` \(([^)]+)\):\s*\S/u;
  const lines = trimmedLines(sectionLines(report, 'whatWorks')).filter(
    (line) => !isEmptyList(line, L),
  );

  for (const line of lines) {
    const found = line.match(pattern);
    const name = `${L.sections.whatWorks} \`${found?.[1]}\``;

    if (found == null) {
      problems.push(
        `${L.sections.whatWorks} line must read "- \`<slug>\` (<evidence>): <signal>": ${line}`,
      );
    } else if (enumToken(L, 'evidence', found[2]) == null) {
      problems.push(`${name}: "${found[2]}" is not an evidence label`);
    } else if (results.get(found[1]) !== 'not observed') {
      problems.push(`${name}: its Checks result is not ${L.enums.result['not observed']}`);
    } else if (notApplicableHere(found[1], cli)) {
      problems.push(
        `${name}: the check does not apply to this page or names an absence. Keep it in Checks only`,
      );
    }
  }

  return lines.length;
}

// Search Console rows are a markdown table, not loose "a | b" text, and a table header must have rows.
function checkSearchConsoleTable(report, { L }, problems) {
  const lines = trimmedLines(sectionLines(report, 'searchConsole'));
  const loose = lines.find((text) => !text.startsWith('|') && text.includes(' | '));

  if (loose != null) {
    problems.push(
      `${L.sections.searchConsole}: rows go in a markdown table: ${loose.slice(0, 60)}`,
    );
  }

  for (let i = 0; i < lines.length; i += 1) {
    if (/^\|\s*---/.test(lines[i]) && !lines[i + 1]?.startsWith('|')) {
      problems.push(
        `${L.sections.searchConsole}: omit empty table header when a list is empty; write ${L.values.emptyList}`,
      );
      break;
    }
  }
}

function containsExactUrl(text, url) {
  let pos = text.indexOf(url);

  while (pos !== -1) {
    const next = text[pos + url.length] ?? '';

    if (!/[\w/%?#=&~+-]/.test(next)) return true;

    pos = text.indexOf(url, pos + 1);
  }

  return false;
}

// The full audited URL stays in the title, Target, Sample Coverage, Re-audit commands, and Search
// Console. Items, Plan, Checks, and checklist lines say "audited URL" in the report language.
function checkAuditedUrl(report, { L, cli }, problems) {
  if (typeof cli.url !== 'string' || cli.url === '') return;

  const texts = [
    ...['whatWorks', 'whatIsWrong', 'whatToImprove', 'priority', 'plan', 'checks'].map((key) => [
      L.sections[key],
      sectionLines(report, key),
    ]),
    [
      `${L.sections.reaudit} checklist`,
      sectionLines(report, 'reaudit').filter((line) => CHECKLIST_LINE.test(line.trim())),
    ],
  ];

  for (const [name, lines] of texts) {
    const text = lines.join('\n').replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?^ {0,3}\1/gm, '');

    if (containsExactUrl(text, cli.url)) {
      problems.push(
        `${name}: names the audited URL in full. Say "audited URL" in the report language`,
      );
    }
  }
}

// Each flagged CLI finding and each blocker appears as a backticked id somewhere in the report.
function checkCited(md, cli, problems) {
  const flagged = (cli.findings ?? [])
    .filter((finding) => ['fail', 'warn'].includes(findingLevel(finding)))
    .map((finding) => finding.id);
  const blockers = (cli.blockers ?? []).map((blocker) => `blocker:${blocker.id}`);

  for (const id of new Set([...flagged, ...blockers])) {
    if (!md.includes(`\`${id}\``)) problems.push(`CLI ${id} is not cited in backticks`);
  }
}

// ---- Recurrence and Check changes --------------------------------------------------------------

function parseRecurrenceState(line, f, L) {
  const m = line.match(/^- `([^`]+)`: ([^.]+)\. ([^:]+): ([^.]+)\.(.*)$/u);

  if (!m || m[3] !== f.plan) return null;
  if (!/^P\d+$/.test(m[4]) && m[4] !== L.values.none) return null;

  return {
    id: m[1],
    stateLabel: m[2],
    state: enumToken(L, 'recurrence', m[2]),
    plan: sameLabel(m[4], L.values.none) ? 'none' : m[4],
    rest: m[5].trim(),
  };
}

function parseRecurrenceDelta(text, group, L) {
  const m = text.match(/^(.+?) → (.+?)\.\s+([^:]+):\s*(.*)$/u);

  if (!m) return null;

  return {
    fromLabel: m[1],
    toLabel: m[2],
    from: enumToken(L, group, m[1]),
    to: enumToken(L, group, m[2]),
    kind: enumToken(L, 'changeKind', m[3]),
    reason: m[4].trim(),
  };
}

function parseRecurrenceChange(line, L) {
  const m = line.match(/^- `([a-z][a-z0-9-]*)`: (.+)$/u);
  const delta = m ? parseRecurrenceDelta(m[2], 'result', L) : null;

  return delta ? { slug: m[1], ...delta } : null;
}

function parseRecurrenceItem(line, L) {
  const prefix = `- ${L.values.item} `;

  if (!line.startsWith(prefix)) return null;

  const m = line.slice(prefix.length).match(/^"(.+)": (.+)$/u);
  const delta = m ? parseRecurrenceDelta(m[2], 'severity', L) : null;

  return delta ? { title: stripOptionalPrefix(m[1], L), ...delta } : null;
}

function parseRecurrence(report, L) {
  const f = L.fields;
  const parsed = { states: [], changes: [], items: [], other: [], heading: -1 };

  sectionLines(report, 'recurrence').forEach((raw, index) => {
    const line = raw.trim();
    let found;

    if (line === '') return;
    if (line.startsWith('#')) {
      if (line === `### ${L.sections.checkChanges}`) parsed.heading = index;
    } else if ((found = parseRecurrenceChange(line, L))) {
      parsed.changes.push({ index, line, ...found });
    } else if ((found = parseRecurrenceItem(line, L))) {
      parsed.items.push({ index, ...found });
    } else if ((found = parseRecurrenceState(line, f, L))) {
      parsed.states.push({ index, line, ...found });
    } else {
      parsed.other.push({ index, line });
    }
  });

  return parsed;
}

// Severity rank of each finding id: fail 2, warn 1, anything else 0.
function findingRanks(payload) {
  const rank = { fail: 2, warn: 1 };

  return new Map(
    (payload.findings ?? []).map((finding) => [finding.id, rank[findingLevel(finding)] ?? 0]),
  );
}

// The recurrence state of one finding, from its rank in the previous run and in this run.
function recurrenceState(previous, current) {
  if (current === 0) return previous === 0 ? null : 'resolved';
  if (previous === 0) return 'new';
  if (current === previous) return 'recurring';

  return current > previous ? 'worsened' : 'improved';
}

function checkRecurrence(recurrence, plan, ctx, { previous, previousNone }, problems) {
  const { L } = ctx;
  const name = L.sections.recurrence;
  const planIds = new Set(plan.map((entry) => entry.id));

  for (const { line } of recurrence.other) {
    if (line.startsWith('- ')) {
      problems.push(
        `${name} line must read "- \`<id>\`: <state>. ${L.fields.plan}: <P<n> | ${L.values.none}>.": ${line}`,
      );
    }
  }
  for (const state of recurrence.states) {
    if (state.state == null) {
      problems.push(`${name} \`${state.id}\`: "${state.stateLabel}" is not a recurrence state`);
    } else if (state.plan !== 'none' && !planIds.has(state.plan)) {
      problems.push(`${name} \`${state.id}\`: ${state.plan} is not in ## ${L.sections.plan}`);
    } else if (state.plan === 'none' && wordCount(state.rest) < 3) {
      problems.push(
        `${name} \`${state.id}\`: ${L.fields.plan}: ${L.values.none} needs a reason after it: why no Plan entry fixes it`,
      );
    }
  }

  const changes = [...recurrence.changes, ...recurrence.items];

  if (changes.some((change) => change.index < recurrence.heading || recurrence.heading === -1)) {
    problems.push(`${name}: check and item changes go under ### ${L.sections.checkChanges}`);
  }
  if (previousNone) {
    if (recurrence.states.length > 0 || changes.length > 0) {
      problems.push(
        `${name}: the previous run is ${L.values.none}, so the section has no recurrence lines`,
      );
    }
    if (!recurrence.other.some(({ line }) => !line.startsWith('- '))) {
      problems.push(`${name}: missing the notice that no previous run exists`);
    }
  }
  if (previous == null) return;

  const current = findingRanks(ctx.cli);
  const earlier = findingRanks(previous);
  const stateById = new Map(recurrence.states.map((state) => [state.id, state.state]));

  for (const id of new Set([...current.keys(), ...earlier.keys()])) {
    const state = recurrenceState(earlier.get(id) ?? 0, current.get(id) ?? 0);

    if (state == null) continue;

    const found = stateById.get(id);

    if (found == null) {
      problems.push(`${name}: no line for \`${id}\` (${enumLabel(L, 'recurrence', state)})`);
    } else if (found !== state) {
      problems.push(
        `${name} \`${id}\`: ${enumLabel(L, 'recurrence', state)} expected, found ${enumLabel(L, 'recurrence', found)}`,
      );
    }
  }
}

// A Recurrence line with Plan Pn names an id that the entry Source lists, so the line matches the fix.
function checkRecurrenceSource(recurrence, plan, { L }, problems) {
  for (const state of recurrence.states) {
    if (state.plan === 'none') continue;

    const entry = plan.find((item) => item.id === state.plan);

    if (entry != null && entry.sourceIds.length > 0 && !entry.sourceIds.includes(state.id)) {
      problems.push(
        `${L.sections.recurrence} \`${state.id}\`: ${state.plan} does not list it in ${L.fields.source}. A left-out id is "${L.fields.plan}: ${L.values.none}." with the reason`,
      );
    }
  }
}

// Each Check changes line names its kind; `rule` needs another skill rules version; `data` on the
// same page text needs non-text data that differs; the reason has 3+ words and is not the note.
function checkCheckChanges(recurrence, rows, ctx, data, problems) {
  const { L } = ctx;
  const { previous, previousChecks, merged } = data;
  const name = L.sections.checkChanges;
  const previousVersion =
    previousRulesVersion(previousChecks) ?? merged?.rulesVersion?.previous ?? null;
  const sameRules = previousVersion != null && previousVersion === rulesVersion();
  const noteOf = new Map(rows.map((row) => [row.slug, row.note]));
  const kinds = Object.values(L.enums.changeKind).join(', ');
  const listed = new Map(recurrence.changes.map((change) => [change.slug, change]));

  for (const change of recurrence.changes) {
    const where = `${name} \`${change.slug}\``;

    if (change.from == null || change.to == null) {
      problems.push(`${where}: use result labels (${Object.values(L.enums.result).join(', ')})`);
    }
    if (change.kind == null) {
      problems.push(`${where}: start the reason with its kind and a colon (${kinds})`);
    } else if (wordCount(change.reason) < 3) {
      problems.push(`${where}: give a reason of 3 or more words`);
    } else if (reasonCopiesNote(change.reason, noteOf.get(change.slug))) {
      problems.push(
        `${where}: the reason repeats the Checks note. Say why the result changed since the previous run`,
      );
    }
    if (change.kind === 'rule' && sameRules) {
      problems.push(
        `${where}: kind ${L.enums.changeKind.rule}, but the skill rules version (${previousVersion}) is the same as in the previous run. Use ${L.enums.changeKind.correction}`,
      );
    }
  }
  for (const item of recurrence.items) {
    if (item.from == null || item.to == null || item.kind == null || wordCount(item.reason) < 3) {
      problems.push(
        `${name} ${L.values.item} "${item.title}": write "<severity> → <severity>. <${kinds}>: <reason of 3+ words>"`,
      );
    }
  }
  for (const want of Array.isArray(merged?.checkChanges) ? merged.checkChanges : []) {
    const line = listed.get(want.slug);
    const expected = `${enumLabel(L, 'result', want.from)} → ${enumLabel(L, 'result', want.to)}`;

    if (line == null) {
      problems.push(
        `${name}: no line for \`${want.slug}\` (${expected}, merged.json checkChanges)`,
      );
    } else if (line.from !== want.from || line.to !== want.to) {
      problems.push(`${name} \`${want.slug}\`: expected ${expected}`);
    } else if (want.kind != null && line.kind !== want.kind) {
      problems.push(
        `${name} \`${want.slug}\`: kind ${enumLabel(L, 'changeKind', line.kind)}, merged.json says ${enumLabel(L, 'changeKind', want.kind)}`,
      );
    }
  }
  if (previous == null || previousChecksRows(previousChecks) == null) return;
  if (!textHashMatches(previous, ctx.cli)) return;

  // The page text is the same, so `data` needs data that is not page text and that differs.
  for (const change of recurrence.changes) {
    if (change.kind !== 'data') continue;

    const read = NON_TEXT_DATA[change.slug];
    const differs =
      read != null && JSON.stringify(read(previous)) !== JSON.stringify(read(ctx.cli));

    if (!differs && !GSC_DATA_SLUGS.has(change.slug)) {
      problems.push(
        `${name} \`${change.slug}\`: kind ${L.enums.changeKind.data} needs non-text data that differs (CrUX, Lighthouse, Search Console), and the text hash matches. Use ${L.enums.changeKind.rule} or ${L.enums.changeKind.correction}`,
      );
    }
  }
  for (const change of changedChecks(
    previousChecks,
    rows.map((row) => ({ slug: row.slug, result: row.result })),
  )) {
    const line = listed.get(change.slug);
    const expected = `${enumLabel(L, 'result', change.from)} → ${enumLabel(L, 'result', change.to)}`;

    if (line == null) {
      problems.push(
        `${name}: the text hash matches, but \`${change.slug}\` changed (${expected}) with no line and reason`,
      );
    } else if (line.from !== change.from || line.to !== change.to) {
      problems.push(`${name} \`${change.slug}\`: expected ${expected}`);
    }
  }
}

// With the same page text, a report item keeps the severity of the previous item with the same
// title (the optional prefix aside). A change needs an item line under ### Check changes.
function checkItemSeverityChanges(recurrence, items, ctx, { previous, previousChecks }, problems) {
  const { L } = ctx;
  const strip = (title) => title.replace(optionalPrefix(L), '');
  const before = new Map(
    previousItems(previousChecks).map((item) => [strip(item.title), item.severity]),
  );

  if (previous == null || before.size === 0 || !textHashMatches(previous, ctx.cli)) return;

  const listed = new Map(recurrence.items.map((item) => [item.title, item]));

  for (const item of items) {
    const title = strip(item.title);
    const was = before.get(title);

    if (was == null || item.severity == null || was === item.severity) continue;

    const line = listed.get(title);

    if (line == null || line.from !== was || line.to !== item.severity || line.kind == null) {
      problems.push(
        `${L.sections.checkChanges}: the text hash matches, but ${L.values.item} "${title}" changed severity (${was} → ${item.severity}). Keep ${was}, or add "- ${L.values.item} "${title}": ${enumLabel(L, 'severity', was)} → ${enumLabel(L, 'severity', item.severity)}. ${L.enums.changeKind.correction}: <reason>"`,
      );
    }
  }
}

// ---- Preamble facts: Previous run, Delta, Query, Indexation ------------------------------------

const DELTA_LINE = /^overview ([+-]?\d+), geo ([+-]?\d+), seo ([+-]?\d+)\.\s*(.*)$/u;

// The Previous run and Delta lines hold the previousDiff facts. Returns true when the Previous run
// line says none.
function checkPreviousRun(report, ctx, { previous, previousChecks }, problems) {
  const { L } = ctx;
  const f = L.fields;
  const none = L.values.none;
  const run = fieldLine(report.preamble, f.previousRun)?.value;
  const delta = fieldLine(report.preamble, f.delta)?.value;

  if (run == null) return previous == null;
  if (sameLabel(run, none)) {
    if (previous != null) {
      problems.push(
        `${f.previousRun}: --previous names an earlier run, so the line holds its facts, not "${none}"`,
      );
    } else if (delta != null && !sameLabel(delta, none)) {
      problems.push(`${f.delta}: the previous run is ${none}, so the line reads "${none}."`);
    }

    return previous == null;
  }

  const found = delta?.match(DELTA_LINE);
  const causes = Object.values(L.enums.deltaCause);

  if (found == null) {
    problems.push(`${f.delta}: must read "overview <n>, geo <n>, seo <n>. <cause>"`);
  } else if (!causes.some((label) => found[4].startsWith(label))) {
    problems.push(`${f.delta}: the cause after the numbers is one of: ${causes.join('; ')}`);
  }
  if (previous == null) {
    problems.push(
      `${f.previousRun}: the line names an earlier run, so pass --previous with that run's cli-audit.json`,
    );

    return false;
  }

  const diff = previousDiff(null, previous, ctx.cli, previousItems(previousChecks));
  const hash = enumLabel(L, 'hashState', diff.hash);

  if (!run.toLowerCase().includes(hash.toLowerCase())) {
    problems.push(`${f.previousRun}: the text hash state is "${hash}"`);
  }
  for (const kind of ['overview', 'geo', 'seo']) {
    const value = diff.readiness.before[kind];

    if (value != null && numberCount(run, value) === 0) {
      problems.push(`${f.previousRun}: missing the previous ${kind} readiness ${value}`);
    }
  }
  if (diff.blockersBefore.length === 0) {
    if (!hasWord(run, none)) {
      problems.push(
        `${f.previousRun}: the previous run had no blockers, so the line says "${none}"`,
      );
    }
  } else {
    for (const id of diff.blockersBefore) {
      if (!run.includes(id))
        problems.push(`${f.previousRun}: missing the previous blocker \`${id}\``);
    }
  }
  for (const key of ['title', 'h1', 'canonical']) {
    const field = diff.fields[key];

    if (
      field.before != null &&
      !field.same &&
      !normalizeText(run).includes(normalizeText(field.before))
    ) {
      problems.push(
        `${f.previousRun}: the ${key} changed, so give its previous value "${field.before}"`,
      );
    }
  }

  const words = diff.fields.words;

  if (words.before != null && numberCount(run, words.before) === 0) {
    problems.push(`${f.previousRun}: missing the previous word count ${words.before}`);
  }
  if (words.after != null && !words.same && numberCount(run, words.after) === 0) {
    problems.push(
      `${f.previousRun}: the word count changed, so give the current count ${words.after}`,
    );
  }
  if (found == null) return false;

  ['overview', 'geo', 'seo'].forEach((kind, index) => {
    if (Number(found[index + 1]) !== diff.delta[kind]) {
      problems.push(
        `${f.delta} ${kind}: ${found[index + 1]} in md, ${diff.delta[kind]} from the payloads`,
      );
    }
  });

  const cause = enumLabel(L, 'deltaCause', diff.cause);

  if (!found[4].startsWith(cause)) {
    problems.push(`${f.delta}: the cause is "${cause}", the md says "${found[4]}"`);
  }
  if (diff.cliVersion.changed) {
    const before = diff.cliVersion.before ?? none;

    if (!found[4].includes(before) || !found[4].includes(diff.cliVersion.after)) {
      problems.push(
        `${f.delta}: the CLI version changed, so name ${before} → ${diff.cliVersion.after}`,
      );
    }
  }

  return false;
}

// The Query line holds the query and the assumption prefix iff the query is assumed. The
// Indexation line holds the raw indexation values. Returns true when the query is assumed.
function checkContextFacts(report, { L }, context, problems) {
  const f = L.fields;
  const prefix = `${L.values.assumption}.`;
  const query = fieldLine(report.preamble, f.query)?.value;
  const lineAssumed = query != null && query.toLowerCase().startsWith(prefix.toLowerCase());
  const facts = context?.query;

  if (facts != null && query != null) {
    if (typeof facts.value === 'string' && !query.includes(facts.value)) {
      problems.push(`${f.query}: must hold the query "${facts.value}" (context-facts.json)`);
    }
    if (facts.assumed === true && !lineAssumed) {
      problems.push(`${f.query}: the query is assumed, so the line starts with "${prefix}"`);
    } else if (facts.assumed !== true && lineAssumed) {
      problems.push(`${f.query}: the query comes from ${facts.source}, so drop "${prefix}"`);
    }
  }

  const index = context?.indexation;
  const line = fieldLine(report.preamble, f.indexation)?.value;

  if (index != null && line != null) {
    const keys =
      index.source === 'gsc-inspect'
        ? [
            'verdict',
            'coverageState',
            'indexingState',
            'crawledAs',
            'lastCrawlTime',
            'richResultsVerdict',
          ]
        : ['statusCode', 'robots', 'canonical'];

    for (const key of keys) {
      const value = index[key];
      const optionalNone = index.source !== 'gsc-inspect' && key !== 'statusCode';

      if (value == null && optionalNone && !hasWord(line, L.values.none)) {
        problems.push(`${f.indexation}: ${key} is null, so the line says "${L.values.none}"`);
      } else if (value != null && !line.includes(String(value))) {
        problems.push(
          `${f.indexation}: must hold the ${key} value "${value}" (context-facts.json)`,
        );
      }
    }
  }

  return facts != null ? facts.assumed === true : lineAssumed;
}

// ---- Evidence Limits ----------------------------------------------------------------------------

// The install state token of the text after `Lighthouse:` or `Chrome:`, or null. `install failed`
// needs a reason after it.
function installState(text, L) {
  const value = String(text).trim();
  const lower = value.toLowerCase();
  const states = Object.entries(L.enums.install).sort((a, b) => b[1].length - a[1].length);

  for (const [token, label] of states) {
    if (!lower.startsWith(label.toLowerCase())) continue;

    const rest = value.slice(label.length);

    if (token === 'install failed' ? /^\s+\S/u.test(rest) : !/^\p{L}/u.test(rest)) {
      return token;
    }
  }

  return null;
}

// Expected Cuts line values from the payload flags, as cli-facts.md "Payload cuts" describes.
function cutValues(cli) {
  const page = cli.discovery?.auditedPage ?? {};
  const { headings = {}, images = {} } = page;
  const flag = (cut) => (cut === true ? 'truncated' : 'complete');
  const headingCut = (count, list) => (count ?? 0) > (list?.length ?? 0);
  const values = {
    main: flag(page.mainTextTruncated),
    sitemap: flag(cli.discovery?.sitemap?.urlsTruncated),
    links: flag(page.internalLinksTruncated),
    outbound: flag(page.outboundLinksTruncated),
    headings: flag(
      headingCut(headings.h2NonEmpty, headings.h2) || headingCut(headings.h3NonEmpty, headings.h3),
    ),
    images: flag((images.total ?? 0) > (images.items?.length ?? 0)),
    citability: flag(page.citability?.blocksTruncated),
    llms: flag(cli.discovery?.llmsTxt?.linksTruncated),
  };

  if (cli.discovery?.renderedPage != null) values.render = stateOf(cli.discovery.renderedPage);
  if (cli.lighthouse != null) values.lighthouse = stateOf(cli.lighthouse);

  return values;
}

// "ok", or the status and the reason of a Lighthouse or render run that did not finish.
function stateOf({ status, reason }) {
  return status === 'ok' ? 'ok' : `${status} ${reason ?? ''}`.trim();
}

// Evidence Limits: the six owner lines, install lines, Verification counts, the method notice
// right before Cuts, the Cuts line, and the readiness notice as the last line. Returns the
// Verification integers, or null.
function checkEvidenceLimits(report, ctx, merged, problems) {
  const { L, cli } = ctx;
  const f = L.fields;
  const name = L.sections.evidenceLimits;
  const lines = trimmedLines(sectionLines(report, 'evidenceLimits'));
  const resultLabels = Object.values(L.enums.result).sort((a, b) => b.length - a.length);

  for (const [slug, label] of Object.entries(L.evidenceLimits)) {
    const line = lines.find((text) => text.startsWith(`${label}:`));
    const rest = line?.slice(label.length + 1).trimStart();
    const result = rest
      ? resultLabels.find(
          (candidate) =>
            rest.toLowerCase().startsWith(candidate.toLowerCase()) &&
            rest[candidate.length] === '.',
        )
      : null;

    if (line == null) {
      problems.push(`${name}: missing ${label}: line`);
    } else if (result == null) {
      problems.push(`${name} ${label}: write "${label}: <result label>. <note>"`);
    } else if (
      slug === 'gbp-nap' &&
      !['Undefined', 'local-business', undefined, null].includes(cli.discovery?.siteType) &&
      enumToken(L, 'result', result) !== 'not applicable'
    ) {
      problems.push(
        `${label} line must read "${label}: ${L.enums.result['not applicable']}." for siteType ${cli.discovery.siteType}`,
      );
    }
  }
  for (const [tool, missing] of INSTALL_TOOLS) {
    if (!missing(cli)) continue;

    const line = lines.find((text) => text.startsWith(`${tool}:`));

    if (line == null) {
      problems.push(`${name}: missing ${tool} install line, ${tool} is not on this run`);
    } else if (installState(line.slice(tool.length + 1), L) == null) {
      problems.push(
        `${name} ${tool}: state must be ${Object.values(L.enums.install).join(', ')} <reason>`,
      );
    }
  }

  const counts = checkVerificationLine(lines, ctx, merged, problems);
  const cuts = lines.findIndex((text) => text.startsWith(`${f.cuts}:`));

  if (cuts === -1) {
    problems.push(`missing ${f.cuts}: line`);

    return counts;
  }
  checkCuts(lines[cuts], ctx, problems);

  const method = lines[cuts - 1] ?? '';

  if (![50, 40, 12].every((n) => numberCount(method, n) > 0) || numberCount(method, 25) < 2) {
    problems.push(
      `${name}: missing the method notice right before ${f.cuts}: it names the caps 50, 40, 12, and 25 (links and sitemap files)`,
    );
  }
  if (cuts === lines.length - 1) {
    problems.push(`${name}: missing the readiness notice as the last line, after ${f.cuts}`);
  }

  return counts;
}

// The Verification line holds the confirmed, corrected, and insufficient counts in that order.
function checkVerificationLine(lines, { L }, merged, problems) {
  const f = L.fields;
  const line = lines.find((text) => text.startsWith(`${f.verification}:`));

  if (line == null) {
    problems.push(`${L.sections.evidenceLimits}: missing ${f.verification}: line`);

    return null;
  }

  const counts = (line.slice(f.verification.length + 1).match(/\d+/g) ?? []).map(Number);
  const want = merged?.verification;

  if (want != null) {
    const expected = [want.confirmed, want.corrected, want.insufficient];

    if (counts.join() !== expected.join()) {
      problems.push(
        `${f.verification}: ${counts.join(', ')}, merged.json gives ${expected.join(', ')} (confirmed, corrected, insufficient)`,
      );
    }
  } else {
    const total = counts.reduce((sum, n) => sum + n, 0);
    const expected = judgmentSlugs().length;

    if (counts.length !== 3 || total !== expected) {
      problems.push(
        `${f.verification}: counts add up to ${total}, there are ${expected} judgment slugs (three counts: confirmed, corrected, insufficient)`,
      );
    }
  }

  return counts;
}

function findCutTokenAfter(text, token) {
  const prefix = `${token} `;
  let pos = text.indexOf(prefix);

  while (pos !== -1) {
    if (pos === 0 || !/\p{L}/u.test(text.slice(0, pos).slice(-1))) {
      return text.slice(pos + prefix.length);
    }

    pos = text.indexOf(prefix, pos + 1);
  }

  return null;
}

// The Cuts line: each payload cut as a cut label, render and lighthouse as `ok` or a backticked
// `<status> <reason>`.
function checkCuts(line, { L, cli }, problems) {
  const f = L.fields;
  const text = line.slice(f.cuts.length + 1);
  const cuts = Object.values(L.enums.cut).sort((a, b) => b.length - a.length);

  for (const [token, value] of Object.entries(cutValues(cli))) {
    const after = findCutTokenAfter(text, token);

    if (!CUT_TOKENS.includes(token)) {
      const found = after?.match(/^(ok|`[^`]+`)/u)?.[1];
      const shown = value === 'ok' ? 'ok' : `\`${value}\``;

      if (found !== shown)
        problems.push(`${f.cuts} ${token}: md ${found ?? 'missing'}, payload ${shown}`);
      continue;
    }

    const found = after
      ? cuts.find((cut) => {
          if (!after.toLowerCase().startsWith(cut.toLowerCase())) return false;
          const next = after[cut.length] ?? '';

          return next === '' || /^[.\s]$/.test(next);
        })
      : null;
    const expected = enumLabel(L, 'cut', value);

    if (found == null || found.toLowerCase() !== expected.toLowerCase()) {
      problems.push(`${f.cuts} ${token}: md ${found ?? 'missing'}, payload ${expected}`);
    }
  }
}

// ---- Notices, answer block, orphan --------------------------------------------------------------

// The sample notice is the last non-list line of Sample Coverage.
function checkSampleNotice(report, { L }, problems) {
  const lines = trimmedLines(sectionLines(report, 'sampleCoverage')).filter(
    (line) => !line.startsWith('|'),
  );
  const last = lines.at(-1);

  if (last == null || /^[-*]\s/.test(last)) {
    problems.push(
      `${L.sections.sampleCoverage}: missing the sample notice as the last line, after the rows`,
    );
  }
}

// citability-answer-block follows the opening answer_block score: 70 or more is ok, under 50 is a
// problem. From 50 to 69 the worker judges, and the note quotes the opening sentence.
function checkAnswerBlock(rows, { L, cli }, problems) {
  const row = rows.find((entry) => entry.slug === 'citability-answer-block');
  const discovery = cli.discovery ?? {};
  const kind = discovery.auditedPage?.pageKind ?? discovery.pageKind ?? 'Undefined';
  const opening = openingAnswerBlock(cli);

  if (row == null || opening == null || !OPENING_ANSWER_KINDS.has(kind)) return;

  const band = answerBlockBand(opening.score);

  if (band != null) {
    if (row.result !== band) {
      problems.push(
        `Checks citability-answer-block: the opening answer_block score ${opening.score} gives ${enumLabel(L, 'result', band)}. The score band decides this row`,
      );
    }

    return;
  }

  const text = normalizeText(opening.opening);
  const quoted = [...row.note.matchAll(QUOTE)]
    .map((match) => normalizeText(quoteText(match)))
    .some(
      (quote) =>
        (quote.match(/[\p{L}\p{N}]/gu) ?? []).length >= MIN_QUOTE_LETTERS && text.includes(quote),
    );

  if (!quoted) {
    problems.push(
      `Checks citability-answer-block: the opening answer_block score ${opening.score} is from 50 to 69, so the note quotes the opening sentence (citability.opening) in double quotes`,
    );
  }
}

// An orphan on a rotating news home: the audited URL is in the sitemap, Search Console inspection is
// PASS (or this run has no inspection of it), and the site is a publisher or the page an article.
function rotatingHome(cli, gscInspect) {
  const discovery = cli.discovery ?? {};
  const page = discovery.auditedPage ?? {};
  const news =
    [page.siteType, discovery.siteType].includes('publisher') ||
    (page.pageKind ?? discovery.pageKind) === 'article';
  const inspection = (Array.isArray(gscInspect?.inspections) ? gscInspect.inspections : []).find(
    (row) => typeof row?.url === 'string' && pageKey(row.url) === pageKey(cli.url),
  );

  return (
    news &&
    discovery.sitemap?.audited_url_listed === true &&
    (inspection == null || inspection.verdict === 'PASS')
  );
}

// Under that rule, an internal-links Plan entry above low proposes a stable link: a Verify that
// reads `internalLinkIndex` on a context role other than the homepage.
function checkOrphanEntries(plan, { L }, problems) {
  const stablePrefix = `${L.verify.contains} `;
  const isStableVerify = (verify) => {
    const m = verify.match(/^seo-check ([a-z][a-z0-9-]*): `internalLinkIndex` (.+)$/u);

    return m != null && m[1] !== 'homepage' && m[2].startsWith(stablePrefix);
  };

  for (const entry of plan) {
    if (!/\binternal-links\b/.test(entry.source) || entry.severity === 'low') continue;
    if (!entry.verifies.some(isStableVerify)) {
      problems.push(
        `${entry.id}: the audited URL is indexed and in the sitemap, and the news home rotates. An internal-links entry is low, or it links from a stable hub, tag, or category page with a ${L.fields.verify} on that page (seo-check <role>: \`internalLinkIndex\` ${L.verify.contains} \`audited-url\`.)`,
      );
    }
  }
}

// ---- Entry --------------------------------------------------------------------------------------

export function validate(md, cli, proseOrData, maybeData) {
  const data = maybeData ?? proseOrData;
  const {
    labels: L,
    payloads = [cli],
    prefill = null,
    previous = null,
    previousChecks = null,
    gscInspect = null,
    merged = null,
    context = null,
  } = data;
  const authoredMd = stripTechnicalAppendix(md, L);
  const problems = [];
  const report = parseReport(authoredMd, L);
  const ctx = {
    L,
    cli,
    payloads,
    roles: sampleRoles(report),
    rotatingHome: rotatingHome(cli, gscInspect),
    verify: verifyPatterns(L),
  };

  checkStructure(report, ctx, problems);
  checkReadiness(report, ctx, problems);
  checkConfidence(report, ctx, problems);
  checkExpectedBand(report, ctx, problems);
  const brandParts = checkBrandAuthority(report, ctx, problems);
  checkLoopback(report, ctx, problems);
  const previousNone = checkPreviousRun(report, ctx, { previous, previousChecks }, problems);
  const assumedQuery = checkContextFacts(report, ctx, context, problems);

  const plan = splitBy(sectionLines(report, 'plan'), '### ').map((block) => planEntry(block, L));
  const planIds = new Set(plan.map((entry) => entry.id));
  const rows = parseChecks(report, L, problems);

  checkCheckRows(rows, ctx, planIds, assumedQuery, problems);
  checkMergedRows(rows, merged, ctx, problems);
  checkPrefill(rows, prefill, ctx, problems);
  ctx.rows = rows;
  ctx.merged = merged;
  checkPlan(plan, ctx, problems);
  if (cli.scores?.confidence === 'low') checkVerifyFirst(plan, ctx, problems);

  const items = checkItems(report, ctx, planIds, problems);

  checkPlanEvidence(plan, items, problems);
  const priorityLines = checkPriority(report, ctx, plan, items, problems);

  checkReaudit(report, plan, ctx, problems);
  checkReauditContext(report, plan, ctx, problems);
  checkPlanShape(report, plan, ctx, problems);
  checkPlanJoins(plan, rows, problems);
  checkAnswerBlock(rows, ctx, problems);
  if (ctx.rotatingHome) checkOrphanEntries(plan, ctx, problems);

  const recurrence = parseRecurrence(report, L);

  checkRecurrence(recurrence, plan, ctx, { previous, previousNone }, problems);
  checkRecurrenceSource(recurrence, plan, ctx, problems);
  checkCheckChanges(recurrence, rows, ctx, { previous, previousChecks, merged }, problems);
  checkItemSeverityChanges(recurrence, items, ctx, { previous, previousChecks }, problems);

  checkSampleNotice(report, ctx, problems);
  const verificationCounts = checkEvidenceLimits(report, ctx, merged, problems);
  const worksCount = checkWorks(report, rows, ctx, problems);

  checkSearchConsoleTable(report, ctx, problems);
  checkAuditedUrl(report, ctx, problems);
  checkCited(authoredMd, cli, problems);
  checkRawHtml(authoredMd, problems);

  const pool = quotePool(payloads);

  checkQuotes(report, ctx, pool, problems);
  checkPageClaims(report, null, ctx, problems);
  checkCliCodes(report, ctx, problems);
  checkLanguage(report, null, ctx, problems);

  return problems;
}

function main() {
  if (args.includes('--slugs')) {
    process.stdout.write(`${workstreamSlugs().join('\n')}\n`);

    return;
  }
  if (args.includes('--judgment-slugs')) {
    process.stdout.write(`${judgmentSlugs().join('\n')}\n`);

    return;
  }

  const mdPath = argValue('--md');
  const cliPath = argValue('--cli');

  if (mdPath == null || cliPath == null) {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = 1;

    return;
  }

  let problems;

  try {
    const dir = dirname(cliPath);
    const md = readFileSync(mdPath, 'utf8');
    const cli = readJson(cliPath);
    const labelsPath = argValue('--labels') ?? join(dir, 'labels.json');
    const previousPath = argValue('--previous');

    if (!existsSync(labelsPath)) {
      problems = [`missing labels.json: run labels.mjs --lang <tag> --work <dir> (${labelsPath})`];
    } else {
      const labels = readJson(labelsPath);

      problems = checkLabels(labels);
      if (problems.length === 0) {
        problems = validate(md, cli, null, {
          labels,
          payloads: [cli, ...siblingPayloads(cliPath)],
          prefill: readOptional(argValue('--prefill'), join(dir, 'checks-prefill.json')),
          previous: previousPath == null ? null : readJson(previousPath),
          previousChecks:
            previousPath == null
              ? null
              : readOptional(
                  argValue('--previous-checks'),
                  join(dirname(previousPath), 'previous-checks.json'),
                ),
          gscInspect: readOptional(argValue('--gsc-inspect'), join(dir, 'gsc-inspect.json')),
          merged: readOptional(argValue('--merged'), join(dir, 'merged.json')),
          context: readOptional(argValue('--context'), join(dir, 'context-facts.json')),
        });
      }
    }
  } catch (error) {
    problems = [`cannot read input: ${error.message}`];
  }

  if (problems.length > 0) {
    // Problems quote report text, so control characters are dropped before they reach the terminal.
    const safe = problems
      .join('\n')
      .replace(/[\u{0}-\u{9}\u{B}-\u{1F}\u{7F}-\u{9F}]/gu, '')
      .replace(INVISIBLE_FORMAT, '');

    process.stderr.write(`${safe}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
