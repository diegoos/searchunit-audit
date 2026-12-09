import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { rulesVersion } from './audit-sections.mjs';
import {
  BRAND_PARTS,
  BRAND_WEIGHT,
  COMPONENT_WEIGHTS,
  brandAuthorityScore,
  overallWithBrand,
} from './brand-authority.mjs';
import { createI18n } from './html/i18n.mjs';
import { createNormalizer } from './html/normalize.mjs';
import { createRenderer } from './html/render.mjs';
import { builtInLabels, checkLabels, isLangTag } from './labels.mjs';
import { parseAuditMarkdown } from './parse-audit-md.mjs';
import { appendTechnicalAppendix } from './technical-appendix.mjs';

const args = process.argv.slice(2);
const marker = '<script type="application/json" id="audit-data"></script>';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function optionalArg(name) {
  const index = args.indexOf(name);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? null : value;
}

function hasFlag(name) {
  return args.includes(name);
}

function arg(name) {
  const value = optionalArg(name);

  if (value === null) fail(`Missing ${name}`);

  return value;
}

// Usage: fill-audit-html.mjs --template <index.html> --md <audit-report.md> --cli <cli.json>
//   --out <report.html> [--labels <labels.json>] [--merged <merged.json>] [--lang <tag>] [--no-appendix]
const templatePath = arg('--template');
const mdPath = arg('--md');
const outPath = arg('--out');
const cliPath = arg('--cli');
const noAppendix = hasFlag('--no-appendix');
const html = readFileSync(templatePath, 'utf8');

if (!html.includes(marker)) fail('Template has no audit-data slot');
if (!existsSync(mdPath)) fail(`Missing markdown report ${mdPath}`);

const cli = readCli(cliPath);
const labels = readLabels(optionalArg('--labels'), cliPath, mdPath, optionalArg('--lang'));
const lang = labels.lang;
const merged = readOptionalMerged(optionalArg('--merged'), cliPath, mdPath);
const mdRaw = readFileSync(mdPath, 'utf8');
const parsed = parseAuditMarkdown(mdRaw, labels);
const withMeta = mergeCheckMetadata(parsed, merged);
const proseBody = withBrandScores(stripContextLabels(withMeta, labels), cli);

const i18n = createI18n(lang, labels, proseBody.lang);
const norm = createNormalizer(i18n);
const renderer = createRenderer(i18n, norm);
const doc = norm.normalize({
  kind: 'searchunit-audit-fill',
  cli,
  prose: proseBody,
  componentWeights: COMPONENT_WEIGHTS,
  brandWeight: BRAND_WEIGHT,
});
const bodyHtml = renderer.render(doc);
const meta = renderer.headerMeta(doc);

const payload = {
  kind: 'searchunit-audit-fill',
  cli: trimCliForHtml(cli),
  prose: {
    lang: proseBody.lang,
    checks: proseBody.checks,
    wrong: proseBody.wrong.map(({ title, severity }) => ({ title, severity })),
    improve: proseBody.improve.map(({ title, severity }) => ({ title, severity })),
  },
  labels,
  componentWeights: COMPONENT_WEIGHTS,
  brandWeight: BRAND_WEIGHT,
  rulesVersion: rulesVersion(),
};

const json = JSON.stringify(payload).replaceAll('<', '\\u003c');
const filled = fillTemplateHtml(withLang(html, lang), { bodyHtml, meta, json, esc: i18n.esc });

writeFileSync(outPath, filled);

if (!noAppendix) {
  appendTechnicalAppendix(mdPath, cli, labels);
}

function readLabels(explicit, cliFile, mdFile, explicitLang) {
  const candidates = explicit
    ? [explicit]
    : [join(dirname(cliFile), 'labels.json'), join(dirname(mdFile), 'labels.json')];

  let map = null;

  for (const path of candidates) {
    if (!existsSync(path)) continue;

    try {
      map = JSON.parse(readFileSync(path, 'utf8'));
      break;
    } catch (error) {
      fail(`Cannot read the label map ${path}: ${error.message}`);
    }
  }

  if (map === null) {
    if (explicit !== null) fail(`Missing label map ${explicit}`);

    const tag = explicitLang ?? 'en';

    if (!isLangTag(tag)) fail(`Invalid --lang ${tag}`);
    map = builtInLabels(tag);
    if (map === null) {
      fail(`No label map for ${tag}: pass --labels or write labels.json next to --cli`);
    }
  }

  const expectedLang = explicitLang ?? map.lang;
  const problems = checkLabels(map, expectedLang);

  if (problems.length > 0) fail(`Label map is not valid:\n${problems.join('\n')}`);

  return map;
}

function readOptionalMerged(explicit, cliFile, mdFile) {
  const candidates = explicit
    ? [explicit]
    : [join(dirname(cliFile), 'merged.json'), join(dirname(mdFile), 'merged.json')];

  for (const path of candidates) {
    if (!existsSync(path)) continue;

    try {
      return JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      fail(`Cannot read merged file ${path}: ${error.message}`);
    }
  }

  if (explicit !== null) fail(`Missing merged file ${explicit}`);

  return null;
}

function mergeCheckMetadata(prose, merged) {
  if (!merged || !Array.isArray(merged.checks) || !Array.isArray(prose?.checks)) return prose;

  const bySlug = new Map(merged.checks.map((row) => [row?.slug, row]));
  const checks = prose.checks.map((row) => {
    const match = bySlug.get(row?.slug);

    if (!match) return row;

    return {
      ...row,
      ...(row.basis == null && match.basis != null ? { basis: match.basis } : {}),
      ...(row.plan == null ? { plan: [] } : {}),
      ...(row.factsHash == null && typeof match.factsHash === 'string' && match.factsHash !== ''
        ? { factsHash: match.factsHash }
        : {}),
    };
  });

  return { ...prose, checks };
}

function readCli(path) {
  const cli = JSON.parse(readFileSync(path, 'utf8'));

  if (cli?.command == null || cli?.scores == null) {
    fail('CLI JSON needs command and scores. Pass the file that searchunit audit -o writes.');
  }

  return cli;
}

function pickDefined(source, keys) {
  const picked = {};

  for (const key of keys) {
    if (source[key] !== undefined) picked[key] = source[key];
  }

  return picked;
}

function trimCliForHtml(cli) {
  const { seo: _seo, geo: _geo, findings: _findings, discovery, ...rest } = cli;

  if (!discovery || typeof discovery !== 'object') return rest;

  const page = discovery.auditedPage;
  const trimmedPage = page
    ? pickDefined(page, [
        'title',
        'h1',
        'headings',
        'wordCount',
        'canonicalUrl',
        'mainTextSha256',
        'visibleTextSha256',
      ])
    : undefined;

  return {
    ...rest,
    discovery: {
      ...pickDefined(discovery, ['siteType', 'pageKind', 'crux']),
      ...(trimmedPage !== undefined ? { auditedPage: trimmedPage } : {}),
    },
  };
}

function fillTemplateHtml(htmlSource, { bodyHtml, meta, json, esc }) {
  const targetUrl = meta.href ? `<a href="${esc(meta.href)}">${esc(meta.url)}</a>` : esc(meta.url);
  const targetUrlHtml = meta.host ? `${esc(meta.urlLabel)} ${targetUrl}` : '';
  const bodyAttrs =
    ` data-theme-dark="${esc(meta.themeDarkLabel)}"` +
    ` data-theme-light="${esc(meta.themeLightLabel)}"` +
    ` data-finding-one="${esc(meta.findingOne)}"` +
    ` data-finding-many="${esc(meta.findingMany)}"`;

  return htmlSource
    .replace('<title>SearchUnit Audit</title>', () => `<title>${esc(meta.title)}</title>`)
    .replace('<body>', () => `<body${bodyAttrs}>`)
    .replace(
      '<a class="skip" id="skip" href="#readiness" hidden>Skip to the score</a>',
      () => `<a class="skip" id="skip" href="#readiness">${esc(meta.skipLabel)}</a>`,
    )
    .replace(
      '<h1 class="page-url" id="target">No URL open.</h1>',
      () => `<h1 class="page-url" id="target">${esc(meta.targetText)}</h1>`,
    )
    .replace('<p class="page-full" id="target-url" hidden></p>', () =>
      meta.host ? `<p class="page-full" id="target-url">${targetUrlHtml}</p>` : '',
    )
    .replace(
      '<span id="fetched-at">Date and time appear with the report.</span>',
      () => `<span id="fetched-at">${esc(meta.fetchedAtText)}</span>`,
    )
    .replace('<span class="chip" id="pill-command" hidden></span>', () =>
      meta.command ? `<span class="chip" id="pill-command">${esc(meta.command)}</span>` : '',
    )
    .replace(
      '<span class="chip" id="pill-crux" hidden></span>',
      () =>
        `<span class="chip" id="pill-crux" title="${esc(meta.cruxTitle)}">${esc(meta.cruxText)}</span>`,
    )
    .replace('<span class="chip warn" id="notice" hidden></span>', () =>
      meta.isExample ? `<span class="chip warn" id="notice">${esc(meta.exampleNotice)}</span>` : '',
    )
    .replace('<div id="report" hidden></div>', () => `<div id="report">${bodyHtml}</div>`)
    .replace(marker, () => `<script type="application/json" id="audit-data">${json}</script>`);
}

function withBrandScores(value, cli) {
  if (value.brand == null) return value;

  const brand = value.brand;
  const parts = {};

  for (const [key] of BRAND_PARTS) {
    const part = brand[key] ?? null;

    if (key === 'presence' && part === null) {
      fail('Brand presence must be an integer from 0 to 100');
    }
    if (part !== null && (!Number.isInteger(part) || part < 0 || part > 100)) {
      fail(`Brand ${key} must be an integer from 0 to 100, or null`);
    }
    parts[key] = part;
  }

  const score = brandAuthorityScore(parts);

  if (!Array.isArray(cli.scores.breakdown)) {
    fail('CLI JSON has no scores.breakdown. Pass the file that searchunit audit -o writes.');
  }

  const overall = overallWithBrand(cli.scores.breakdown, score);

  if (overall === null) {
    fail('Brand authority needs a scored CLI component for the overall.');
  }

  return { ...value, brand: { parts, score, overall } };
}

function stripContextLabels(value, labels) {
  const context = value.context.map((item) => {
    const name = item?.key != null ? labels.fields?.[item.key] : item?.label;

    if (!name || typeof item.value !== 'string') return item;

    const prefix = `${name.trim()}:`;
    const text = item.value.trim();

    if (!text.toLowerCase().startsWith(prefix.toLowerCase())) return item;

    const rest = text.slice(prefix.length).trim();

    return rest === '' ? item : { ...item, value: rest };
  });

  return { ...value, context };
}

function withLang(source, lang) {
  if (!/<html\b/i.test(source)) fail('Template has no html element');

  return source.replace(/<html\b[^>]*>/i, `<html lang="${lang}">`);
}
