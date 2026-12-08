import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { judgmentSlugs } from './audit-sections.mjs';
import {
  answerBlockBand,
  CHECK_RESULTS,
  factsHash,
  findingLevel,
  isLoopbackUrl,
  MECHANICAL_SLUGS,
  OPENING_ANSWER_KINDS,
  openingAnswerBlock,
} from './audit-vocabulary.mjs';
import { pageKey } from './page-key.mjs';
import { previousChecksRows, textHashMatches } from './previous-run.mjs';

// Writes checks-prefill.json: one data row for each mechanical slug that the run files decide: the
// primary audit payload, the cli-seo-<n>.json context payloads, and the Search Console files. A slug
// they cannot decide gets no row, and a worker judges it. A row holds no sentence:
// { slug, result, evidence, basis, reasonCode, facts, mention, factsHash }. The writer agent writes
// the Checks note from `facts`, and the note contains each `mention` string verbatim.
// It also writes the `citability-answer-block` row (`basis: "band"`) when the opening answer_block
// score is in a band (70 or more, or under 50), and the `measurement` row when Search Console has no
// row for the audited URL (or was not used). When the previous run has the same text hash, each
// judgment slug with no rule row starts from the previous result: a row with `basis: "previous"` that
// carries the previous note apart, in `previous`. The worker still judges that slug, and a changed
// result needs a typed reason (workstreams.md Mechanical rows).
// The previous files are previous-cli-audit.json and previous-checks.json next to --cli, unless
// --previous and --previous-checks name them. labels.json next to --cli, when present, maps a
// legacy previous result label to its token.
// It also writes context-facts.json next to --out: { query, indexation } (contextFacts).
// Stdout: {"rows":<n>,"query":{...},"indexation":{...}}. --query is the user's query, when the
// user named one.
// Usage: prefill-checks.mjs --cli <cli-audit.json> [--out <checks-prefill.json>] [--query <text>] [--previous <file>] [--previous-checks <file>]
const OBSERVED = 'observed';
const NOT_OBSERVED = 'not observed';
const INSUFFICIENT = 'insufficient';
const NOT_APPLICABLE = 'not applicable';
const DIRECT = 'direct';
const LAB = 'lab';
const TWO_MIB = 2 * 1024 * 1024;
const PROXY = 'proxy';
// workstreams.md title and description bands, in characters.
const TITLE_BAND = [50, 60];
const DESCRIPTION_BAND = [120, 160];
// The ideal meta description band, in characters (workstreams.md meta-length-uniqueness).
const DESCRIPTION_IDEAL = [150, 155];
// The five headers that move the technical component on a public URL (workstreams.md iframe-header).
const SECURITY_HEADERS = [
  'strict-transport-security',
  'content-security-policy',
  'x-frame-options',
  'x-content-type-options',
  'referrer-policy',
];
const ENTITY_TYPES = ['Organization', 'Person'];
// Core Web Vitals p75 targets: [payload metric, label, good max, unit].
const CWV_TARGETS = [
  ['largest_contentful_paint', 'LCP', 2500, 'ms'],
  ['interaction_to_next_paint', 'INP', 200, 'ms'],
  ['cumulative_layout_shift', 'CLS', 0.1, null],
];
// The site note lists at most this many colliding queries.
const SITE_NOTE_QUERIES = 5;
// A row names at most this many mention tokens.
const MAX_MENTION = 4;
const RESULT_TOKENS = new Set([...CHECK_RESULTS, NOT_APPLICABLE]);
const args = process.argv.slice(2);

function argValue(name) {
  const index = args.indexOf(name);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? null : value;
}

// A rule verdict. `code` is the case part of the reason code: prefillChecks prefixes the slug.
function verdict(result, evidence, code, { facts = {}, mention = [] } = {}) {
  return {
    result,
    evidence,
    code,
    facts,
    mention: mention.filter((token) => token != null && token !== '').map(String),
  };
}

const observed = (code, data, evidence = DIRECT) => verdict(OBSERVED, evidence, code, data);
const notObserved = (code, data, evidence = DIRECT) => verdict(NOT_OBSERVED, evidence, code, data);
const undecided = (code, data) => verdict(INSUFFICIENT, INSUFFICIENT, code, data);
// Only gbp-nap uses `not applicable`: the business is not local (workstreams.md gbp-nap).
const notApplicable = (code, data) => verdict(NOT_APPLICABLE, DIRECT, code, data);

function findingById(cli, id) {
  return (cli.findings ?? []).find((finding) => finding.id === id) ?? null;
}

// The facts of one CLI finding: its id, its level (null when the payload has no such finding),
// and the CLI `code` and `data` when the payload carries them.
function findingFacts(cli, id) {
  const finding = findingById(cli, id);

  return {
    id,
    level: finding == null ? null : findingLevel(finding),
    ...(finding?.code != null ? { code: finding.code } : {}),
    ...(finding?.data != null ? { data: finding.data } : {}),
  };
}

// Ids of the findings that match the pattern and have a level in the list.
function flaggedIds(cli, pattern, levels = ['fail', 'warn']) {
  return (cli.findings ?? [])
    .filter((finding) => pattern.test(finding.id))
    .filter((finding) => levels.includes(findingLevel(finding)))
    .map((finding) => finding.id);
}

function blockerIds(cli) {
  return (cli.blockers ?? []).map((blocker) => blocker.id);
}

function normalize(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function viewportRule({ page }) {
  if (typeof page.viewport !== 'boolean') return null;

  const data = { facts: { viewport: page.viewport } };

  return page.viewport ? notObserved('present', data) : observed('missing', data);
}

function redirectsRule({ cli }) {
  const data = {
    facts: { finding: findingFacts(cli, 'discovery:redirects') },
    mention: ['discovery:redirects'],
  };

  return flaggedIds(cli, /^discovery:redirects$/).length > 0
    ? observed('chain', data)
    : notObserved('not-flagged', data);
}

function sitemapUrlRule({ cli, discovery }) {
  const sitemap = discovery.sitemap ?? {};
  const facts = {
    fetchStatus: sitemap.fetchStatus ?? null,
    auditedUrlListed: sitemap.audited_url_listed ?? null,
    coverage: sitemap.coverage ?? null,
    filesRead: sitemap.filesRead ?? null,
  };

  if (sitemap.fetchStatus === 'missing') {
    return notObserved('missing', { facts, mention: ['fetchStatus'] });
  }
  if (sitemap.fetchStatus === 'error') {
    return undecided('fetch-error', { facts, mention: ['fetchStatus'] });
  }
  if (flaggedIds(cli, /^discovery:sitemap-indexable$/).length > 0) {
    return observed('listed-not-indexable', {
      facts: { ...facts, finding: findingFacts(cli, 'discovery:sitemap-indexable') },
      mention: ['discovery:sitemap-indexable'],
    });
  }
  if (sitemap.audited_url_listed === true) return notObserved('listed', { facts });
  if (sitemap.coverage === 'partial') {
    return undecided('partial', { facts, mention: [sitemap.filesRead] });
  }
  if (sitemap.audited_url_listed === false && sitemap.coverage === 'complete') {
    return observed('not-listed', { facts });
  }

  return null;
}

function htmlBytesRule({ cli, page }) {
  const byteLength = typeof page.byteLength === 'number' ? page.byteLength : null;

  if (blockerIds(cli).includes('oversized_html')) {
    return observed('oversized-html', {
      facts: {
        blocker: 'oversized_html',
        byteLength,
        criticalPastIndexLimit: page.criticalPastIndexLimit ?? null,
      },
      mention: ['blocker:oversized_html'],
    });
  }
  if (flaggedIds(cli, /^meta:charset$/).length > 0) {
    return observed('charset', {
      facts: { finding: findingFacts(cli, 'meta:charset') },
      mention: ['meta:charset'],
    });
  }
  if (byteLength == null || byteLength > TWO_MIB) return null;

  return notObserved('under-limit', {
    facts: { byteLength, limitBytes: TWO_MIB, charsetFlagged: false },
    mention: [byteLength],
  });
}

function speakableRule({ page }) {
  if (typeof page.hasSpeakable !== 'boolean') return null;

  const data = { facts: { hasSpeakable: page.hasSpeakable } };

  return page.hasSpeakable ? notObserved('present', data) : observed('missing', data);
}

// The CrUX result for the audited URL, else the first one.
function cruxResult(cli, discovery) {
  const results = discovery.crux?.results ?? [];

  const audited = pageKey(cli.url);

  return results.find((result) => pageKey(result.url) === audited) ?? results[0] ?? null;
}

// The CLI error codes of discovery.crux, when the payload carries them.
function cruxErrorCodes(discovery) {
  const codes = discovery.crux?.errorCodes;

  return Array.isArray(codes) && codes.length > 0 ? { errorCodes: codes } : {};
}

function cruxRule({ cli, discovery }) {
  if (cli.cruxApiKeyAvailable === false) {
    return undecided('no-key', {
      facts: { cruxApiKeyAvailable: false },
      mention: ['cruxApiKeyAvailable'],
    });
  }
  // With a key, the CLI still skips CrUX on a loopback URL.
  if (discovery.crux?.status === 'skipped') {
    return undecided('skipped', {
      facts: { status: 'skipped', ...cruxErrorCodes(discovery) },
      mention: ['discovery.crux'],
    });
  }
  if (blockerIds(cli).includes('poor_core_web_vitals')) {
    return observed('poor-cwv-blocker', {
      facts: { blocker: 'poor_core_web_vitals' },
      mention: ['blocker:poor_core_web_vitals'],
    });
  }

  const result = cruxResult(cli, discovery);
  const urlLevel = result?.url_data != null;
  const metrics = (urlLevel ? result.url_data : result?.origin_data)?.metrics ?? {};
  // CLS p75 can be a numeric string, so a value counts only when it parses as a number.
  const measured = CWV_TARGETS.filter(
    ([key]) => metrics[key]?.p75 != null && metrics[key].p75 !== '',
  )
    .map(([key, metric, target, unit]) => ({ metric, p75: Number(metrics[key].p75), target, unit }))
    .filter((metric) => Number.isFinite(metric.p75));

  if (measured.length === 0) {
    return undecided('no-metrics', {
      facts: { status: discovery.crux?.status ?? null, ...cruxErrorCodes(discovery) },
      mention: ['discovery.crux'],
    });
  }

  // The report names the audited URL in words, so `scopeUrl` is null for the audited URL.
  const scope = !urlLevel
    ? { scope: 'origin', scopeUrl: result.origin ?? null }
    : result.url == null || pageKey(result.url) === pageKey(cli.url)
      ? { scope: 'audited-url', scopeUrl: null }
      : { scope: 'url', scopeUrl: result.url };
  const evidence = urlLevel ? DIRECT : PROXY;
  const misses = measured.filter((metric) => metric.p75 > metric.target);
  const facts = { ...scope, metrics: measured, misses: misses.map((metric) => metric.metric) };

  if (misses.length > 0) {
    return observed(
      'field-miss',
      { facts, mention: misses.flatMap(({ metric, p75 }) => [metric, p75]).slice(0, MAX_MENTION) },
      evidence,
    );
  }

  return notObserved(
    'field-pass',
    { facts, mention: measured.map((metric) => metric.metric) },
    evidence,
  );
}

function lighthouseLabRule({ cli }) {
  const lighthouse = cli.lighthouse;

  if (!lighthouse) return null;
  if (lighthouse.status !== 'ok') {
    return undecided('not-run', {
      facts: { status: lighthouse.status ?? null, reason: lighthouse.reason ?? null },
      mention: [lighthouse.status, lighthouse.reason],
    });
  }

  const failed = (lighthouse.failedAudits ?? []).map((audit) => audit.id);

  if (failed.length === 0) {
    return notObserved('no-failed-audits', { facts: { status: 'ok', failedAudits: [] } }, LAB);
  }

  return observed(
    'failed-audits',
    { facts: { status: 'ok', failedAudits: failed }, mention: failed.slice(0, MAX_MENTION) },
    LAB,
  );
}

function mobileParityRule({ cli, discovery }) {
  if (discovery.mobilePage == null) {
    const error = discovery.mobileFetchError ?? null;

    return undecided('no-snapshot', { facts: { mobileFetchError: error }, mention: [error] });
  }

  const data = {
    facts: { finding: findingFacts(cli, 'discovery:mobile') },
    mention: ['discovery:mobile'],
  };

  return flaggedIds(cli, /^discovery:mobile$/).length > 0
    ? observed('differs', data)
    : notObserved('matches', data);
}

function paginationRule({ page, discovery }) {
  const pagination = page.pagination ?? {};

  if (pagination.next != null || pagination.prev != null) return null;

  const pageKind = page.pageKind ?? discovery.pageKind ?? null;
  const data = { facts: { pageKind, next: null, prev: null } };

  return pageKind === 'listing'
    ? observed('listing-no-links', data)
    : notObserved('no-links', data);
}

function hreflangRule({ cli, page }) {
  if (flaggedIds(cli, /^meta:hreflang$/).length > 0) {
    return observed('flagged', {
      facts: { finding: findingFacts(cli, 'meta:hreflang') },
      mention: ['meta:hreflang'],
    });
  }

  const links = (page.hreflangLinks ?? []).length;
  const headers = (page.headerHreflang ?? []).length;

  // Return links on context URLs need judgment, so markup present stays undecided here.
  if (links > 0 || headers > 0) return null;

  return notObserved('no-markup', {
    facts: { hreflangLinks: links, headerHreflang: headers },
    mention: ['hreflang'],
  });
}

function h1TextRule({ page }) {
  const headings = page.headings ?? {};

  if (typeof headings.h1Count !== 'number' || typeof headings.h1ElementCount !== 'number') {
    return null;
  }

  const facts = { h1Count: headings.h1Count, h1ElementCount: headings.h1ElementCount };

  if (headings.h1ElementCount === 0) return observed('no-element', { facts });
  if (headings.h1Count === 0) return observed('empty', { facts });
  if (headings.h1Count > 1) return observed('multiple', { facts, mention: [headings.h1Count] });

  return notObserved('one', { facts });
}

function headingHierarchyRule({ cli, page }) {
  const data = {
    facts: { finding: findingFacts(cli, 'content:heading-order') },
    mention: ['content:heading-order'],
  };

  if (flaggedIds(cli, /^content:heading-order$/).length > 0) return observed('skipped-level', data);

  // The outline stops at 60 headings, so a clean result past that cut stays undecided.
  if ((page.headings?.outline ?? []).length >= 60) return null;

  return notObserved('in-order', data);
}

// A question heading is an H2 or H3 whose text ends with `?` (editorial check rules).
function questionHeadingsRule({ page }) {
  const headings = page.headings;

  if (!Array.isArray(headings?.h2) || !Array.isArray(headings?.h3)) return null;

  const listed = headings.h2.length + headings.h3.length;
  // The lists skip empty headings, so the count of non-empty headings is compared with the lists.
  const total =
    (headings.h2NonEmpty ?? headings.h2Count ?? 0) + (headings.h3NonEmpty ?? headings.h3Count ?? 0);

  // A list the payload cut stays unjudged.
  if (listed < total) return null;

  const questions = [...headings.h2, ...headings.h3].filter((text) =>
    /\?\s*$/.test(String(text).trim()),
  ).length;
  const facts = { questionHeadings: questions, headingsRead: listed };

  return questions > 0
    ? notObserved('present', { facts, mention: [questions] })
    : notObserved('none', { facts });
}

function schemaInventoryRule({ discovery, page }) {
  const structured = page.structuredData ?? {};
  const types = structured.types ?? [];
  const formats = page.markupFormats ?? structured.markupFormats ?? {};
  const missingType = formats.jsonld_blocks_missing_type ?? 0;
  const otherTypes = [...(formats.microdata_types ?? []), ...(formats.rdfa_types ?? [])];

  if (types.length === 0) {
    // A CMS can add JSON-LD in the browser, so the rendered DOM is checked before absence is observed.
    const rendered = discovery.renderedPage;

    if (rendered?.status !== 'ok') return null;

    const renderedTypes = rendered.structuredDataTypes ?? [];
    const facts = { types: [], renderedTypes };

    // Type names come from the page, so they stay in `facts` and never in `mention`.
    return renderedTypes.length === 0
      ? observed('none', { facts, mention: ['JSON-LD'] })
      : notObserved('rendered-only', { facts, mention: ['JSON-LD'] });
  }
  if (missingType > 0) {
    return observed('missing-type', {
      facts: { types, jsonldBlocksMissingType: missingType },
      mention: ['@type', missingType],
    });
  }
  if (otherTypes.length > 0 && !otherTypes.some((type) => types.includes(type))) {
    return observed('format-mismatch', { facts: { types, otherTypes } });
  }

  return notObserved('present', { facts: { types }, mention: ['JSON-LD'] });
}

function socialTagsRule({ cli, page }) {
  if (!page.social) return null;

  const openGraph = page.social.openGraph ?? {};
  const twitter = page.social.twitter ?? {};
  const missing = [
    ['og:title', openGraph.title],
    ['og:image', openGraph.image],
    ['og:type', openGraph.type],
    ['twitter:card', twitter.card],
  ]
    .filter(([, value]) => value == null)
    .map(([name]) => name);
  // meta:og_url maps to the canonical slug in cli-facts.md, not to social-tags.
  const flagged = flaggedIds(cli, /^meta:(og_(?!url$)|twitter_|og-image-hero)/);
  const facts = { missing, flagged };

  if (missing.length > 0) {
    return observed('missing', { facts, mention: [...missing, ...flagged].slice(0, MAX_MENTION) });
  }
  if (flagged.length > 0) {
    return observed('flagged', { facts, mention: flagged.slice(0, MAX_MENTION) });
  }
  if (page.title && normalize(openGraph.title) !== normalize(page.title)) {
    return observed('og-title-differs', {
      facts: { ...facts, ogTitle: openGraph.title, title: page.title },
      mention: ['og:title'],
    });
  }

  return notObserved('complete', { facts, mention: ['og:title'] });
}

function promptInjectionRule({ cli }) {
  const finding = findingFacts(cli, 'content:prompt-injection');

  if (finding.level == null) return null;

  const passages = finding.data?.passageCount ?? 0;
  const invisible = finding.data?.invisibleFieldCount ?? 0;
  const facts = { passageCount: passages, invisibleFieldCount: invisible, level: finding.level };

  if (finding.level === 'pass') {
    return notObserved('clean', { facts, mention: ['content:prompt-injection'] });
  }

  const count = passages > 0 ? passages : invisible;

  return observed(passages > 0 ? 'passages' : 'invisible', {
    facts,
    mention: count > 0 ? ['content:prompt-injection', count] : ['content:prompt-injection'],
  });
}

function llmsTxtRule({ cli }) {
  const flagged = flaggedIds(cli, /^(discovery:llms|llms:|llms-full:)/);
  const facts = { flagged };

  return flagged.length > 0
    ? observed('flagged', { facts, mention: flagged.slice(0, MAX_MENTION) })
    : notObserved('not-flagged', { facts, mention: ['llms.txt'] });
}

function urlStructureRule({ cli }) {
  const finding = findingFacts(cli, 'content:url-structure');
  const data = { facts: { finding }, mention: ['content:url-structure'] };

  return finding.level === 'warn' || finding.level === 'info'
    ? observed('flagged', { ...data, mention: ['content:url-structure', finding.level] })
    : notObserved('not-flagged', data);
}

function lengthRule({ value, band, contexts, field }) {
  if (typeof value !== 'string' || value.trim() === '') return null;

  const length = value.trim().length;
  const repeatedOn = contexts
    .filter((page) => normalize(page[field] ?? '') === normalize(value))
    .map((page) => page.url ?? null);
  const facts = { length, band, repeatedOn };

  if (length < band[0] || length > band[1]) {
    return observed('out-of-band', { facts, mention: [length, `${band[0]}-${band[1]}`] });
  }
  if (repeatedOn.length > 0) {
    return observed('repeated', { facts, mention: repeatedOn.slice(0, MAX_MENTION) });
  }

  return notObserved('unique-in-band', { facts, mention: [length] });
}

function titleLengthRule({ cli, page, contexts }) {
  const row = lengthRule({ value: page.title, band: TITLE_BAND, contexts, field: 'title' });

  if (row == null || row.code === 'repeated') return row;

  const finding = findingFacts(cli, 'meta:title');
  const matchesHeadline = finding.data?.matchesHeadline === true;
  const truncated = finding.data?.truncated === true;

  if (truncated) {
    return observed('truncated', {
      facts: { ...row.facts, level: finding.level, truncated: true, matchesHeadline },
      mention: [row.facts.length, 'truncated'],
    });
  }
  if (matchesHeadline) {
    return notObserved('headline', {
      facts: { ...row.facts, level: finding.level, matchesHeadline: true },
      mention: [row.facts.length, 'H1'],
    });
  }
  if (finding.level === 'warn' || finding.level === 'fail') {
    return observed('out-of-band', {
      facts: { ...row.facts, level: finding.level, matchesHeadline: false },
      mention: row.mention,
    });
  }
  if (finding.level === 'pass') {
    return notObserved('unique-in-band', {
      facts: { ...row.facts, level: 'pass', matchesHeadline: false },
      mention: [row.facts.length],
    });
  }

  return row;
}

function metaLengthRule({ cli, page, contexts }) {
  if (page.metaDescription == null || page.metaDescription.trim() === '') {
    return observed('empty', { facts: { length: 0 } });
  }

  const row = lengthRule({
    value: page.metaDescription,
    band: DESCRIPTION_BAND,
    contexts,
    field: 'metaDescription',
  });
  const finding = findingFacts(cli, 'meta:description');

  if (row?.result === NOT_OBSERVED && finding.data?.truncated === true) {
    return observed('truncated', {
      facts: { ...row.facts, finding },
      mention: [row.facts.length, 'truncated'],
    });
  }
  if (row?.result === NOT_OBSERVED && (finding.level === 'warn' || finding.level === 'fail')) {
    return notObserved('in-band-cli-flag', {
      facts: { ...row.facts, ideal: DESCRIPTION_IDEAL, finding },
      mention: [
        row.facts.length,
        'meta:description',
        `${DESCRIPTION_IDEAL[0]}-${DESCRIPTION_IDEAL[1]}`,
      ],
    });
  }

  return row;
}

function crawlerStatuses(discovery) {
  return discovery.crawlerAccess?.crawlers ?? [];
}

function crawlerAccessRule({ discovery }) {
  const crawlers = crawlerStatuses(discovery);

  if (crawlers.length === 0) return null;

  const closed = crawlers
    .filter((crawler) => crawler.status !== 'allowed')
    .map(({ bot, status }) => ({ bot, status }));
  const facts = { crawlers: crawlers.length, notAllowed: closed };

  return closed.length > 0
    ? observed('not-allowed', {
        facts,
        mention: closed.map((crawler) => crawler.bot).slice(0, MAX_MENTION),
      })
    : notObserved('all-allowed', { facts });
}

function httpsRule({ cli, page }) {
  const url = page.url ?? cli.url;

  if (typeof url !== 'string') return null;
  if (isLoopbackUrl(url)) {
    const finding = findingFacts(cli, 'discovery:https');
    const data = { facts: { loopback: true, finding }, mention: ['discovery:https'] };

    if (finding.level === 'warn') return observed('loopback-breaks', data);
    if (finding.level === 'pass') return notObserved('loopback-ready', data);

    // An info result names a dev host URL or a passive subresource, which the worker judges.
    return null;
  }
  if (!url.startsWith('https://')) {
    return observed('not-https', { facts: { loopback: false, finalUrl: url }, mention: ['https'] });
  }

  const data = {
    facts: { loopback: false, finalUrl: url, finding: findingFacts(cli, 'content:mixed-content') },
    mention: ['content:mixed-content'],
  };

  return flaggedIds(cli, /^content:mixed-content$/).length > 0
    ? observed('mixed-content', data)
    : notObserved('secure', data);
}

function iframeHeaderRule({ cli, page }) {
  // No security finding means the header check did not run, so the row stays with the worker.
  if (!(cli.findings ?? []).some((finding) => finding.id.startsWith('security:'))) return null;

  const loopback = isLoopbackUrl(page.url ?? cli.url ?? '');
  const headers = SECURITY_HEADERS.filter(
    (id) => !(loopback && id === 'strict-transport-security'),
  );
  const scored = new Set(headers.map((id) => `security:${id}`));
  const securityIds = flaggedIds(cli, /^security:/);
  const flagged = headers.filter((id) => securityIds.includes(`security:${id}`));
  const advisory = securityIds.filter((id) => !scored.has(id));
  const data = {
    facts: { loopback, headers, flagged, advisory },
    mention: [...flagged, ...advisory].slice(0, MAX_MENTION),
  };

  return flagged.length > 0 ? observed('missing-or-weak', data) : notObserved('present', data);
}

function crawlerStatus(discovery, bot) {
  return crawlerStatuses(discovery).find((crawler) => crawler.bot === bot)?.status ?? null;
}

function hasEntityType(page) {
  return (page.structuredData?.types ?? []).some((type) => ENTITY_TYPES.includes(type));
}

function platformAioRule({ page, discovery }) {
  const questions = page.contentSignals?.question_heading_count;
  const summary = page.contentSignals?.hasTopSummary;
  const faq = discovery.platform_signals?.faq_pattern;

  if (typeof questions !== 'number' || typeof summary !== 'boolean' || typeof faq !== 'boolean') {
    return null;
  }

  const facts = { questionHeadingCount: questions, hasTopSummary: summary, faqPattern: faq };

  if (questions === 0 && !summary && !faq) return observed('no-answer-format', { facts });

  // The note names the formats the page has, so it cannot read as a question heading that is absent.
  return notObserved('answer-format', {
    facts,
    mention: [
      questions > 0 ? questions : null,
      summary ? 'hasTopSummary' : null,
      faq ? 'faq_pattern' : null,
    ],
  });
}

function platformChatgptRule({ page, discovery }) {
  const bots = ['OAI-SearchBot', 'ChatGPT-User'].map((bot) => ({
    bot,
    status: crawlerStatus(discovery, bot),
  }));

  if (bots.some(({ status }) => status == null)) return null;

  const closed = bots.filter(({ status }) => status !== 'allowed');
  const facts = {
    bots,
    entityType: hasEntityType(page),
    aboutPage: page.trustPages?.about != null,
  };

  if (closed.length > 0) {
    return observed('bot-not-allowed', { facts, mention: closed.map(({ bot }) => bot) });
  }
  if (!facts.entityType && !facts.aboutPage) {
    return observed('no-entity', { facts, mention: ENTITY_TYPES });
  }

  return notObserved('ready', { facts });
}

function platformCopilotRule({ page, discovery }) {
  const bingbot = crawlerStatus(discovery, 'Bingbot');

  if (bingbot == null) return null;
  if (bingbot !== 'allowed') {
    return observed('bingbot-not-allowed', { facts: { bingbot }, mention: ['Bingbot', bingbot] });
  }
  if (!hasEntityType(page)) {
    return notObserved('no-entity', {
      facts: { bingbot, entityType: false },
      mention: ['Bingbot'],
    });
  }

  const linked = (page.structuredData?.blocks ?? [])
    .filter((block) => ENTITY_TYPES.includes(block.type))
    .flatMap((block) => block.sameAs ?? [])
    .some((url) => /linkedin\.com|github\.com/i.test(url));
  const data = {
    facts: { bingbot, entityType: true, linkedinOrGithubSameAs: linked },
    mention: ['sameAs'],
  };

  return linked ? notObserved('profile-linked', data) : observed('no-profile', data);
}

function sameAsRule({ cli, page }) {
  const flagged = flaggedIds(cli, /^schema:\d+:sameas_\d+$/);

  if (flagged.length > 0) {
    return observed('cli-warn', { facts: { flagged }, mention: flagged.slice(0, MAX_MENTION) });
  }

  const values = (page.structuredData?.blocks ?? []).flatMap((block) => block.sameAs ?? []);
  const facts = { flagged, sameAsCount: values.length };

  if (values.length === 0) return notObserved('none', { facts, mention: ['sameAs'] });

  return notObserved('unflagged', { facts, mention: ['sameAs', values.length] }, PROXY);
}

function cannibalizationRule({ cli, page, gsc }) {
  const rows = gsc.performance?.queryPages?.rows;

  if (!Array.isArray(rows)) {
    return undecided('no-gsc', { facts: { gscUsed: gsc.performance != null, queryPages: null } });
  }

  // query -> Map(pageKey -> first URL seen), so URL variants of one page count once.
  const pagesByQuery = new Map();

  for (const row of rows) {
    const [query, url] = row.keys ?? [];

    if (query == null || url == null || !(row.impressions > 0)) continue;

    const pages = pagesByQuery.get(query) ?? new Map();
    const key = pageKey(url);

    if (!pages.has(key)) pages.set(key, url);

    pagesByQuery.set(query, pages);
  }

  const audited = new Set([cli.url, page.finalUrl].filter(Boolean).map(pageKey));
  const collisions = [...pagesByQuery].filter(([, pages]) => pages.size > 1);
  const ownCollisions = collisions.filter(([, pages]) =>
    [...pages.keys()].some((key) => audited.has(key)),
  );

  // Queries come from Search Console, so they stay in `facts` and never in `mention`.
  if (ownCollisions.length > 0) {
    return observed('audited-url', {
      facts: {
        pairs: rows.length,
        collisions: ownCollisions.map(([query, pages]) => ({
          query,
          otherPages: [...pages].filter(([key]) => !audited.has(key)).map(([, url]) => url),
        })),
      },
    });
  }
  if (collisions.length > 0) {
    return notObserved('site-only', {
      facts: {
        pairs: rows.length,
        siteCollisions: collisions.length,
        queries: collisions.slice(0, SITE_NOTE_QUERIES).map(([query]) => query),
      },
    });
  }

  return notObserved('none', { facts: { pairs: rows.length } });
}

function urlInspectionRule({ gsc }) {
  // With an inspection file, the indexed version needs a reader, so the worker judges it.
  if (gsc.inspect != null) return null;

  return gsc.performance == null
    ? undecided('no-gsc', { facts: { gscUsed: false, inspectFile: false } })
    : undecided('no-inspect-file', { facts: { gscUsed: true, inspectFile: false } });
}

const backlinksRule = () => undecided('no-source');
const crawlLogsRule = () => undecided('no-logs');
const observedCitationsRule = () => undecided('no-platform-test');
const conversionsRule = () => undecided('no-analytics');

function gbpNapRule({ discovery }) {
  const siteType = discovery.siteType;

  // An unknown business type stays with the worker. Only a known non-local type is not applicable.
  if (siteType == null || siteType === 'Undefined' || siteType === 'local-business') return null;

  return notApplicable('not-local', { facts: { siteType }, mention: [siteType] });
}

// The opening answer_block score decides the row in its band. A score from 50 to 69 gets no row: the
// worker judges the opening sentence and quotes it in the note.
function answerBlockRule({ cli, discovery, page }) {
  const kind = page.pageKind ?? discovery.pageKind ?? 'Undefined';
  const opening = openingAnswerBlock(cli);
  const band = opening == null ? null : answerBlockBand(opening.score);

  if (!OPENING_ANSWER_KINDS.has(kind) || band == null) return null;

  const high = band === NOT_OBSERVED;
  const data = {
    facts: { answerBlock: opening.score, threshold: high ? 70 : 50, pageKind: kind },
    mention: [opening.score],
  };

  return { ...(high ? notObserved('high', data) : observed('low', data)), basis: 'band' };
}

// Search Console rows for the audited URL decide nothing alone, but their absence makes the row
// insufficient (workstreams.md measurement). Rows, an error, or an unread URL go to the worker.
// The writer also reads this row for the Evidence Limits multimodal line: no rows returned.
function measurementRule({ cli, gsc }) {
  if (gsc.performance == null) return undecided('no-gsc', { facts: { gscUsed: false } });

  const audited = pageKey(cli.url);
  const entry = (gsc.performance.pageQueries?.pages ?? []).find(
    (page) => pageKey(page?.url) === audited,
  );
  const sampled = (gsc.performance.sampledPages?.rows ?? []).some(
    (row) => pageKey(row?.keys?.[0]) === audited,
  );

  if (entry == null || entry.error != null || (entry.rows ?? []).length > 0 || sampled) return null;

  return undecided('no-rows', {
    facts: { gscUsed: true, pageQueriesRows: 0, sampledPagesRow: false },
    mention: ['pageQueries', 'sampledPages'],
  });
}

const DEPRECATED_SCHEMA_TYPES = new Set([
  'Course',
  'ClaimReview',
  'EstimatedSalary',
  'LearningVideo',
  'SpecialAnnouncement',
  'VehicleListing',
  'PracticeProblem',
  'HowTo',
]);
const NON_LOCAL_SITE_TYPES = new Set(['saas', 'ecommerce', 'publisher']);

function httpStatusRobotsRule({ cli, page }) {
  const status = page.statusCode ?? 0;

  if (status < 200 || status >= 300 || (page.wordCount ?? 0) < 300) return null;

  const directives =
    `${page.effectiveRobotsDirective ?? ''} ${page.robotsDirective ?? ''}`.toLowerCase();
  const botNoindex = Object.values(page.metaRobotsByBot ?? {}).some((v) =>
    String(v).toLowerCase().includes('noindex'),
  );
  const snips = page.snippetDirectives ?? {};
  const hasSnipLimit = Boolean(
    snips.nosnippet ||
    snips.maxSnippet != null ||
    snips.noarchive ||
    snips.unavailableAfter ||
    snips.dataNosnippet,
  );
  const flagged = flaggedIds(
    cli,
    /^(discovery:search-crawlers|discovery:robots|meta:robots_meta|meta:snippet-limits|content:soft-404)$/,
  );

  if (directives.includes('noindex') || botNoindex || hasSnipLimit || flagged.length > 0)
    return null;

  return notObserved('clean', {
    facts: { statusCode: status, wordCount: page.wordCount },
    mention: [status],
  });
}

function canonicalPartialRule({ cli, page, contexts }) {
  const canonical = page.canonicalUrl ?? page.headerCanonical;

  if (!canonical) return null;

  const primaryKey = pageKey(cli.url);

  if (pageKey(canonical) !== primaryKey) return null;

  const ogUrl = page.social?.openGraph?.url;

  if (ogUrl && pageKey(ogUrl) !== primaryKey) return null;

  const flagged = flaggedIds(cli, /^meta:(canonical|header-canonical|og_url)$/);

  if (flagged.length > 0) return null;

  const ctxNoindex = (contexts ?? []).some((ctx) =>
    String(ctx?.effectiveRobotsDirective ?? ctx?.robotsDirective ?? '')
      .toLowerCase()
      .includes('noindex'),
  );

  if (ctxNoindex) return null;

  return notObserved('self-canonical', { facts: { canonicalUrl: canonical } });
}

function jsRenderingPartialRule({ cli, page }) {
  if (page.jsRenderingRisk?.isLikelyCsr || (page.wordCount ?? 0) < 120) return null;

  const hasBlocker = (cli.blockers ?? []).some((b) => b.id === 'csr_only_rendering');
  const flagged = flaggedIds(cli, /^(discovery:render|robots:blocked-resources)$/);

  if (hasBlocker || flagged.length > 0) return null;

  return notObserved('static-ok', { facts: { wordCount: page.wordCount } });
}

function htmlLangPartialRule({ page, labels }) {
  const lang = typeof page.lang === 'string' ? page.lang.trim() : '';

  if (lang === '') return observed('missing', { facts: { lang: null } });
  if (!labels?.lang) return null;

  const pagePrimary = lang.split('-')[0].toLowerCase();
  const reportPrimary = String(labels.lang).split('-')[0].toLowerCase();

  if (pagePrimary !== reportPrimary) return null;

  return notObserved('matches', { facts: { lang }, mention: [lang] });
}

function schemaDeprecatedPartialRule({ cli, page }) {
  const types = page.structuredData?.types ?? [];
  const hasDeprecated = types.some((t) => DEPRECATED_SCHEMA_TYPES.has(t));
  const flagged = flaggedIds(cli, /^schema:.*deprecated/);

  if (hasDeprecated || flagged.length > 0) return null;

  return notObserved('none', { facts: { types } });
}

function ecommerceProductPartialRule({ discovery, page }) {
  const kind = page.pageKind ?? discovery.pageKind ?? 'Undefined';
  const types = page.structuredData?.types ?? [];

  if (kind === 'product' || types.includes('Product')) return null;

  return notObserved('not-product-page', { facts: { pageKind: kind } });
}

function localReadinessPartialRule({ discovery, page }) {
  const siteType = page.siteType ?? discovery.siteType ?? 'Undefined';
  const types = page.structuredData?.types ?? [];

  if (!NON_LOCAL_SITE_TYPES.has(siteType) || types.includes('LocalBusiness')) return null;

  return notObserved('not-local-business', { facts: { siteType } });
}

// Rules for slugs that the run files decide only in some cases. No row means the worker judges.
const PARTIAL_RULES = new Map([
  ['citability-answer-block', answerBlockRule],
  ['measurement', measurementRule],
  ['http-status-robots', httpStatusRobotsRule],
  ['canonical', canonicalPartialRule],
  ['js-rendering', jsRenderingPartialRule],
  ['html-lang', htmlLangPartialRule],
  ['schema-deprecated', schemaDeprecatedPartialRule],
  ['ecommerce-product', ecommerceProductPartialRule],
  ['local-readiness', localReadinessPartialRule],
]);

// A Checks row of the prefill, with its reason code and facts hash.
function prefillRow(slug, { result, evidence, code, facts, mention, basis = 'rule' }) {
  const reasonCode = `${slug}.${code}`;

  return {
    slug,
    result,
    evidence,
    basis,
    reasonCode,
    facts,
    mention,
    factsHash: factsHash({ slug, result, evidence, reasonCode, facts }),
  };
}

function previousResult(value) {
  return typeof value === 'string' && RESULT_TOKENS.has(value) ? value : null;
}

// With the same page text as the previous run, a judgment slug starts from its previous result.
// The previous note stays apart in `previous`, so a row never repeats it as its own text.
function previousRows({ cli, previous, previousChecks, labels }, decided) {
  const rows = previousChecksRows(previousChecks);

  if (rows == null || !textHashMatches(previous, cli)) return [];

  const lang = typeof previousChecks?.lang === 'string' ? previousChecks.lang : null;
  const before = new Map(rows.map((row) => [row?.slug, row]));
  const prevPage = previous?.discovery?.auditedPage ?? {};
  const currPage = cli.discovery?.auditedPage ?? {};
  const facts =
    prevPage.mainTextSha256 != null && currPage.mainTextSha256 != null
      ? { mainTextSha256: currPage.mainTextSha256 }
      : { visibleTextSha256: currPage.visibleTextSha256 };
  const reasonCode = 'previous.same-text';

  return judgmentSlugs().flatMap((slug) => {
    const row = before.get(slug);
    const result = decided.has(slug) ? null : previousResult(row?.result);

    if (result == null) return [];

    const evidence = row.evidence ?? INSUFFICIENT;

    return [
      {
        slug,
        result,
        evidence,
        basis: 'previous',
        reasonCode,
        facts,
        mention: [],
        factsHash: factsHash({ slug, result, evidence, reasonCode, facts }),
        previous: {
          note: typeof row.note === 'string' ? row.note : null,
          factsHash: typeof row.factsHash === 'string' ? row.factsHash : null,
          lang: typeof row.lang === 'string' ? row.lang : lang,
        },
      },
    ];
  });
}

const RULES = new Map([
  ['viewport', viewportRule],
  ['redirects', redirectsRule],
  ['sitemap-url', sitemapUrlRule],
  ['html-bytes', htmlBytesRule],
  ['speakable', speakableRule],
  ['crux', cruxRule],
  ['lighthouse-lab', lighthouseLabRule],
  ['mobile-parity', mobileParityRule],
  ['pagination', paginationRule],
  ['hreflang', hreflangRule],
  ['h1-text', h1TextRule],
  ['heading-hierarchy', headingHierarchyRule],
  ['question-headings', questionHeadingsRule],
  ['schema-inventory', schemaInventoryRule],
  ['social-tags', socialTagsRule],
  ['llms-txt', llmsTxtRule],
  ['url-structure', urlStructureRule],
  ['backlinks', backlinksRule],
  ['crawl-logs', crawlLogsRule],
  ['observed-citations', observedCitationsRule],
  ['gbp-nap', gbpNapRule],
  ['conversions', conversionsRule],
  ['crawler-access', crawlerAccessRule],
  ['https', httpsRule],
  ['iframe-header', iframeHeaderRule],
  ['title-length-uniqueness', titleLengthRule],
  ['meta-length-uniqueness', metaLengthRule],
  ['prompt-injection', promptInjectionRule],
  ['platform-aio', platformAioRule],
  ['platform-chatgpt', platformChatgptRule],
  ['platform-copilot', platformCopilotRule],
  ['same-as', sameAsRule],
  ['cannibalization', cannibalizationRule],
  ['url-inspection', urlInspectionRule],
]);

// `contexts` are the audited pages of the cli-seo-<n>.json files. `gsc` holds the parsed
// gsc-performance.json and gsc-inspect.json, or null for a file the run did not write.
// `previous` and `previousChecks` are the previous run's payload and previous-checks.json value, or
// null. `labels` is the run label map, or null: it maps a legacy previous result label to its token.
export function prefillChecks(
  cli,
  { contexts = [], gsc = {}, previous = null, previousChecks = null, labels = null } = {},
) {
  const discovery = cli.discovery ?? {};
  const context = {
    cli,
    discovery,
    page: discovery.auditedPage ?? {},
    contexts,
    gsc,
    previous,
    previousChecks,
    labels,
  };
  const rows = [];

  for (const slug of MECHANICAL_SLUGS) {
    const rule = RULES.get(slug);

    if (rule == null) throw new Error(`no prefill rule for mechanical slug ${slug}`);

    const decided = rule(context);

    if (decided != null) rows.push(prefillRow(slug, decided));
  }
  for (const [slug, rule] of PARTIAL_RULES) {
    const decided = rule(context);

    if (decided != null) rows.push(prefillRow(slug, decided));
  }

  return [...rows, ...previousRows(context, new Set(rows.map((row) => row.slug)))];
}

const present = (value) => (value != null && value !== '' ? value : null);

const H1_SUBTITLE_RE = /\s*(?::|\s[—–|]\s)\s*/;

// Shortens a headline into a concise assumed query (drops subtitle clauses, strips quotes, max 8 words / 70 chars).
export function assumedQueryFromH1(h1List) {
  const raw = (Array.isArray(h1List) ? h1List : []).join(' ').replace(/\s+/g, ' ').trim();

  if (!raw) return '';

  let head = raw;
  const split = raw.match(H1_SUBTITLE_RE);

  if (split && split.index != null) {
    const before = raw.slice(0, split.index).trim();

    if (before.split(/\s+/).filter(Boolean).length >= 4) {
      head = before;
    }
  }

  const cleaned = head
    .replace(/["'“”‘’«»]/g, '')
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = [];
  let length = 0;

  for (const word of cleaned.split(' ').filter(Boolean)) {
    const nextLength = length === 0 ? word.length : length + 1 + word.length;

    if (words.length >= 8 || (words.length > 0 && nextLength > 70)) {
      break;
    }

    words.push(word);
    length = nextLength;
  }

  return (words.length > 0 ? words.join(' ') : cleaned.slice(0, 70)).toLowerCase();
}

const FOLD = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();

function hostLabel(cli) {
  try {
    return FOLD(new URL(cli.url).hostname.replace(/^www\./, '').split('.')[0] ?? '');
  } catch {
    return '';
  }
}

// The site name: the host label, and the title suffix after `|` or ` - `.
function brandNames(cli, page) {
  const names = new Set();
  const host = hostLabel(cli);

  if (host) names.add(host);

  const parts = String(page.title ?? '').split(/\s+[|–—]\s+|\s+-\s+/);
  const suffix = parts.length > 1 ? FOLD(parts.at(-1)).replace(/[^\p{L}\p{N}]+/gu, '') : '';

  if (suffix) names.add(suffix);

  return names;
}

function isPureBrandQuery(query, names) {
  const folded = FOLD(query).replace(/[^\p{L}\p{N}]+/gu, '');

  return folded !== '' && names.has(folded);
}

// On a publisher article, a pure brand query (the site name) is not the editorial query.
function editorialQuery(cli, page, ranked) {
  const top = ranked[0]?.keys?.[0];

  if (top == null) return null;
  if (page.pageKind !== 'article' || (page.siteType ?? cli.discovery?.siteType) !== 'publisher') {
    return top;
  }

  const names = brandNames(cli, page);

  if (!isPureBrandQuery(top, names)) return top;

  return ranked.find((row) => !isPureBrandQuery(row.keys[0], names))?.keys?.[0] ?? top;
}

// The facts of the brief `Query:` and `Indexation:` lines (SKILL.md step 4); the writer writes the
// lines. The query is the user's (`query`), else the top-clicks `pageQueries` query of the audited
// URL (on a publisher article, the top query that is not only the site name), else shortened from
// the H1, assumed. Indexation reads the gsc inspect row of the audited URL (with no error), else
// the HTTP status, robots directive, and canonical of the primary audit.
export function contextFacts(cli, { gsc = {}, query = null } = {}) {
  const page = cli.discovery?.auditedPage ?? {};
  const audited = pageKey(cli.url);
  const rows =
    (gsc.performance?.pageQueries?.pages ?? []).find((entry) => pageKey(entry?.url) === audited)
      ?.rows ?? [];
  const ranked = [...rows]
    .filter((row) => typeof row?.keys?.[0] === 'string')
    .sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0));
  const chosen = editorialQuery(cli, page, ranked);
  const queryFacts =
    typeof query === 'string' && query.trim() !== ''
      ? { value: query.trim(), source: 'user', assumed: false }
      : chosen != null
        ? { value: chosen, source: 'gsc', assumed: false }
        : { value: assumedQueryFromH1(page.headings?.h1), source: 'h1', assumed: true };
  const inspection =
    (gsc.inspect?.inspections ?? []).find(
      (row) => typeof row?.url === 'string' && pageKey(row.url) === audited,
    ) ?? null;

  if (inspection == null || inspection.error != null) {
    return {
      query: queryFacts,
      indexation: {
        source: 'payload',
        statusCode: page.statusCode ?? null,
        robots: page.effectiveRobotsDirective || page.robotsDirective || null,
        canonical: page.canonicalUrl ?? null,
      },
    };
  }

  const googleCanonical = present(inspection.googleCanonical);
  const userCanonical = present(inspection.userCanonical);

  return {
    query: queryFacts,
    indexation: {
      source: 'gsc-inspect',
      verdict: present(inspection.verdict),
      coverageState: present(inspection.coverageState),
      indexingState: present(inspection.indexingState),
      crawledAs: present(inspection.crawledAs),
      lastCrawlTime: present(inspection.lastCrawlTime),
      googleCanonical,
      userCanonical,
      canonicalMatch:
        googleCanonical != null && userCanonical != null ? googleCanonical === userCanonical : null,
      richResultsVerdict: present(inspection.richResultsVerdict),
    },
  };
}

function readJsonIfPresent(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

// The context payloads, the Search Console files, the run label map, and the previous run files
// next to cli-audit.json.
function runFiles(dir) {
  const contexts = readdirSync(dir)
    .filter((name) => /^cli-seo-\d+\.json$/.test(name))
    .map((name) => readJsonIfPresent(join(dir, name))?.discovery?.auditedPage)
    .filter((page) => page != null);

  return {
    contexts,
    gsc: {
      performance: readJsonIfPresent(join(dir, 'gsc-performance.json')),
      inspect: readJsonIfPresent(join(dir, 'gsc-inspect.json')),
    },
    labels: readJsonIfPresent(join(dir, 'labels.json')),
    previous: readJsonIfPresent(argValue('--previous') ?? join(dir, 'previous-cli-audit.json')),
    previousChecks: readJsonIfPresent(
      argValue('--previous-checks') ?? join(dir, 'previous-checks.json'),
    ),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cliPath = argValue('--cli');

  if (cliPath == null) {
    process.stderr.write(
      'Usage: prefill-checks.mjs --cli <cli-audit.json> [--out <checks-prefill.json>] [--query <text>] [--previous <previous-cli-audit.json>] [--previous-checks <previous-checks.json>]\n',
    );
    process.exitCode = 1;
  } else {
    const outPath = argValue('--out') ?? join(dirname(cliPath), 'checks-prefill.json');

    try {
      const cli = JSON.parse(readFileSync(cliPath, 'utf8'));
      const files = runFiles(dirname(cliPath));
      const rows = prefillChecks(cli, files);
      const facts = contextFacts(cli, { gsc: files.gsc, query: argValue('--query') });

      writeFileSync(outPath, `${JSON.stringify(rows, null, 2)}\n`);
      writeFileSync(
        join(dirname(outPath), 'context-facts.json'),
        `${JSON.stringify(facts, null, 2)}\n`,
      );
      process.stdout.write(`${JSON.stringify({ rows: rows.length, ...facts })}\n`);
    } catch (error) {
      process.stderr.write(`cannot prefill checks: ${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
