import type { Check, CheckData, CheckStatus } from '../types';
import { scoreToCheckStatus, statusWeightedScore } from '../types';
import type { MetaTags } from './parseMeta';
import { hasNoindexDirective, isIndexerBot } from './robotsTokens';
import { pageKey } from '../../lib/url';

export interface MetaAnalysis {
  score: number;
  overallStatus: CheckStatus;
  checks: Check[];
  tags: MetaTags;
}

/** Maps string length to pass/warn/fail against ideal and tolerance ranges. */
function charRange(
  value: string | undefined,
  min: number,
  max: number,
  warnMin: number,
  warnMax: number,
): CheckStatus {
  if (!value) {
    return 'fail';
  }

  const len = value.length;

  if (len >= min && len <= max) {
    return 'pass';
  }

  if (len >= warnMin && len <= warnMax) {
    return 'warn';
  }

  return 'fail';
}

const ELLIPSIS = /(?:\.\.\.|…)\s*$/u;

/** A title or description the page cut short, ending in `...` or `…`. */
function isTruncated(value: string | undefined): boolean {
  return value !== undefined && ELLIPSIS.test(value.trim());
}

/** Length. The ideal band is named only when the value is outside it. */
function lengthDetail(value: string | undefined, min: number, max: number): string {
  if (!value) {
    return 'missing';
  }

  const len = value.length;

  if (len >= min && len <= max) {
    return `${len} chars`;
  }

  return `${len} chars (ideal ${min}–${max})`;
}

/** A truncated value is at best a warn. A length failure keeps its code. */
function withTruncation(check: Check, value: string | undefined): Check {
  if (!isTruncated(value)) {
    return check;
  }

  const data = { ...check.data, truncated: true };

  if (check.status === 'fail') {
    return { ...check, detail: `${check.detail}, truncated`, data };
  }

  const namesLength = check.detail.includes('chars');

  return {
    ...check,
    status: 'warn',
    detail: namesLength ? `${check.detail}, truncated` : 'truncated',
    code: namesLength ? check.code : `${check.code ?? `meta.${check.id}`}.truncated`,
    data,
  };
}

function tagCheck(
  id: string,
  status: CheckStatus,
  detail: string,
  value: string | undefined,
  extra: { code?: string; data?: CheckData } = {},
): Check {
  return {
    id,
    label: id,
    status,
    detail,
    value,
    code: extra.code ?? `meta.${id}`,
    data: extra.data ?? { present: Boolean(value), value: value ?? null },
  };
}

/** Passes when the tag has a value; otherwise reports `missingStatus`. */
function presenceCheck(id: string, value: string | undefined, missingStatus: CheckStatus): Check {
  return tagCheck(id, value ? 'pass' : missingStatus, value ?? 'missing', value);
}

interface LengthLimits {
  /** Pass range. */
  min: number;
  max: number;
  /** Warn range. Outside it the length fails. */
  warnMin: number;
  warnMax: number;
  /** Range the detail names as ideal. */
  idealMin: number;
  idealMax: number;
}

const TITLE_LIMITS: LengthLimits = {
  min: 50,
  max: 60,
  warnMin: 10,
  warnMax: 70,
  idealMin: 50,
  idealMax: 60,
};

const DESCRIPTION_LIMITS: LengthLimits = {
  min: 120,
  max: 160,
  warnMin: 1,
  warnMax: Number.POSITIVE_INFINITY,
  idealMin: 150,
  idealMax: 155,
};

/** Length check: `meta.<id>.missing` without a value, else `meta.<id>.length` with the limits. */
function lengthCheck(
  id: string,
  value: string | undefined,
  raw: string | undefined,
  limits: LengthLimits,
): Check {
  const { min, max, warnMin, warnMax, idealMin, idealMax } = limits;

  const status = charRange(value, min, max, warnMin, warnMax);
  const detail =
    status === 'pass' && value ? `${value.length} chars` : lengthDetail(value, idealMin, idealMax);

  return withTruncation(
    tagCheck(id, status, detail, raw, {
      code: value ? `meta.${id}.length` : `meta.${id}.missing`,
      data: {
        value: value ?? null,
        length: value?.length ?? 0,
        passMin: min,
        passMax: max,
        warnMin,
        warnMax: Number.isFinite(warnMax) ? warnMax : null,
        idealMin,
        idealMax,
      },
    }),
    value,
  );
}

/** Twitter tag that falls back to its Open Graph twin when the Twitter tag is absent. */
function fallbackCheck(
  id: string,
  value: string | undefined,
  fallback: string | undefined,
  fallbackName: string,
): Check {
  const status: CheckStatus = value || fallback ? 'pass' : 'warn';
  const detail = value ?? (fallback ? `falls back to ${fallbackName}` : 'missing');

  return tagCheck(id, status, detail, value ?? fallback, {
    data: {
      present: Boolean(value),
      value: value ?? null,
      fallbackTag: fallbackName,
      fallbackUsed: !value && Boolean(fallback),
    },
  });
}

/**
 * Canonical vs the fetched page: missing is fail; another page (different
 * `pageKey`), another host, or an `http:` canonical on an `https:` page is warn.
 */
function canonicalCheck(canonical: string | undefined, pageUrl: string): Check {
  const base = { id: 'canonical', label: 'canonical', value: canonical };
  const result = (status: CheckStatus, condition: string | null, detail: string, url?: string) => ({
    ...base,
    status,
    detail,
    code: condition ? `meta.canonical.${condition}` : 'meta.canonical',
    data: { value: canonical ?? null, url: url ?? null, pageUrl },
  });

  if (!canonical) {
    return result('fail', 'missing', 'missing');
  }

  let canonUrl: URL;

  try {
    canonUrl = new URL(canonical, pageUrl);
  } catch {
    return result('warn', 'invalid', `invalid: ${canonical}`);
  }

  const page = new URL(pageUrl);

  if (canonUrl.hostname !== page.hostname) {
    return result('warn', 'other_host', `other host: ${canonUrl.href}`, canonUrl.href);
  }

  if (page.protocol === 'https:' && canonUrl.protocol === 'http:') {
    return result(
      'warn',
      'http_on_https',
      `http canonical on https page: ${canonUrl.href}`,
      canonUrl.href,
    );
  }

  if (pageKey(canonUrl.href) !== pageKey(page.href)) {
    return result('warn', 'other_page', `points to another page: ${canonUrl.href}`, canonUrl.href);
  }

  return result('pass', null, canonical, canonUrl.href);
}

/** `og:url` should name the canonical page (or the fetched page when no canonical). */
function ogUrlCheck(tags: MetaTags, pageUrl: string): Check {
  const base = { id: 'og_url', label: 'og_url', value: tags.ogUrl };
  const result = (
    status: CheckStatus,
    condition: string | null,
    detail: string,
    target?: string,
  ) => ({
    ...base,
    status,
    detail,
    code: condition ? `meta.og_url.${condition}` : 'meta.og_url',
    data: { value: tags.ogUrl ?? null, target: target ?? null },
  });

  if (!tags.ogUrl) {
    return result('warn', 'missing', 'missing');
  }

  let target = pageUrl;
  let og: string | null = null;

  try {
    target = tags.canonical ? new URL(tags.canonical, pageUrl).href : pageUrl;
    og = new URL(tags.ogUrl, pageUrl).href;
  } catch {
    return result('warn', 'invalid', `invalid: ${tags.ogUrl}`);
  }

  if (pageKey(og) !== pageKey(target)) {
    return result('warn', 'differs', `differs from canonical: ${og}`, target);
  }

  return result('pass', null, tags.ogUrl, target);
}

/** Viewport passes only with `width=device-width`; any other viewport is a warn. */
function viewportCheck(viewport: string | undefined): Check {
  const data = {
    present: Boolean(viewport),
    value: viewport ?? null,
    deviceWidth: Boolean(viewport?.includes('width=device-width')),
  };

  if (data.deviceWidth) {
    return tagCheck('viewport', 'pass', viewport!, viewport, { data });
  }

  return tagCheck('viewport', viewport ? 'warn' : 'fail', viewport ?? 'missing', viewport, {
    code: viewport ? 'meta.viewport.no_device_width' : 'meta.viewport.missing',
    data,
  });
}

/** Flags `noindex` / `none` in the page robots meta or in an indexer bot meta. */
function robotsMetaCheck(tags: MetaTags): Check {
  const botNoindex = Object.entries(tags.botRobots ?? {}).some(
    ([bot, content]) => isIndexerBot(bot) && hasNoindexDirective(content),
  );
  const hasNoindex = hasNoindexDirective(tags.robotsMeta) || botNoindex;
  const detail = tags.robotsMeta ?? (botNoindex ? 'bot noindex' : 'index, follow (default)');

  return tagCheck('robots_meta', hasNoindex ? 'fail' : 'pass', detail, tags.robotsMeta, {
    code: hasNoindex ? 'meta.robots_meta.noindex' : 'meta.robots_meta',
    data: { value: tags.robotsMeta ?? null, noindex: hasNoindex, botNoindex },
  });
}

function headChecks(tags: MetaTags, pageUrl: string): Check[] {
  const description = tags.description?.trim() || undefined;

  return [
    lengthCheck('title', tags.title, tags.title, TITLE_LIMITS),
    lengthCheck('description', description, tags.description, DESCRIPTION_LIMITS),
    canonicalCheck(tags.canonical, pageUrl),
    viewportCheck(tags.viewport),
    presenceCheck('lang', tags.lang, 'warn'),
  ];
}

function openGraphChecks(tags: MetaTags, pageUrl: string): Check[] {
  return [
    withTruncation(presenceCheck('og_title', tags.ogTitle, 'fail'), tags.ogTitle),
    withTruncation(presenceCheck('og_description', tags.ogDescription, 'fail'), tags.ogDescription),
    presenceCheck('og_image', tags.ogImage, 'warn'),
    ogUrlCheck(tags, pageUrl),
    presenceCheck('og_type', tags.ogType, 'warn'),
  ];
}

function twitterChecks(tags: MetaTags): Check[] {
  return [
    presenceCheck('twitter_card', tags.twitterCard, 'warn'),
    withTruncation(
      fallbackCheck('twitter_title', tags.twitterTitle, tags.ogTitle, 'og:title'),
      tags.twitterTitle ?? tags.ogTitle,
    ),
    withTruncation(
      fallbackCheck(
        'twitter_description',
        tags.twitterDescription,
        tags.ogDescription,
        'og:description',
      ),
      tags.twitterDescription ?? tags.ogDescription,
    ),
    fallbackCheck('twitter_image', tags.twitterImage, tags.ogImage, 'og:image'),
  ];
}

/** Scores meta tag presence and length against SEO best-practice thresholds. */
export function analyzeMeta(tags: MetaTags, pageUrl: string): MetaAnalysis {
  const checks: Check[] = [
    ...headChecks(tags, pageUrl),
    robotsMetaCheck(tags),
    ...openGraphChecks(tags, pageUrl),
    ...twitterChecks(tags),
  ];
  const score = statusWeightedScore(checks);
  const overallStatus = scoreToCheckStatus(score);

  return { score, overallStatus, checks, tags };
}
