import { robotsRequestPath } from '../lib/url.ts';
import { analyzeSchema } from '../tools/schema/analyzeSchema.ts';
import { analyzeMeta } from '../tools/meta/analyzeMeta.ts';
import {
  analyzeAbsentRobots,
  analyzeRobots,
  analyzeRobotsFetchError,
} from '../tools/robots/analyzeRobots.ts';
import {
  analyzeAbsentLlmsTxt,
  analyzeLlmsTxtFetchError,
  analyzeLlmsTxtPair,
} from '../tools/llmstxt/analyzeLlmsTxt.ts';
import { parseLlmsTxt } from '../tools/llmstxt/parseLlmsTxt.ts';
import { analyzeSecurityHeaders } from '../tools/security/analyzeSecurityHeaders.ts';
import { buildAnalyzeContext } from '../tools/security/buildAnalyzeContext.ts';
import { parseSecurityHeaders } from '../tools/security/parseSecurityHeaders.ts';
import { AI_CRAWLERS } from '../tools/robots/aiCrawlers.ts';
import type { DiscoveryBundle } from './discovery.ts';
import { CITABILITY_IDEAL_MAX_WORDS, CITABILITY_IDEAL_MIN_WORDS } from './citabilityBlocks.ts';
import { coreWebVitalsEvidence, LIVE_RETRIEVAL_BOTS, type CriticalBlocker } from './scoring.ts';
import { isLocalTarget } from './localTarget.ts';
import { promptInjectionFinding } from './promptInjection.ts';
import { renderFinding } from './renderFindings.ts';
import type { ExternalResources } from './parsers/externalResources.ts';
import type { CruxUrlResult, Finding, FindingData, FindingSeverity, ReportKind } from './types.ts';
import type { CheckData } from '../tools/types.ts';
import {
  blockedResourcesFinding,
  makeFinding,
  mobileParityFinding,
  pageContentFindings,
  pageLinkFindings,
  pageTechnicalFindings,
  pageMetaFindings,
  searchCrawlerFinding,
} from './pageFindings.ts';

const BLOCKER_TITLE: Record<CriticalBlocker['id'], string> = {
  noindex_or_error: 'Page is not indexable (noindex, error status, or robots.txt blocks Googlebot)',

  no_https: 'Page is not served over HTTPS',

  poor_core_web_vitals: 'Core Web Vitals are poor',

  csr_only_rendering: 'Page looks client-side rendered only',

  oversized_html: "HTML exceeds Googlebot's 2 MiB indexing limit",

  thin_content: 'Thin content (low word count)',

  no_structured_data: 'No JSON-LD structured data',

  live_retrieval_blocked: 'Live-retrieval crawlers are blocked',
};

/** Code family of each analyzer source; a check without its own code is `<family>.<id>`. */
function checkCodeFamily(source: string): string {
  return source.replace(/:.*$/, '').replaceAll('-', '_');
}

function fromCheck(
  source: string,
  check: {
    id: string;
    label: string;
    status: FindingSeverity;
    detail: string;
    code?: string;
    data?: CheckData;
  },
): Finding {
  const code = check.code ?? `${checkCodeFamily(source)}.${check.id}`;

  return makeFinding(source, check.id, check.status, check.label, check.detail, code, check.data);
}

/** Status plus the error code of a failed fetch, when there is one. */
function withFetchError(status: string, error: string | null): string {
  return error ? `${status} (${error} after retries)` : status;
}

function discoveryFinding(
  id: string,
  severity: FindingSeverity,
  title: string,
  detail: string,
  code: string,
  data?: FindingData,
): Finding {
  return makeFinding('discovery', id, severity, title, detail, code, data);
}

/**
 * Loopback targets get the readiness check for the HTTPS production URL. Other
 * URLs keep the plain note: their HTTPS state is already in the blockers.
 */
function httpsFinding(bundle: DiscoveryBundle): Finding {
  const readiness = bundle.httpsReadiness;

  if (readiness === null) {
    return discoveryFinding(
      'https',
      'info',
      'HTTPS',
      'checked on the audited URL',
      'https.audited_url',
      { https: bundle.auditedUrl.startsWith('https://') },
    );
  }

  const { activeCount, passiveCount } = bundle.auditedPage.mixedContent;
  const data = {
    activeCount,
    passiveCount,
    insecureSubresources: readiness.insecureSubresources,
    insecureUrls: readiness.insecureUrls.map((item) => ({ ...item })),
    devHostUrls: readiness.devHostUrls.map((item) => ({ ...item })),
  };
  const parts = [
    readiness.insecureSubresources.length > 0
      ? `http subresources (${activeCount} active, ${passiveCount} passive): ${readiness.insecureSubresources.join(', ')}`
      : null,
    readiness.insecureUrls.length > 0
      ? `http URLs on other hosts: ${fieldUrls(readiness.insecureUrls)}`
      : null,
    readiness.devHostUrls.length > 0
      ? `dev-host URLs (check the SITE_URL build config): ${fieldUrls(readiness.devHostUrls)}`
      : null,
  ].filter((part): part is string => part !== null);

  if (parts.length === 0) {
    return discoveryFinding(
      'https',
      'pass',
      'HTTPS',
      'loopback URL: no HTTPS readiness issue',
      'https.loopback_readiness',
      data,
    );
  }

  return discoveryFinding(
    'https',
    httpsReadinessSeverity(bundle, readiness),
    'HTTPS',
    `loopback URL: ${parts.join('; ')}`,
    'https.loopback_readiness',
    data,
  );
}

function fieldUrls(items: readonly { field: string; url: string }[]): string {
  return items.map((item) => `${item.field} ${item.url}`).join(', ');
}

/** `warn` for an active subresource or an http URL on another host; `info` for the rest. */
function httpsReadinessSeverity(
  bundle: DiscoveryBundle,
  readiness: NonNullable<DiscoveryBundle['httpsReadiness']>,
): FindingSeverity {
  const { activeCount } = bundle.auditedPage.mixedContent;

  if (activeCount > 0 || readiness.insecureUrls.length > 0) {
    return 'warn';
  }

  return 'info';
}

const CRUX_METRICS = [
  'largest_contentful_paint',
  'interaction_to_next_paint',
  'cumulative_layout_shift',
  'first_contentful_paint',
  'experimental_time_to_first_byte',
] as const;

/** p75 and rating of each field metric, for the URL record and the origin record. */
function cruxMetrics(match: CruxUrlResult | undefined): Record<string, unknown>[] {
  if (!match) {
    return [];
  }

  const scopes = [
    ['url', match.url_data],
    ['origin', match.origin_data],
  ] as const;

  return scopes.flatMap(([scope, record]) =>
    CRUX_METRICS.filter((metric) => record?.metrics[metric]).map((metric) => ({
      scope,
      metric,
      p75: record!.metrics[metric]!.p75 ?? null,
      rating: record!.metrics[metric]!.rating ?? null,
    })),
  );
}

function cruxData(bundle: DiscoveryBundle): FindingData {
  const { crux } = bundle;
  const match = crux.results.find((r) => r.url === bundle.auditedPage.url);

  return {
    status: crux.status,
    resultCount: crux.results.length,
    errors: crux.errors,
    errorCodes: crux.errorCodes,
    evidence: coreWebVitalsEvidence(bundle),
    recordStatus: match?.status ?? null,
    urlCwvPass: match?.url_data?.cwv_pass ?? null,
    originCwvPass: match?.origin_data?.cwv_pass ?? null,
    metrics: cruxMetrics(match),
  };
}

/** Without URL-level field data, Core Web Vitals is a risk estimate, not a measurement. */
function cruxDetail(bundle: DiscoveryBundle): string {
  const status =
    bundle.crux.status === 'skipped'
      ? bundle.crux.errors.join('; ') || 'skipped'
      : `${bundle.crux.status} (${bundle.crux.results.length} result(s))`;

  return coreWebVitalsEvidence(bundle) === 'direct'
    ? status
    : `${status}; Core Web Vitals is a risk estimate, not a measurement`;
}

function robotsAnalysisForBundle(bundle: DiscoveryBundle) {
  if (bundle.parsedRobots !== null) {
    return analyzeRobots(bundle.parsedRobots, robotsRequestPath(bundle.auditedUrl));
  }

  if (bundle.auditedPage.robotsStatus === 'error') {
    return analyzeRobotsFetchError();
  }

  return analyzeAbsentRobots();
}

const EMPTY_LLMS = {
  h1: null,
  summary: null,
  details: [],
  sections: [],
  links: [],
  syntaxErrors: [],
  hasBom: false,
};

function llmsAnalysisForBundle(bundle: DiscoveryBundle) {
  const full = bundle.llmsTxt.full_version;

  if (bundle.llmsTxt.exists) {
    return analyzeLlmsTxtPair(
      bundle.parsedLlms ?? parseLlmsTxt(bundle.llmsTxt.content ?? ''),
      {
        present: true,
        contentType: bundle.llmsTxt.contentType,
        rawContent: bundle.llmsTxt.content ?? '',
        hasLlmsFull: full.exists,
      },
      bundle.parsedLlmsFull,
      full.exists,
      full.exists
        ? {
            contentType: full.contentType,
            rawContent: bundle.llmsTxt.full_content ?? '',
          }
        : undefined,
    );
  }

  if (bundle.llmsTxt.fetchStatus === 'error') {
    return analyzeLlmsTxtFetchError();
  }

  if (full.exists && bundle.parsedLlmsFull) {
    return analyzeLlmsTxtPair(
      EMPTY_LLMS,
      { present: false, rawContent: '', hasLlmsFull: true },
      bundle.parsedLlmsFull,
      true,
      {
        contentType: full.contentType,
        rawContent: bundle.llmsTxt.full_content ?? '',
      },
    );
  }

  return analyzeAbsentLlmsTxt();
}

/** Third-party origins and inline block counts. Feeds the CSP writing task. */
function externalOriginSummary(resources: ExternalResources): string {
  const kinds: [string, string[]][] = [
    ['scripts', resources.scripts],
    ['stylesheets', resources.stylesheets],
    ['frames', resources.frames],
    ['images', resources.images],
    ['fonts', resources.fonts],
    ['media', resources.media],
    ['forms', resources.forms],
  ];
  const external = kinds
    .filter(([, origins]) => origins.length > 0)
    .map(([label, origins]) => `${label} ${origins.join(' ')}`);
  const origins = external.length > 0 ? external.join('; ') : 'none';

  return `external origins: ${origins}; inline scripts ${resources.inlineScripts}; inline styles ${resources.inlineStyles}`;
}

/** The CSP writing inputs as data: origins per kind and inline block counts. */
function externalOriginData(resources: ExternalResources): FindingData {
  return {
    origins: {
      scripts: resources.scripts,
      stylesheets: resources.stylesheets,
      frames: resources.frames,
      images: resources.images,
      fonts: resources.fonts,
      media: resources.media,
      forms: resources.forms,
    },
    inlineScripts: resources.inlineScripts,
    inlineStyles: resources.inlineStyles,
  };
}

/** Browsers ignore HSTS received over http:, so a loopback URL cannot be judged on it. */
const HSTS_CHECK_ID = 'strict-transport-security';

function securityFindings(bundle: DiscoveryBundle): Finding[] {
  const headers = parseSecurityHeaders(bundle.pageHeaders);
  const ctx = buildAnalyzeContext({
    finalUrl: bundle.auditedUrl,
    status: bundle.auditedPage.statusCode,
  });
  const resources = bundle.auditedPage.externalResources;
  const originSummary = externalOriginSummary(resources);
  const loopback = isLocalTarget(bundle.auditedUrl);

  return analyzeSecurityHeaders(headers, ctx).checks.map((check) => {
    if (loopback && check.id === HSTS_CHECK_ID) {
      return {
        id: `security:${check.id}`,
        code: 'security.hsts.not_judged',
        source: 'security-headers',
        severity: 'info',
        title: check.label,
        detail: 'not judged on a loopback URL',
        data: { header: check.id, value: check.value, loopback: true },
      };
    }

    const detail = check.detail?.trim() || check.value?.trim() || 'missing';
    const cspGap = check.id === 'content-security-policy' && !headers.csp;

    return {
      id: `security:${check.id}`,
      code: check.code ?? `security.${check.id.replaceAll('-', '_')}`,
      source: 'security-headers',
      severity: check.status,
      title: check.label,
      detail: cspGap ? `${detail}; ${originSummary}` : detail,
      data: cspGap ? { ...check.data, ...externalOriginData(resources) } : check.data,
    };
  });
}

/**
 * Sitemap presence and whether the audited page is listed. A partial walk
 * cannot prove the page is unlisted, so that case is `info`, not `warn`.
 */
function sitemapFinding(sitemap: DiscoveryBundle['sitemap']): Finding {
  const data = {
    present: sitemap.present,
    fetchStatus: sitemap.fetchStatus,
    urlCount: sitemap.url_count,
    filesRead: sitemap.filesRead,
    coverage: sitemap.coverage,
    auditedUrlListed: sitemap.audited_url_listed,
    auditedUrlLastmod: sitemap.audited_url_lastmod,
  };

  if (!sitemap.present) {
    return discoveryFinding(
      'sitemap',
      'warn',
      'Sitemap',
      sitemap.fetchStatus,
      'sitemap.absent',
      data,
    );
  }

  const detail = `${sitemap.url_count} URLs in ${sitemap.filesRead} file(s), coverage=${sitemap.coverage}, audited listed=${sitemap.audited_url_listed}`;

  if (sitemap.audited_url_listed) {
    return discoveryFinding('sitemap', 'pass', 'Sitemap', detail, 'sitemap.listed', data);
  }

  return discoveryFinding(
    'sitemap',
    sitemap.coverage === 'complete' ? 'warn' : 'info',
    'Sitemap',
    detail,
    'sitemap.unlisted',
    data,
  );
}

function llmsSeverityOf(llmsTxt: DiscoveryBundle['llmsTxt']): FindingSeverity {
  if (llmsTxt.exists) {
    return 'pass';
  }

  return llmsTxt.fetchStatus === 'error' ? 'warn' : 'info';
}

function blockerFindings(blockers: readonly CriticalBlocker[]): Finding[] {
  return blockers.map((blocker): Finding => ({
    id: `blocker:${blocker.id}`,
    code: `blocker.${blocker.id}`,
    source: 'critical-blocker',
    severity: 'fail',
    title: BLOCKER_TITLE[blocker.id],
    detail: `Caps ${blocker.component} at ${blocker.cap}`,
    data: { blocker: blocker.id, component: blocker.component, cap: blocker.cap },
  }));
}

function discoveryFindings(bundle: DiscoveryBundle): Finding[] {
  const p = bundle.auditedPage;

  return [
    discoveryFinding(
      'page-class',
      'info',
      'Page classification',
      `siteType=${bundle.siteType} pageKind=${bundle.pageKind} words=${p.wordCount}`,
      'page.classification',
      { siteType: bundle.siteType, pageKind: bundle.pageKind, wordCount: p.wordCount },
    ),
    discoveryFinding(
      'robots',
      p.robotsStatus === 'present' ? 'pass' : 'warn',
      'robots.txt',
      withFetchError(p.robotsStatus, p.robotsFetchError),
      'robots.fetch',
      { status: p.robotsStatus, fetchError: p.robotsFetchError },
    ),
    sitemapFinding(bundle.sitemap),
    discoveryFinding(
      'llms',
      llmsSeverityOf(bundle.llmsTxt),
      'llms.txt status',
      withFetchError(bundle.llms_txt_status, bundle.llmsTxt.fetchError),
      'llms.status',
      {
        status: bundle.llms_txt_status,
        fetchStatus: bundle.llmsTxt.fetchStatus,
        fetchError: bundle.llmsTxt.fetchError,
        hasFull: bundle.llmsTxt.full_version.exists,
      },
    ),
    httpsFinding(bundle),
    discoveryFinding('crux', 'info', 'CrUX', cruxDetail(bundle), 'crux.cwv', cruxData(bundle)),
    discoveryFinding(
      'redirects',
      bundle.redirects.chain_length > 1 ? 'warn' : 'info',
      'Redirects',
      `chain=${bundle.redirects.chain_length} http→https=${bundle.redirects.http_to_https ? 'yes' : 'no'} www_normalized=${bundle.redirects.www_normalized}`,
      'redirects.chain',
      {
        chainLength: bundle.redirects.chain_length,
        httpToHttps: bundle.redirects.http_to_https,
        wwwNormalized: bundle.redirects.www_normalized,
      },
    ),
    searchCrawlerFinding(bundle),
    mobileParityFinding(bundle),
    renderFinding(bundle),
  ];
}

function schemaFindings(bundle: DiscoveryBundle): Finding[] {
  const { blocks } = analyzeSchema(bundle.schemaBlocks);

  if (blocks.length === 0) {
    return [
      makeFinding(
        'schema',
        'jsonld',
        'fail',
        'JSON-LD',
        'no application/ld+json blocks',
        'schema.jsonld.missing',
        { blockCount: 0 },
      ),
    ];
  }

  const blockFindings = blocks.flatMap((block) =>
    block.checks.map((check) =>
      fromCheck(`schema:${block.index}`, { ...check, data: { block: block.index, ...check.data } }),
    ),
  );
  const unresolved = unresolvedIdFinding(bundle);

  return unresolved === null ? blockFindings : [...blockFindings, unresolved];
}

/** A local `@id` that no node on this page defines. */
function unresolvedIdFinding(bundle: DiscoveryBundle): Finding | null {
  const refs = bundle.auditedPage.structuredData.idReferences;

  if (refs.total === 0) {
    return null;
  }

  const data = {
    total: refs.total,
    resolved: refs.resolved,
    unresolvedIds: [...refs.unresolvedIds],
  };

  const hasUnresolved = refs.unresolvedIds.length > 0;

  return makeFinding(
    'schema',
    'unresolved-id',
    hasUnresolved ? 'warn' : 'pass',
    'Unresolved @id',
    hasUnresolved ? refs.unresolvedIds.join(', ') : 'none',
    'schema.unresolved_id',
    data,
  );
}

const BRAND_SUFFIX = /^\s*[|–—·:-]\s+\S/u;

function normTitle(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** The title is the H1, or the H1 plus a brand suffix such as ` | Site`. */
function titleMatchesHeadline(title: string, headline: string): boolean {
  const pageTitle = normTitle(title);
  const h1 = normTitle(headline);

  if (h1 === '' || !pageTitle.startsWith(h1)) {
    return false;
  }

  const rest = pageTitle.slice(h1.length);

  return rest === '' || BRAND_SUFFIX.test(rest);
}

/**
 * An article title that is the published headline is a warn, not a fail.
 * Cutting it to 50–60 characters drops the news headline.
 */
function relaxArticleTitle(bundle: DiscoveryBundle, finding: Finding): Finding {
  if (finding.id !== 'meta:title' || (finding.severity !== 'fail' && finding.severity !== 'warn')) {
    return finding;
  }

  if (bundle.auditedPage.pageKind !== 'article') {
    return finding;
  }

  const title = bundle.auditedPage.title ?? bundle.metaTags.title ?? '';
  const headline = bundle.auditedPage.headings.h1[0] ?? '';

  if (!titleMatchesHeadline(title, headline)) {
    return finding;
  }

  return {
    ...finding,
    severity: 'warn',
    detail: `${finding.detail}; matches the H1`,
    data: { ...finding.data, matchesHeadline: true },
  };
}

function metaFindings(bundle: DiscoveryBundle): Finding[] {
  return analyzeMeta(bundle.metaTags, bundle.auditedUrl)
    .checks.map((check) => fromCheck('meta', check))
    .map((finding) => relaxArticleTitle(bundle, finding));
}

function robotsFindings(bundle: DiscoveryBundle): Finding[] {
  return [
    ...robotsAnalysisForBundle(bundle).checks.map((check) => fromCheck('robots', check)),
    blockedResourcesFinding(bundle),
  ];
}

function llmsFindings(bundle: DiscoveryBundle): Finding[] {
  const analysis = llmsAnalysisForBundle(bundle);

  return [
    ...analysis.checks.map((check) => fromCheck('llms', check)),
    ...analysis.llmsFullChecks.map((check) => fromCheck('llms-full', check)),
  ];
}

/**
 * Builds findings from critical blockers, discovery facts, and tool analyzers.
 */
export function collectFindings(
  bundle: DiscoveryBundle,
  blockers: readonly CriticalBlocker[],
): Finding[] {
  return [
    ...blockerFindings(blockers),
    ...discoveryFindings(bundle),
    ...schemaFindings(bundle),
    ...metaFindings(bundle),
    ...pageMetaFindings(bundle),
    ...robotsFindings(bundle),
    ...llmsFindings(bundle),
    ...securityFindings(bundle),
    ...pageTechnicalFindings(bundle),
  ];
}

/** Worst finding severity, treating info as pass. */
function overallFindingStatus(findings: readonly Finding[]): FindingSeverity {
  if (findings.some((f) => f.severity === 'fail')) {
    return 'fail';
  }

  if (findings.some((f) => f.severity === 'warn')) {
    return 'warn';
  }

  return 'pass';
}

/**
 * Status used by `audit --fail-on`. Keys off critical blockers and discovery
 * facts, not advisory tool checks (CSP/schema/llms).
 */
export function auditThresholdStatus(
  blockers: readonly CriticalBlocker[],
  findings: readonly Finding[],
): FindingSeverity {
  if (blockers.length > 0) {
    return 'fail';
  }

  const discovery = findings.filter((finding) => finding.source === 'discovery');

  return overallFindingStatus(discovery);
}

export type KindReportKind = Extract<ReportKind, 'geo' | 'seo'>;

export const SEO_BLOCKERS = new Set<CriticalBlocker['id']>([
  'noindex_or_error',
  'no_https',
  'poor_core_web_vitals',
  'oversized_html',
  'csr_only_rendering',
  'thin_content',
  'no_structured_data',
]);

export const GEO_BLOCKERS = new Set<CriticalBlocker['id']>(['live_retrieval_blocked']);

const SEO_DISCOVERY = new Set([
  'page-class',
  'robots',
  'sitemap',
  'crux',
  'redirects',
  'search-crawlers',
  'mobile',
  'render',
  'sitemap-indexable',
  'render-blocking',
  'response-headers',
]);
const GEO_DISCOVERY = new Set(['page-class', 'llms']);

const DISCOVERY_BY_KIND: Record<KindReportKind, ReadonlySet<string>> = {
  seo: SEO_DISCOVERY,
  geo: GEO_DISCOVERY,
};

export const BLOCKERS_BY_KIND: Record<KindReportKind, ReadonlySet<CriticalBlocker['id']>> = {
  seo: SEO_BLOCKERS,
  geo: GEO_BLOCKERS,
};

/** The id text after `prefix`, when the finding came from `source` with that prefix. */
function idAfterPrefix(finding: Finding, source: string, prefix: string): string | undefined {
  if (finding.source !== source || !finding.id.startsWith(prefix)) {
    return undefined;
  }

  return finding.id.slice(prefix.length);
}

function discoveryKey(finding: Finding): string | undefined {
  return idAfterPrefix(finding, 'discovery', 'discovery:');
}

function blockerId(finding: Finding): CriticalBlocker['id'] | undefined {
  return idAfterPrefix(finding, 'critical-blocker', 'blocker:') as
    | CriticalBlocker['id']
    | undefined;
}

function isSchemaSource(source: string): boolean {
  return source === 'schema' || source.startsWith('schema:');
}

function findingBelongsToKind(kind: KindReportKind, finding: Finding): boolean {
  const discovery = discoveryKey(finding);

  if (discovery) {
    return DISCOVERY_BY_KIND[kind].has(discovery);
  }

  const blocker = blockerId(finding);

  if (blocker) {
    return BLOCKERS_BY_KIND[kind].has(blocker);
  }

  if (kind === 'seo') {
    return (
      finding.source === 'meta' ||
      finding.source === 'security-headers' ||
      finding.source === 'robots' ||
      isSchemaSource(finding.source)
    );
  }

  return finding.source === 'llms' || finding.source === 'llms-full';
}

/** Keeps analyzer/discovery findings that belong to `geo` or `seo`. */
export function filterFindingsForKind(
  kind: KindReportKind,
  findings: readonly Finding[],
): Finding[] {
  return findings.filter((finding) => findingBelongsToKind(kind, finding));
}

function h1Finding({
  h1,
  h1Count,
  h1ElementCount,
}: DiscoveryBundle['auditedPage']['headings']): Finding {
  const data = { h1Count, h1ElementCount, h1 };

  if (h1Count === 1) {
    return makeFinding('content', 'h1', 'pass', 'H1', 'one H1', 'content.h1', data);
  }

  if (h1ElementCount > 0 && h1Count === 0) {
    return makeFinding(
      'content',
      'h1',
      'warn',
      'H1',
      'H1 element with no text',
      'content.h1.empty',
      data,
    );
  }

  if (h1Count === 0) {
    return makeFinding('content', 'h1', 'fail', 'H1', 'missing', 'content.h1.missing', data);
  }

  return makeFinding(
    'content',
    'h1',
    'warn',
    'H1',
    `${h1Count} H1 elements`,
    'content.h1.multiple',
    data,
  );
}

function imageAltFinding({
  total,
  missingAlt,
  decorative,
}: DiscoveryBundle['auditedPage']['images']): Finding {
  const data = { total, missingAlt, decorative };

  if (total === 0) {
    return makeFinding(
      'content',
      'image-alt',
      'info',
      'Image alt',
      'no images',
      'content.image_alt',
      data,
    );
  }

  if (missingAlt === 0) {
    return makeFinding(
      'content',
      'image-alt',
      'pass',
      'Image alt',
      `all have alt (${decorative} decorative)`,
      'content.image_alt',
      data,
    );
  }

  return makeFinding(
    'content',
    'image-alt',
    'warn',
    'Image alt',
    `${missingAlt}/${total} missing alt (${decorative} decorative)`,
    'content.image_alt',
    data,
  );
}

function datesFinding({ published, modified }: DiscoveryBundle['auditedPage']['dates']): Finding {
  const data = { published, modified };

  if (published && modified) {
    return makeFinding(
      'content',
      'dates',
      'pass',
      'Dates',
      `published=${published} modified=${modified}`,
      'content.dates',
      data,
    );
  }

  if (published || modified) {
    return makeFinding(
      'content',
      'dates',
      'warn',
      'Dates',
      `published=${published ?? 'missing'} modified=${modified ?? 'missing'}`,
      'content.dates.partial',
      data,
    );
  }

  return makeFinding(
    'content',
    'dates',
    'warn',
    'Dates',
    'missing datePublished and dateModified',
    'content.dates.missing',
    data,
  );
}

function seoContentExtras(bundle: DiscoveryBundle): Finding[] {
  const page = bundle.auditedPage;
  const authorData = { present: page.author.hasAuthor, names: page.author.names };
  const author = page.author.hasAuthor
    ? makeFinding(
        'content',
        'author',
        'pass',
        'Author',
        page.author.names.join(', ') || 'present',
        'content.author',
        authorData,
      )
    : makeFinding('content', 'author', 'warn', 'Author', 'missing', 'content.author', authorData);

  return [h1Finding(page.headings), imageAltFinding(page.images), author, datesFinding(page.dates)];
}

function seoDiscoverExtras(bundle: DiscoveryBundle): Finding[] {
  const { maxImagePreviewLarge, hasRepresentativeImage } = bundle.auditedPage.discover;

  return [
    makeFinding(
      'discover',
      'max-image-preview',
      maxImagePreviewLarge ? 'pass' : 'warn',
      'max-image-preview',
      maxImagePreviewLarge ? 'large' : 'not large',
      'discover.max_image_preview',
      { large: maxImagePreviewLarge },
    ),
    makeFinding(
      'discover',
      'representative-image',
      hasRepresentativeImage ? 'pass' : 'warn',
      'Representative image',
      hasRepresentativeImage ? 'present' : 'missing',
      'discover.representative_image',
      { present: hasRepresentativeImage },
    ),
  ];
}

const CITABILITY_PASS_MIN = 70;
const CITABILITY_WARN_MIN = 40;

function citabilitySeverity(score: number): FindingSeverity {
  if (score >= CITABILITY_PASS_MIN) {
    return 'pass';
  }

  if (score >= CITABILITY_WARN_MIN) {
    return 'warn';
  }

  return 'fail';
}

function geoCitabilityExtras(bundle: DiscoveryBundle): Finding[] {
  const citability = bundle.auditedPage.citability;

  return [
    makeFinding(
      'citability',
      'page-score',
      citabilitySeverity(citability.page_score),
      'Page citability',
      String(citability.page_score),
      'citability.page_score',
      {
        score: citability.page_score,
        passMin: CITABILITY_PASS_MIN,
        warnMin: CITABILITY_WARN_MIN,
      },
    ),
    makeFinding(
      'citability',
      'citation-ready',
      citability.citation_ready_blocks > 0 ? 'pass' : 'warn',
      'Citation-ready blocks',
      String(citability.citation_ready_blocks),
      'citability.citation_ready',
      { count: citability.citation_ready_blocks },
    ),
    makeFinding(
      'citability',
      'ideal-range',
      citability.ideal_range_blocks > 0 ? 'pass' : 'info',
      'Ideal-range blocks',
      `${citability.ideal_range_blocks} in ${CITABILITY_IDEAL_MIN_WORDS}–${CITABILITY_IDEAL_MAX_WORDS} words`,
      'citability.ideal_range',
      {
        count: citability.ideal_range_blocks,
        minWords: CITABILITY_IDEAL_MIN_WORDS,
        maxWords: CITABILITY_IDEAL_MAX_WORDS,
      },
    ),
  ];
}

function crawlerCategory(bot: string): string {
  return AI_CRAWLERS.find((crawler) => crawler.userAgent === bot)?.category ?? 'search';
}

/** A blocked training crawler is a record, not a failure. Search and assistant crawlers keep `fail`. */
function crawlerSeverity(status: string, category: string): FindingSeverity {
  if (status === 'allowed') {
    return 'pass';
  }

  if (status === 'blocked') {
    return category === 'training' ? 'info' : 'fail';
  }

  return 'warn';
}

function geoCrawlerExtras(bundle: DiscoveryBundle): Finding[] {
  return bundle.crawlerAccess.crawlers.map((entry) => {
    const category = crawlerCategory(entry.bot);
    const liveRetrieval = LIVE_RETRIEVAL_BOTS.has(entry.bot);

    return makeFinding(
      'crawlers',
      entry.bot,
      crawlerSeverity(entry.status, category),
      entry.bot,
      `${entry.status}${liveRetrieval ? ', live-retrieval gate' : ''} (${category})`,
      'crawlers.access',
      { bot: entry.bot, status: entry.status, category, liveRetrieval },
    );
  });
}

function geoPlatformExtras(bundle: DiscoveryBundle): Finding[] {
  const signals = bundle.platform_signals;
  const content = bundle.auditedPage.contentSignals;

  return [
    makeFinding(
      'platform',
      'faq',
      signals.faq_pattern ? 'pass' : 'info',
      'FAQ pattern',
      signals.faq_pattern ? 'present (inferred)' : 'absent (inferred)',
      'platform.faq',
      { present: signals.faq_pattern, inferred: true },
    ),
    makeFinding(
      'platform',
      'definition',
      content.hasDefinitionPattern ? 'pass' : 'info',
      'Definition pattern',
      content.hasDefinitionPattern ? 'present (inferred)' : 'absent (inferred)',
      'platform.definition',
      { present: content.hasDefinitionPattern, inferred: true },
    ),
    makeFinding(
      'platform',
      'question-headings',
      signals.question_heading_count > 0 ? 'pass' : 'info',
      'Question headings',
      `${signals.question_heading_count} (inferred)`,
      'platform.question_headings',
      { count: signals.question_heading_count, inferred: true },
    ),
    makeFinding(
      'platform',
      'tables',
      signals.table_count > 0 ? 'pass' : 'info',
      'Tables',
      `${signals.table_count} (inferred)`,
      'platform.tables',
      { count: signals.table_count, inferred: true },
    ),
    makeFinding(
      'platform',
      'stats',
      signals.statistic_snippet_count > 0 ? 'pass' : 'info',
      'Statistic snippets',
      `${signals.statistic_snippet_count} (inferred)`,
      'platform.statistics',
      { count: signals.statistic_snippet_count, inferred: true },
    ),
    makeFinding(
      'speakable',
      'jsonld',
      bundle.auditedPage.hasSpeakable ? 'pass' : 'info',
      'Speakable',
      bundle.auditedPage.hasSpeakable ? 'present' : 'missing (optional)',
      'platform.speakable',
      { present: bundle.auditedPage.hasSpeakable, optional: true },
    ),
  ];
}

/** Kind-only findings appended by geo-check, seo-check, and audit. */
export function kindExtras(kind: KindReportKind, bundle: DiscoveryBundle): Finding[] {
  if (kind === 'seo') {
    return [
      ...seoContentExtras(bundle),
      ...pageContentFindings(bundle),
      promptInjectionFinding(bundle),
      ...pageLinkFindings(bundle),
      ...seoDiscoverExtras(bundle),
    ];
  }

  return [
    ...geoCitabilityExtras(bundle),
    ...geoCrawlerExtras(bundle),
    ...geoPlatformExtras(bundle),
  ];
}

/**
 * `--fail-on` for geo-check / seo-check: kind blockers plus that kind's
 * discovery findings. Advisory tool checks stay out of the gate.
 */
export function kindThresholdStatus(
  kind: KindReportKind,
  blockers: readonly CriticalBlocker[],
  findings: readonly Finding[],
): FindingSeverity {
  if (blockers.some((blocker) => BLOCKERS_BY_KIND[kind].has(blocker.id))) {
    return 'fail';
  }

  const discovery = findings.filter((finding) => {
    const key = discoveryKey(finding);

    return key !== undefined && DISCOVERY_BY_KIND[kind].has(key);
  });

  return overallFindingStatus(discovery);
}
