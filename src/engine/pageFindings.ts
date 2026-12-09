import { pageKey, robotsRequestPath } from '../lib/url.ts';
import type { DiscoveryBundle } from './discovery.ts';
import { hreflangIssues, hreflangIssueText } from './hreflang.ts';
import { isModernImageUrl } from './parsers/imageDiscover.ts';
import { firstHeadingSkip } from './parsers/pageHygiene.ts';
import { directiveIsNoindex, isNoindexCombined } from './robotsDirective.ts';
import { crawlerAccessFromParsed } from './robotsTxtParser.ts';
import { SEARCH_BOTS } from './scoring.ts';
import type { Finding, FindingData, FindingSeverity, PageLink } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_MODIFIED_DAYS = 365;
const LASTMOD_TOLERANCE_DAYS = 7;
const DETAIL_LIST_CAP = 5;
/** Cap of URL and text lists in finding data. */
export const DATA_LIST_CAP = 50;

/** `code` names the condition (`content.h1.missing`); `data` holds the values behind it. */
export function makeFinding(
  source: string,
  id: string,
  severity: FindingSeverity,
  title: string,
  detail: string,
  code: string,
  data?: FindingData,
): Finding {
  return { id: `${source}:${id}`, code, source, severity, title, detail, ...(data && { data }) };
}

function listed(items: readonly string[], cap = DETAIL_LIST_CAP): string {
  const head = items.slice(0, cap).join(', ');

  return items.length > cap ? `${head} (+${items.length - cap} more)` : head;
}

/** Drops the `null` slots of checks that did not apply. */
function presentFindings(items: (Finding | null)[]): Finding[] {
  return items.filter((item): item is Finding => item !== null);
}

function heroImageOf(bundle: DiscoveryBundle) {
  return bundle.auditedPage.images.items.find((item) => item.hero);
}

/** Detail of the search-crawler and crawler-list rows when robots.txt was not read. */
export const ROBOTS_NOT_READ = 'robots.txt not read';

/** Googlebot and Bingbot access to the audited path in robots.txt. Gate finding. */
export function searchCrawlerFinding(bundle: DiscoveryBundle): Finding {
  const rows = bundle.crawlerAccess.crawlers.filter((c) =>
    (SEARCH_BOTS as readonly string[]).includes(c.bot),
  );
  const title = 'Search crawlers on this path';

  if (rows.length === 0) {
    return makeFinding(
      'discovery',
      'search-crawlers',
      'info',
      title,
      ROBOTS_NOT_READ,
      'crawlers.search_access.not_read',
    );
  }

  const detail = rows.map((c) => `${c.bot}=${c.status}`).join(' ');
  const closed = rows.some((c) => c.status !== 'allowed');

  return makeFinding(
    'discovery',
    'search-crawlers',
    closed ? 'fail' : 'pass',
    title,
    detail,
    'crawlers.search_access',
    { crawlers: rows.map((c) => ({ bot: c.bot, status: c.status })) },
  );
}

/** Googlebot's access to a resource URL, from the same robots.txt rules as the page. */
function googlebotAccess(parsed: NonNullable<DiscoveryBundle['parsedRobots']>, url: string) {
  return crawlerAccessFromParsed(parsed, robotsRequestPath(url)).crawlers.find(
    (c) => c.bot === 'Googlebot',
  )?.status;
}

/**
 * Scripts and stylesheets that robots.txt blocks or restricts for Googlebot.
 * Googlebot cannot render the page without them. Independent of Chrome.
 */
export function blockedResourcesFinding(bundle: DiscoveryBundle): Finding {
  const title = 'Render resources for Googlebot';
  const resources = bundle.auditedPage.sameHostResources;
  const parsed = bundle.parsedRobots;

  if (parsed === null) {
    return bundle.auditedPage.robotsStatus === 'error'
      ? makeFinding(
          'robots',
          'blocked-resources',
          'info',
          title,
          'robots.txt not read',
          'robots.blocked_resources.not_read',
        )
      : makeFinding(
          'robots',
          'blocked-resources',
          'pass',
          title,
          'no robots.txt rules',
          'robots.blocked_resources.no_rules',
        );
  }

  const blocked = resources.filter((url) => {
    const status = googlebotAccess(parsed, url);

    return status !== undefined && status !== 'allowed';
  });
  const data = { resourceCount: resources.length, blockedCount: blocked.length, blocked };

  if (blocked.length > 0) {
    return makeFinding(
      'robots',
      'blocked-resources',
      'warn',
      title,
      `${blocked.length} of ${resources.length} blocked or restricted: ${listed(blocked)}`,
      'robots.blocked_resources',
      data,
    );
  }

  return makeFinding(
    'robots',
    'blocked-resources',
    'pass',
    title,
    `${resources.length} same-host script/stylesheet(s), none blocked`,
    'robots.blocked_resources',
    data,
  );
}

/** Structured data type names, sorted and joined, for comparing two pages. */
function sortedTypes(types: readonly string[]): string {
  return [...types].toSorted().join(', ');
}

/** One difference between two snapshots: a stable token and its display text. */
export interface Difference {
  code: string;
  text: string;
}

export interface Differences {
  fail: Difference[];
  warn: Difference[];
}

/** Detail text of differences, in order. */
export function differenceTexts(items: readonly Difference[]): string[] {
  return items.map((item) => item.text);
}

function mobileDiffs(bundle: DiscoveryBundle): Differences {
  const desk = bundle.auditedPage;
  const mobile = bundle.mobilePage!;
  const fail: Difference[] = [];
  const warn: Difference[] = [];

  if (directiveIsNoindex(mobile.effectiveRobotsDirective)) {
    fail.push({ code: 'noindex', text: 'mobile noindex' });
  }

  const deskCanonical = desk.canonicalUrl ? pageKey(desk.canonicalUrl) : null;
  const mobileCanonical = mobile.canonicalUrl ? pageKey(mobile.canonicalUrl) : null;

  if (deskCanonical !== mobileCanonical) {
    fail.push({
      code: 'canonical',
      text: `canonical ${mobileCanonical ?? 'missing'} vs ${deskCanonical ?? 'missing'}`,
    });
  }

  if (mobile.statusCode !== desk.statusCode) {
    fail.push({ code: 'status', text: `status ${mobile.statusCode} vs ${desk.statusCode}` });
  }

  if (!mobile.viewport) {
    warn.push({ code: 'viewport', text: 'no viewport' });
  }

  if (mobile.h1.join(' ') !== desk.headings.h1.join(' ')) {
    warn.push({ code: 'h1', text: 'H1 differs' });
  }

  if (mobile.visibleTextSha256 !== desk.visibleTextSha256) {
    warn.push({
      code: 'visible_text',
      text: `visible text differs (words ${mobile.wordCount} vs ${desk.wordCount})`,
    });
  }

  if ((mobile.title ?? '') !== (desk.title ?? '')) {
    warn.push({ code: 'title', text: 'title differs' });
  }

  if ((mobile.metaDescription ?? '') !== (desk.metaDescription ?? '')) {
    warn.push({ code: 'meta_description', text: 'meta description differs' });
  }

  if (sortedTypes(mobile.structuredDataTypes) !== sortedTypes(desk.structuredData.types)) {
    warn.push({ code: 'structured_data_types', text: 'structured data types differ' });
  }

  return { fail, warn };
}

/** Data of a parity finding: every difference token, and the failing ones apart. */
export function differenceData(diffs: Differences): FindingData {
  return {
    differences: [...diffs.fail, ...diffs.warn].map((item) => item.code),
    failDifferences: diffs.fail.map((item) => item.code),
  };
}

/** Desktop vs mobile user-agent GET of the same URL. Gate finding. */
export function mobileParityFinding(bundle: DiscoveryBundle): Finding {
  const title = 'Mobile parity';

  if (!bundle.mobilePage) {
    return makeFinding(
      'discovery',
      'mobile',
      'info',
      title,
      `mobile GET failed: ${bundle.mobileFetchError ?? 'unknown'}`,
      'mobile.fetch_failed',
      { fetchError: bundle.mobileFetchError },
    );
  }

  const diffs = mobileDiffs(bundle);
  const { fail, warn } = diffs;
  const mobile = bundle.mobilePage;
  const data = {
    ...differenceData(diffs),
    mobileStatusCode: mobile.statusCode,
    desktopStatusCode: bundle.auditedPage.statusCode,
    mobileCanonical: mobile.canonicalUrl,
    desktopCanonical: bundle.auditedPage.canonicalUrl,
    mobileWordCount: mobile.wordCount,
    desktopWordCount: bundle.auditedPage.wordCount,
  };

  if (fail.length > 0) {
    return makeFinding(
      'discovery',
      'mobile',
      'fail',
      title,
      listed(differenceTexts([...fail, ...warn])),
      'mobile.parity',
      data,
    );
  }

  if (warn.length > 0) {
    return makeFinding(
      'discovery',
      'mobile',
      'warn',
      title,
      listed(differenceTexts(warn)),
      'mobile.parity',
      data,
    );
  }

  return makeFinding(
    'discovery',
    'mobile',
    'pass',
    title,
    'same status, canonical, robots, H1, and text',
    'mobile.parity',
    data,
  );
}

function headingOrderFinding(bundle: DiscoveryBundle): Finding {
  const outline = bundle.auditedPage.headings.outline;

  const code = 'content.heading_order';

  if (outline.length === 0) {
    return makeFinding('content', 'heading-order', 'info', 'Heading order', 'no headings', code, {
      headingCount: 0,
    });
  }

  const skip = firstHeadingSkip(outline);

  if (skip) {
    return makeFinding(
      'content',
      'heading-order',
      'warn',
      'Heading order',
      `H${skip.from} then H${skip.to}: "${skip.text}"`,
      code,
      { headingCount: outline.length, fromLevel: skip.from, toLevel: skip.to, text: skip.text },
    );
  }

  return makeFinding(
    'content',
    'heading-order',
    'pass',
    'Heading order',
    'no skipped level',
    code,
    {
      headingCount: outline.length,
    },
  );
}

function parseDay(value: string | null): number | null {
  if (!value) {
    return null;
  }

  const ts = Date.parse(value);

  return Number.isNaN(ts) ? null : ts;
}

/**
 * Date sanity against the fetch time: a future datePublished or dateModified
 * fails; a future visible date alone is info, because a `<time>` on the page
 * can be an event (a match, a webinar). Published after modified, a stale
 * modified date (over 365 days), or a sitemap lastmod far from dateModified warn.
 */
function dateSanityFinding(bundle: DiscoveryBundle): Finding {
  const { published, modified, visible } = bundle.auditedPage.dates;
  const now = parseDay(bundle.fetchedAt) ?? 0;
  const pub = parseDay(published);
  const mod = parseDay(modified);
  const vis = parseDay(visible);
  const lastmod = parseDay(bundle.sitemap.audited_url_lastmod);
  const isFuture = (ts: number | null): boolean => ts !== null && ts > now + DAY_MS;
  const future = (
    [
      ['published', pub],
      ['modified', mod],
    ] as const
  ).filter(([, ts]) => isFuture(ts));
  const title = 'Date sanity';
  const data: FindingData = {
    published,
    modified,
    visible,
    sitemapLastmod: bundle.sitemap.audited_url_lastmod,
    fetchedAt: bundle.fetchedAt,
    modifiedAgeDays: mod === null ? null : Math.floor((now - mod) / DAY_MS),
    staleAfterDays: STALE_MODIFIED_DAYS,
    lastmodToleranceDays: LASTMOD_TOLERANCE_DAYS,
  };

  if (future.length > 0) {
    return makeFinding(
      'content',
      'date-sanity',
      'fail',
      title,
      `future date: ${future.map(([name]) => name).join(', ')}`,
      'content.date_sanity.future',
      { ...data, futureFields: future.map(([name]) => name) },
    );
  }

  const warn: Difference[] = [];

  if (pub !== null && mod !== null && pub > mod + DAY_MS) {
    warn.push({ code: 'published_after_modified', text: 'published after modified' });
  }

  if (mod !== null && now - mod > STALE_MODIFIED_DAYS * DAY_MS) {
    warn.push({
      code: 'modified_stale',
      text: `modified ${Math.floor((now - mod) / DAY_MS)} days before fetch`,
    });
  }

  if (
    mod !== null &&
    lastmod !== null &&
    Math.abs(mod - lastmod) > LASTMOD_TOLERANCE_DAYS * DAY_MS
  ) {
    warn.push({
      code: 'sitemap_lastmod_mismatch',
      text: `sitemap lastmod ${bundle.sitemap.audited_url_lastmod} vs modified ${modified}`,
    });
  }

  if (warn.length > 0) {
    return makeFinding(
      'content',
      'date-sanity',
      'warn',
      title,
      listed(differenceTexts(warn)),
      'content.date_sanity.inconsistent',
      { ...data, issues: warn.map((item) => item.code) },
    );
  }

  if (isFuture(vis)) {
    return makeFinding(
      'content',
      'date-sanity',
      'info',
      title,
      `visible date ${visible} is after the fetch (an event date, or a wrong publication date)`,
      'content.date_sanity.future_visible',
      data,
    );
  }

  if (pub === null && mod === null && vis === null) {
    return makeFinding(
      'content',
      'date-sanity',
      'info',
      title,
      'no parseable date',
      'content.date_sanity.no_date',
      data,
    );
  }

  return makeFinding(
    'content',
    'date-sanity',
    'pass',
    title,
    'dates are consistent',
    'content.date_sanity',
    data,
  );
}

function hiddenTextFinding(bundle: DiscoveryBundle): Finding {
  const { elementCount, samples } = bundle.auditedPage.hiddenText;

  const data = { elementCount, samples };

  if (elementCount === 0) {
    return makeFinding(
      'content',
      'hidden-text',
      'pass',
      'Hidden text',
      'none in inline CSS or hidden attribute',
      'content.hidden_text',
      data,
    );
  }

  return makeFinding(
    'content',
    'hidden-text',
    'warn',
    'Hidden text',
    `${elementCount} element(s), verify tabs or accordions: ${samples.map((text) => `"${text}"`).join('; ')}`,
    'content.hidden_text',
    data,
  );
}

function mixedContentFinding(bundle: DiscoveryBundle): Finding {
  const { activeCount, passiveCount, samples } = bundle.auditedPage.mixedContent;
  const title = 'Mixed content';
  const data = { activeCount, passiveCount, samples };

  if (!bundle.auditedUrl.startsWith('https://')) {
    return makeFinding(
      'content',
      'mixed-content',
      'info',
      title,
      'page is not https',
      'content.mixed_content.not_https',
      data,
    );
  }

  if (activeCount + passiveCount === 0) {
    return makeFinding(
      'content',
      'mixed-content',
      'pass',
      title,
      'no http subresources',
      'content.mixed_content',
      data,
    );
  }

  return makeFinding(
    'content',
    'mixed-content',
    activeCount > 0 ? 'fail' : 'warn',
    title,
    `active=${activeCount} passive=${passiveCount}: ${listed(samples)}`,
    'content.mixed_content',
    data,
  );
}

/** Hero image loading: lazy or missing `fetchpriority="high"` warns. No hero image gives no finding. */
function heroImageFinding(bundle: DiscoveryBundle): Finding | null {
  const hero = heroImageOf(bundle);

  if (!hero) {
    return null;
  }

  const lazy = hero.loading?.toLowerCase() === 'lazy';
  const prioritized = hero.fetchPriority?.toLowerCase() === 'high';
  const title = 'Hero image';

  const emptyAlt = hero.alt === '';
  const issues = [
    lazy ? { code: 'lazy', text: 'loading="lazy"' } : null,
    prioritized ? null : { code: 'no_fetchpriority_high', text: 'no fetchpriority="high"' },
    emptyAlt ? { code: 'empty_alt', text: 'alt=""' } : null,
  ].filter((issue): issue is Difference => issue !== null);
  const data = {
    src: hero.src,
    loading: hero.loading,
    fetchPriority: hero.fetchPriority,
    alt: hero.alt,
    issues: issues.map((issue) => issue.code),
  };

  if (issues.length > 0) {
    return makeFinding(
      'content',
      'hero-image',
      'warn',
      title,
      `${hero.src}: ${differenceTexts(issues).join(', ')}`,
      'content.hero_image',
      data,
    );
  }

  return makeFinding(
    'content',
    'hero-image',
    'pass',
    title,
    `${hero.src}: fetchpriority="high", eager`,
    'content.hero_image',
    data,
  );
}

function trustPagesFinding(bundle: DiscoveryBundle): Finding {
  const pages = bundle.auditedPage.trustPages;
  const missing = Object.entries(pages)
    .filter(([, href]) => href === null)
    .map(([name]) => name);
  const title = 'Trust pages linked';

  const data = { missing, warnAtMissing: 3 };

  if (missing.length === 0) {
    return makeFinding(
      'content',
      'trust-pages',
      'pass',
      title,
      'about, contact, privacy, terms',
      'content.trust_pages',
      data,
    );
  }

  return makeFinding(
    'content',
    'trust-pages',
    missing.length >= 3 ? 'warn' : 'info',
    title,
    `not linked: ${missing.join(', ')}`,
    'content.trust_pages',
    data,
  );
}

/** Snippet limits from meta robots, per-bot meta, `data-nosnippet`, and `X-Robots-Tag`. */
function snippetFinding(bundle: DiscoveryBundle): Finding {
  const page = bundle.auditedPage;
  const header = bundle.securityHeaders.x_robots_tag ?? '';
  const snippet = page.snippetDirectives;
  const headerMax = header.match(/max-snippet:\s*([^,\s]+)/i)?.[1] ?? null;
  const nosnippet = snippet.nosnippet || /\bnosnippet\b/i.test(header);
  const noarchive = snippet.noarchive || /\bnoarchive\b/i.test(header);
  const warn: string[] = [];
  const info: string[] = [];

  if (nosnippet) {
    warn.push('nosnippet');
  }

  if (snippet.maxSnippet === '0' || headerMax === '0') {
    warn.push('max-snippet:0');
  } else if (snippet.maxSnippet ?? headerMax) {
    info.push(`max-snippet:${snippet.maxSnippet ?? headerMax}`);
  }

  if (snippet.dataNosnippet) {
    info.push('data-nosnippet on part of the page');
  }

  if (noarchive) {
    info.push('noarchive');
  }

  if (snippet.unavailableAfter || /unavailable_after/i.test(header)) {
    info.push(`unavailable_after ${snippet.unavailableAfter ?? '(header)'}`);
  }

  const title = 'Snippet limits';
  const code = 'meta.snippet_limits';
  const data = {
    nosnippet,
    maxSnippet: snippet.maxSnippet ?? headerMax,
    dataNosnippet: snippet.dataNosnippet,
    noarchive,
    unavailableAfter: snippet.unavailableAfter,
    xRobotsTag: bundle.securityHeaders.x_robots_tag,
  };

  if (warn.length > 0) {
    return makeFinding(
      'meta',
      'snippet-limits',
      'warn',
      title,
      listed([...warn, ...info]),
      code,
      data,
    );
  }

  if (info.length > 0) {
    return makeFinding('meta', 'snippet-limits', 'info', title, listed(info), code, data);
  }

  return makeFinding('meta', 'snippet-limits', 'pass', title, 'no snippet limits', code, data);
}

function charsetFinding(bundle: DiscoveryBundle): Finding {
  const contentType = bundle.pageHeaders['content-type'] ?? '';
  const header = contentType.match(/charset=([^;\s]+)/i)?.[1]?.toLowerCase() ?? null;
  const meta = bundle.auditedPage.charset;
  const charset = header ?? meta;
  const data = { charset, header, meta };

  if (!charset) {
    return makeFinding(
      'meta',
      'charset',
      'warn',
      'Charset',
      'no header or meta charset',
      'meta.charset.missing',
      data,
    );
  }

  if (header && meta && header !== meta) {
    return makeFinding(
      'meta',
      'charset',
      'warn',
      'Charset',
      `header ${header} vs meta ${meta}`,
      'meta.charset.mismatch',
      data,
    );
  }

  return makeFinding(
    'meta',
    'charset',
    charset === 'utf-8' ? 'pass' : 'info',
    'Charset',
    charset,
    'meta.charset',
    data,
  );
}

function headerCanonicalFinding(bundle: DiscoveryBundle): Finding | null {
  const page = bundle.auditedPage;

  if (!page.headerCanonical) {
    return null;
  }

  const expected = pageKey(page.canonicalUrl ?? page.url);
  const actual = pageKey(page.headerCanonical);
  const matches = actual === expected;

  return makeFinding(
    'meta',
    'header-canonical',
    matches ? 'pass' : 'warn',
    'Link header canonical',
    matches ? page.headerCanonical : `${page.headerCanonical} vs ${page.canonicalUrl ?? page.url}`,
    'meta.header_canonical',
    { headerCanonical: page.headerCanonical, expected: page.canonicalUrl ?? page.url, matches },
  );
}

function hreflangFinding(bundle: DiscoveryBundle): Finding | null {
  const page = bundle.auditedPage;

  if (page.hreflangLinks.length === 0 && page.headerHreflang.length === 0) {
    return null;
  }

  const issues = hreflangIssues(page);
  const count = Math.max(page.hreflangLinks.length, page.headerHreflang.length);

  return makeFinding(
    'meta',
    'hreflang',
    issues.length > 0 ? 'warn' : 'pass',
    'hreflang',
    issues.length > 0
      ? issues.map(hreflangIssueText).join('; ')
      : `${count} alternates, self and x-default ok`,
    'meta.hreflang',
    {
      alternateCount: count,
      issues: issues.map((issue) => issue.code),
      invalidCodes: issues.find((issue) => issue.code === 'invalid_code')?.values ?? [],
      conflictingCodes: issues.find((issue) => issue.code === 'conflicting_code')?.values ?? [],
    },
  );
}

/** A path segment or file-name part that is a logo or an icon, such as `site-logo.png` or `/icons/`. */
const LOGO_PATH = /(?:^|[/_.-])(?:logo|icons?|favicon)(?:[/_.-]|$)/i;

/** og:image whose path names a logo or icon, while the page has a hero image. Warns only in that case. */
function ogImageHeroFinding(bundle: DiscoveryBundle): Finding | null {
  const ogImage = bundle.auditedPage.social.openGraph.image;
  const hero = heroImageOf(bundle);

  if (!ogImage || !hero) {
    return null;
  }

  if (!LOGO_PATH.test(new URL(ogImage).pathname)) {
    return null;
  }

  return makeFinding(
    'meta',
    'og-image-hero',
    'warn',
    'og:image hero',
    `og:image ${ogImage} looks like a logo or icon; hero image ${hero.src}`,
    'meta.og_image_hero',
    { ogImage, heroSrc: hero.src },
  );
}

/** Page-level meta findings that need headers or parsed page facts. */
export function pageMetaFindings(bundle: DiscoveryBundle): Finding[] {
  return presentFindings([
    snippetFinding(bundle),
    charsetFinding(bundle),
    headerCanonicalFinding(bundle),
    hreflangFinding(bundle),
    ogImageHeroFinding(bundle),
  ]);
}

const MISSING_PAGE_TEXT =
  /not found|página não encontrada|page not found|não existe|^\s*404\b|\b(?:erro|error) 404\b/i;
/** In a title segment or an H1, a 404 counts only at the start, so "Top 404 errors" is not a missing page. */
const MISSING_PAGE_HEADING =
  /not found|página não encontrada|page not found|não existe|^\s*(?:404|erro 404|error 404)\b/i;
/** Title segments: "404 - Página não encontrada | Loja" has three. A colon does not split. */
const TITLE_SEPARATOR = /\s+[-–—|]\s+|[|–—]/;
/** A missing-page heading is short. "Erro 404: como corrigir no WordPress" is an article title. */
const SOFT_404_SEGMENT_WORD_CAP = 5;
const SOFT_404_WORD_CAP = 50;
/** A title or H1 that names a missing page counts only on a short page; articles about 404 errors do not. */
const SOFT_404_HEADING_WORD_CAP = 300;

function namesMissingPage(text: string): boolean {
  return text.split(TITLE_SEPARATOR).some((segment) => {
    const words = segment.trim().split(/\s+/).filter(Boolean);

    return (
      words.length > 0 &&
      words.length <= SOFT_404_SEGMENT_WORD_CAP &&
      MISSING_PAGE_HEADING.test(words.join(' '))
    );
  });
}

/**
 * A 2xx page whose title or H1 says it is missing, or whose thin text does.
 * Google reads these as soft 404s. The score does not change (D3).
 */
function soft404Finding(bundle: DiscoveryBundle): Finding | null {
  const page = bundle.auditedPage;

  if (page.statusCode < 200 || page.statusCode >= 300) {
    return null;
  }

  const title = 'Soft 404';
  const headingSays =
    page.wordCount < SOFT_404_HEADING_WORD_CAP &&
    ((page.title !== null && namesMissingPage(page.title)) ||
      page.headings.h1.some(namesMissingPage));
  const thinSays = page.wordCount < SOFT_404_WORD_CAP && MISSING_PAGE_TEXT.test(page.mainText);
  const data = {
    statusCode: page.statusCode,
    wordCount: page.wordCount,
    headingWordCap: SOFT_404_HEADING_WORD_CAP,
    thinWordCap: SOFT_404_WORD_CAP,
  };

  if (headingSays) {
    return makeFinding(
      'content',
      'soft-404',
      'fail',
      title,
      'title or H1 says the page is missing',
      'content.soft_404.heading',
      data,
    );
  }

  if (thinSays) {
    return makeFinding(
      'content',
      'soft-404',
      'fail',
      title,
      `${page.wordCount} words and missing-page text on a 2xx page`,
      'content.soft_404.thin_text',
      data,
    );
  }

  return makeFinding(
    'content',
    'soft-404',
    'pass',
    title,
    'no missing-page text on a 2xx page',
    'content.soft_404',
    data,
  );
}

const SESSION_PARAMS = new Set(['jsessionid', 'phpsessid', 'sid', 'sessionid']);
const URL_QUERY_CAP = 3;
const URL_DEPTH_CAP = 4;

function hasSessionId(url: URL): boolean {
  const inPath = /;jsessionid=/i.test(url.pathname);
  const inQuery = [...url.searchParams.keys()].some((key) => SESSION_PARAMS.has(key.toLowerCase()));

  return inPath || inQuery;
}

/**
 * URL shape rules: uppercase in the path, `_` in the slug, a
 * session id (warn), more than 3 query parameters, or depth above 4 (info).
 */
function urlStructureFinding(bundle: DiscoveryBundle): Finding {
  const url = new URL(bundle.auditedPage.url);
  const segments = url.pathname.split('/').filter(Boolean);
  const queryCount = url.searchParams.size;
  const hasUppercase = /[A-Z]/.test(url.pathname.replace(/%[0-9a-f]{2}/gi, ''));
  const sessionId = hasSessionId(url);
  const notes: Difference[] = [];

  if (sessionId) {
    notes.push({ code: 'session_id', text: 'session id in URL' });
  }

  if (hasUppercase) {
    notes.push({ code: 'uppercase_path', text: 'uppercase in path' });
  }

  if ((segments.at(-1) ?? '').includes('_')) {
    notes.push({ code: 'underscore_slug', text: 'underscore in slug' });
  }

  if (queryCount > URL_QUERY_CAP) {
    notes.push({ code: 'many_query_params', text: `${queryCount} query parameters` });
  }

  if (segments.length > URL_DEPTH_CAP) {
    notes.push({ code: 'deep_path', text: `depth ${segments.length}` });
  }

  const title = 'URL structure';
  const data = {
    issues: notes.map((note) => note.code),
    queryCount,
    queryCap: URL_QUERY_CAP,
    depth: segments.length,
    depthCap: URL_DEPTH_CAP,
  };

  if (notes.length === 0) {
    return makeFinding(
      'content',
      'url-structure',
      'pass',
      title,
      'clean URL',
      'content.url_structure',
      data,
    );
  }

  const severity = sessionId ? 'warn' : 'info';

  return makeFinding(
    'content',
    'url-structure',
    severity,
    title,
    differenceTexts(notes).join(', '),
    'content.url_structure',
    data,
  );
}

/**
 * Video on the page needs a VideoObject, and every VideoObject needs `thumbnailUrl`.
 * A poster does not replace a missing thumbnailUrl. The transcript is not checked.
 */
function videoMarkupFinding(bundle: DiscoveryBundle): Finding | null {
  const { videos, structuredData } = bundle.auditedPage;

  if (videos.length === 0) {
    return null;
  }

  const videoObjects = structuredData.blocks.filter((block) => block.type === 'VideoObject');
  const everyThumbnail =
    videoObjects.length > 0 &&
    videoObjects.every((block) => !block.missingProps.includes('thumbnailUrl'));
  const withoutPoster = videos.filter((video) => video.poster === null).length;
  const issues: Difference[] = [];

  if (videoObjects.length === 0) {
    issues.push({ code: 'no_video_object', text: 'no VideoObject in JSON-LD' });
  } else if (!everyThumbnail && withoutPoster === 0) {
    issues.push({ code: 'missing_thumbnail_url', text: 'VideoObject missing thumbnailUrl' });
  }

  if (!everyThumbnail && withoutPoster > 0) {
    issues.push({
      code: 'no_poster_or_thumbnail',
      text: `${withoutPoster} of ${videos.length} video(s) without poster or thumbnailUrl`,
    });
  }

  const summary =
    issues.length > 0
      ? differenceTexts(issues).join('; ')
      : `${videos.length} video(s) with VideoObject and thumbnail`;

  return makeFinding(
    'content',
    'video-markup',
    issues.length > 0 ? 'warn' : 'pass',
    'Video markup',
    `${summary}; transcript not checked`,
    'content.video_markup',
    {
      videoCount: videos.length,
      videoObjectCount: videoObjects.length,
      withoutPoster,
      issues: issues.map((issue) => issue.code),
      transcriptChecked: false,
    },
  );
}

/** A breadcrumb trail in the HTML or in JSON-LD. The home page has none to check. */
function breadcrumbFinding(bundle: DiscoveryBundle): Finding | null {
  const page = bundle.auditedPage;

  if (new URL(page.url).pathname === '/') {
    return null;
  }

  const title = 'Breadcrumb';

  if (page.breadcrumbTrail) {
    return makeFinding(
      'content',
      'breadcrumb',
      'pass',
      title,
      'trail in the HTML or BreadcrumbList',
      'content.breadcrumb',
      { present: true },
    );
  }

  return makeFinding(
    'content',
    'breadcrumb',
    'info',
    title,
    'no breadcrumb in the HTML or BreadcrumbList',
    'content.breadcrumb',
    { present: false },
  );
}

/** JSON-LD name, price, availability, and FAQ text that the visible page does not show. */
function schemaVisibleFinding(bundle: DiscoveryBundle): Finding | null {
  const { structuredData } = bundle.auditedPage;

  if (structuredData.jsonld_blocks === 0) {
    return null;
  }

  const missing = structuredData.visibleMissing;
  const title = 'Schema matches visible text';

  const data = { missing };

  if (missing.length > 0) {
    return makeFinding(
      'content',
      'schema-visible',
      'warn',
      title,
      listed(missing),
      'content.schema_visible',
      data,
    );
  }

  return makeFinding(
    'content',
    'schema-visible',
    'pass',
    title,
    'JSON-LD values appear on the page',
    'content.schema_visible',
    data,
  );
}

/** Page-level content findings for the SEO kind. */
export function pageContentFindings(bundle: DiscoveryBundle): Finding[] {
  return presentFindings([
    headingOrderFinding(bundle),
    dateSanityFinding(bundle),
    hiddenTextFinding(bundle),
    mixedContentFinding(bundle),
    trustPagesFinding(bundle),
    heroImageFinding(bundle),
    heroDimensionsFinding(bundle),
    soft404Finding(bundle),
    urlStructureFinding(bundle),
    landmarksFinding(bundle),
    skipLinkFinding(bundle),
    tableHeadersFinding(bundle),
    imageFilenamesFinding(bundle),
    imageFormatsFinding(bundle),
    paywallFinding(bundle),
    videoMarkupFinding(bundle),
    breadcrumbFinding(bundle),
    schemaVisibleFinding(bundle),
  ]);
}

/** A positive integer pixel attribute. `0`, `100%`, `1200px`, and `auto` are not pixels. */
function declaredPixels(value: string | null): number | null {
  const trimmed = value?.trim() ?? '';

  if (!/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number(trimmed);

  return parsed > 0 ? parsed : null;
}

const HERO_MIN_WIDTH = 1200;
const HERO_MIN_PIXELS = 300_000;

/** Hero image width and height: both are needed to reserve space (CLS), and size matters. */
function heroDimensionsFinding(bundle: DiscoveryBundle): Finding | null {
  const hero = heroImageOf(bundle);

  if (!hero) {
    return null;
  }

  const title = 'Hero image dimensions';
  const width = declaredPixels(hero.width);
  const height = declaredPixels(hero.height);
  const data = {
    src: hero.src,
    width,
    height,
    maxSrcsetWidth: hero.maxSrcsetWidth ?? null,
    minWidth: HERO_MIN_WIDTH,
    minPixels: HERO_MIN_PIXELS,
  };

  if (width === null || height === null) {
    return makeFinding(
      'content',
      'hero-dimensions',
      'warn',
      title,
      `${hero.src}: missing width or height`,
      'content.hero_dimensions.missing',
      data,
    );
  }

  const effectiveWidth =
    hero.maxSrcsetWidth !== null && hero.maxSrcsetWidth > width ? hero.maxSrcsetWidth : width;
  const effectiveHeight =
    effectiveWidth === width ? height : Math.round((effectiveWidth * height) / width);

  if (effectiveWidth < HERO_MIN_WIDTH || effectiveWidth * effectiveHeight < HERO_MIN_PIXELS) {
    return makeFinding(
      'content',
      'hero-dimensions',
      'info',
      title,
      `${hero.src}: declared ${width}x${height}, under 1200 wide or 300000 px`,
      'content.hero_dimensions.small',
      data,
    );
  }

  const sizeText =
    effectiveWidth > width
      ? `${width}x${height} (srcset ${effectiveWidth}w)`
      : `${width}x${height}`;

  return makeFinding(
    'content',
    'hero-dimensions',
    'pass',
    title,
    `${hero.src}: ${sizeText}`,
    'content.hero_dimensions',
    data,
  );
}

function landmarksFinding(bundle: DiscoveryBundle): Finding {
  const { landmarks } = bundle.auditedPage.structure;
  const missing = Object.entries(landmarks)
    .filter(([, present]) => !present)
    .map(([name]) => name);
  const title = 'Landmarks';

  const data = { missing };

  if (missing.length > 0) {
    return makeFinding(
      'content',
      'landmarks',
      'info',
      title,
      `missing ${missing.join(', ')}`,
      'content.landmarks',
      data,
    );
  }

  return makeFinding(
    'content',
    'landmarks',
    'pass',
    title,
    'nav, main, article, aside, footer present',
    'content.landmarks',
    data,
  );
}

function skipLinkFinding(bundle: DiscoveryBundle): Finding {
  const title = 'Skip link';

  if (!bundle.auditedPage.structure.skipLink) {
    return makeFinding(
      'content',
      'skip-link',
      'info',
      title,
      'no early link to #main or #content',
      'content.skip_link',
      { present: false },
    );
  }

  return makeFinding(
    'content',
    'skip-link',
    'pass',
    title,
    'early skip link present',
    'content.skip_link',
    { present: true },
  );
}

function tableHeadersFinding(bundle: DiscoveryBundle): Finding {
  const count = bundle.auditedPage.structure.tablesWithoutHeaders;
  const title = 'Table headers';

  const data = { tablesWithoutHeaders: count };

  if (count > 0) {
    return makeFinding(
      'content',
      'table-headers',
      'info',
      title,
      `${count} table(s) with td cells and no th or caption`,
      'content.table_headers',
      data,
    );
  }

  return makeFinding(
    'content',
    'table-headers',
    'pass',
    title,
    'every data table has headers',
    'content.table_headers',
    data,
  );
}

const GENERIC_FILE_STEM = /^(?:img|dsc|image|untitled|screenshot)[_-]?\d*$/i;
const RASTER_FILE = /\.(?:jpe?g|png|gif)$/i;

function imagePath(src: string): string {
  return src.replace(/[?#].*$/, '');
}

function imageBaseName(src: string): string {
  return imagePath(src).split('/').pop() ?? '';
}

function imageFilenamesFinding(bundle: DiscoveryBundle): Finding {
  const generic = bundle.auditedPage.images.items
    .map((item) => imageBaseName(item.src))
    .filter((name) => GENERIC_FILE_STEM.test(name.replace(/\.[^.]+$/, '')));
  const title = 'Image file names';

  const data = { genericCount: generic.length, generic };

  if (generic.length > 0) {
    return makeFinding(
      'content',
      'image-filenames',
      'info',
      title,
      `generic: ${listed(generic)}`,
      'content.image_filenames',
      data,
    );
  }

  return makeFinding(
    'content',
    'image-filenames',
    'pass',
    title,
    'no generic image file names',
    'content.image_filenames',
    data,
  );
}

function imageFormatsFinding(bundle: DiscoveryBundle): Finding {
  const legacy = bundle.auditedPage.images.items.filter(
    (item) =>
      RASTER_FILE.test(imagePath(item.src)) && !item.modernSource && !isModernImageUrl(item.src),
  );
  const title = 'Image formats';

  const data = { legacyCount: legacy.length, legacy: legacy.map((item) => item.src) };

  if (legacy.length > 0) {
    return makeFinding(
      'content',
      'image-formats',
      'info',
      title,
      `${legacy.length} raster image(s) without webp or avif`,
      'content.image_formats',
      data,
    );
  }

  return makeFinding(
    'content',
    'image-formats',
    'pass',
    title,
    'no legacy raster images',
    'content.image_formats',
    data,
  );
}

/** Paywalled JSON-LD (`isAccessibleForFree` false) should name the gated part with `cssSelector`. */
function paywallFinding(bundle: DiscoveryBundle): Finding | null {
  const { notFree, cssSelector } = bundle.auditedPage.structuredData.paywall;

  if (!notFree) {
    return null;
  }

  const title = 'Paywall markup';

  if (cssSelector) {
    return makeFinding(
      'content',
      'paywall',
      'pass',
      title,
      'hasPart cssSelector names the gated content',
      'content.paywall',
      { cssSelector: true },
    );
  }

  return makeFinding(
    'content',
    'paywall',
    'info',
    title,
    'isAccessibleForFree false, no hasPart cssSelector',
    'content.paywall',
    { cssSelector: false },
  );
}

const GENERIC_ANCHOR =
  /^(?:click here|here|read more|more|learn more|link|this|saiba mais|clique aqui|aqui|leia mais|ver mais|veja mais)$/i;
const ANCHOR_LIST_CAP = 20;

/** No visible text, and no `aria-label` or non-empty image alt to name the link. */
function unnamedAnchor(link: PageLink): boolean {
  return link.text.trim() === '' && !link.ariaLabel && !link.imgAlt;
}

function genericAnchor(link: PageLink): boolean {
  return unnamedAnchor(link) || GENERIC_ANCHOR.test(link.text.trim());
}

function brokenLinkFinding(bundle: DiscoveryBundle): Finding {
  const results = bundle.linkStatus.results;
  const broken = (scope: string) =>
    results.filter((r) => r.scope === scope && r.status !== null && r.status >= 400);
  const internal = broken('internal');
  const failed = results.filter((r) => r.status === null);
  const describe = (items: typeof results) =>
    items.map((r) => `${r.href} (${r.status ?? r.error})`);
  const title = 'Link status';
  const checked = `${bundle.linkStatus.checked} checked`;
  const data = {
    checked: bundle.linkStatus.checked,
    broken: internal.map((r) => ({ href: r.href, status: r.status })),
    unreached: failed.map((r) => ({ href: r.href, error: r.error })),
  };

  if (internal.length > 0) {
    return makeFinding(
      'links',
      'status',
      'fail',
      title,
      `${checked}; broken internal: ${listed(describe(internal))}`,
      'links.status.broken_internal',
      data,
    );
  }

  if (failed.length > 0) {
    return makeFinding(
      'links',
      'status',
      'info',
      title,
      `${checked}; not reached: ${listed(describe(failed))}`,
      'links.status.unreached',
      data,
    );
  }

  return makeFinding(
    'links',
    'status',
    'pass',
    title,
    `${checked}; all 2xx/3xx`,
    'links.status',
    data,
  );
}

function redirectedLinkFinding(bundle: DiscoveryBundle): Finding {
  const redirected = bundle.linkStatus.results.filter(
    (r) => r.scope === 'internal' && r.redirects > 0 && r.finalUrl,
  );

  const data = {
    redirectedCount: redirected.length,
    redirected: redirected.map((r) => ({ href: r.href, finalUrl: r.finalUrl, hops: r.redirects })),
  };

  if (redirected.length === 0) {
    return makeFinding(
      'links',
      'redirects',
      'pass',
      'Internal link redirects',
      'none',
      'links.redirects',
      data,
    );
  }

  return makeFinding(
    'links',
    'redirects',
    'warn',
    'Internal link redirects',
    listed(redirected.map((r) => `${r.href} → ${r.finalUrl}`)),
    'links.redirects',
    data,
  );
}

function anchorTextFinding(bundle: DiscoveryBundle): Finding {
  const page = bundle.auditedPage;
  const links = [...page.internalLinks, ...page.outboundLinks].filter(genericAnchor);
  const generic = links.map((link) =>
    unnamedAnchor(link) ? `(no text) → ${link.href}` : `"${link.text}" → ${link.href}`,
  );
  const data = {
    genericCount: links.length,
    anchors: links
      .slice(0, DATA_LIST_CAP)
      .map((link) => ({ href: link.href, text: link.text, unnamed: unnamedAnchor(link) })),
  };

  if (generic.length === 0) {
    return makeFinding(
      'links',
      'anchor-text',
      'pass',
      'Anchor text',
      'no generic anchors',
      'links.anchor_text',
      data,
    );
  }

  return makeFinding(
    'links',
    'anchor-text',
    'warn',
    'Anchor text',
    listed(generic, ANCHOR_LIST_CAP),
    'links.anchor_text',
    data,
  );
}

/** Link findings. Status rows only when `audit` ran the probe. */
export function pageLinkFindings(bundle: DiscoveryBundle): Finding[] {
  const anchors = anchorTextFinding(bundle);
  const jsOnly = jsOnlyLinksFinding(bundle);

  if (bundle.linkStatus.status !== 'completed') {
    return [anchors, jsOnly];
  }

  return [brokenLinkFinding(bundle), redirectedLinkFinding(bundle), anchors, jsOnly];
}

/** Elements that navigate on click but have no `href`, so crawlers cannot follow them. */
function jsOnlyLinksFinding(bundle: DiscoveryBundle): Finding {
  const count = bundle.auditedPage.structure.jsOnlyLinks;
  const title = 'Links without href';

  const data = { count };

  if (count > 0) {
    return makeFinding(
      'links',
      'js-only',
      'info',
      title,
      `${count} element(s) navigate without href`,
      'links.js_only',
      data,
    );
  }

  return makeFinding(
    'links',
    'js-only',
    'pass',
    title,
    'every navigation link has href',
    'links.js_only',
    data,
  );
}

/** Crawl-delay is read by Bing and ignored by Google. */
function robotsCrawlDelayFinding(bundle: DiscoveryBundle): Finding | null {
  const delays = (bundle.parsedRobots?.groups ?? [])
    .map((g) => g.crawlDelay)
    .filter((delay): delay is number => delay !== undefined);

  if (delays.length === 0) {
    return null;
  }

  return makeFinding(
    'robots',
    'crawl-delay',
    'info',
    'Crawl-delay',
    'set; Bing reads it, Google ignores it',
    'robots.crawl_delay.declared',
    { crawlDelays: delays },
  );
}

/** Technical checks read from the discovery fetches (sitemap, render-blocking, headers, robots). */
export function pageTechnicalFindings(bundle: DiscoveryBundle): Finding[] {
  return presentFindings([
    sitemapIndexableFinding(bundle),
    renderBlockingFinding(bundle),
    responseHeadersFinding(bundle),
    robotsCrawlDelayFinding(bundle),
  ]);
}

/** A listed URL that is not indexable (non-2xx, noindex, or canonical to another URL). */
function sitemapIndexableFinding(bundle: DiscoveryBundle): Finding | null {
  if (!bundle.sitemap.audited_url_listed) {
    return null;
  }

  const p = bundle.auditedPage;
  const canonicalKey = p.canonicalUrl ? pageKey(p.canonicalUrl) : null;
  const noindex =
    directiveIsNoindex(p.effectiveRobotsDirective) ||
    isNoindexCombined(p.robotsDirective, bundle.securityHeaders.x_robots_tag, p.metaRobotsByBot);
  const reasons = [
    p.statusCode < 200 || p.statusCode >= 300
      ? { code: 'status', text: `status ${p.statusCode}` }
      : null,
    noindex ? { code: 'noindex', text: 'noindex' } : null,
    canonicalKey && canonicalKey !== pageKey(p.url)
      ? { code: 'canonical', text: `canonical ${canonicalKey}` }
      : null,
  ].filter((reason): reason is Difference => reason !== null);
  const title = 'Sitemap lists the audited URL';
  const data = {
    reasons: reasons.map((reason) => reason.code),
    statusCode: p.statusCode,
    noindex,
    canonicalKey,
  };

  if (reasons.length > 0) {
    return makeFinding(
      'discovery',
      'sitemap-indexable',
      'warn',
      title,
      differenceTexts(reasons).join(', '),
      'sitemap.listed_not_indexable',
      data,
    );
  }

  return makeFinding(
    'discovery',
    'sitemap-indexable',
    'pass',
    title,
    'listed URL is indexable',
    'sitemap.listed_indexable',
    data,
  );
}

function renderBlockingFinding(bundle: DiscoveryBundle): Finding {
  const { scripts, stylesheets } = bundle.auditedPage.structure.renderBlocking;

  return makeFinding(
    'discovery',
    'render-blocking',
    'info',
    'Render-blocking resources',
    `${scripts} head script(s) without defer, async, or module; ${stylesheets} stylesheet(s) not limited to print`,
    'performance.render_blocking',
    { scripts, stylesheets },
  );
}

function responseHeadersFinding(bundle: DiscoveryBundle): Finding {
  const p = bundle.auditedPage;
  const missing = [
    p.contentEncoding ? null : 'content-encoding',
    p.cacheControl ? null : 'cache-control',
  ].filter((name): name is string => name !== null);
  const title = 'Compression and cache';
  const data = { missing, contentEncoding: p.contentEncoding, cacheControl: p.cacheControl };

  if (missing.length > 0) {
    return makeFinding(
      'discovery',
      'response-headers',
      'info',
      title,
      `missing ${missing.join(', ')}`,
      'http.compression_cache',
      data,
    );
  }

  return makeFinding(
    'discovery',
    'response-headers',
    'pass',
    title,
    'content-encoding and cache-control present',
    'http.compression_cache',
    data,
  );
}
