/**
 * GEO component scoring for local audits. Keep scores here; do not add them
 * in commands or render.
 */
import type { StructuredDataSummary } from './htmlParser.ts';
import type { CrawlerAccessStatus } from './robotsTxtParser.ts';
import { expectedSchemaTypes } from './pageClassification.ts';
import { isNoindexCombined, isPageIndexable } from './robotsDirective.ts';
import { hreflangIssues } from './hreflang.ts';
import { isLocalTarget, servedSecurely } from './localTarget.ts';
import {
  CITABILITY_IDEAL_MAX_WORDS,
  CITABILITY_IDEAL_MIN_WORDS,
  citabilityWordCount,
  type CitabilityBlockScore,
  type CitabilityDimensions,
  type CitabilityKind,
  type CitabilitySummary,
  type CitabilityText,
} from './citabilityBlocks.ts';
import { STATISTIC_SNIPPET_GLOBAL_RE, STATISTIC_SNIPPET_RE } from './parsers/contentSignals.ts';
import type {
  CruxUrlResult,
  DiscoveryResult,
  EvidenceType,
  ReportKind,
  ScoreBreakdownItem,
  ScoreComponentId,
  ScoreBand,
  ScoreConfidence,
  ScoreLabel,
} from './types.ts';

const COMPONENT_WEIGHT: Record<ScoreComponentId, number> = {
  ai_citability_visibility: 0.3125,
  content_quality: 0.25,
  technical_foundations: 0.1875,
  structured_data: 0.125,
  platform_optimization: 0.125,
};

const COMPONENT_LABEL: Record<ScoreComponentId, string> = {
  ai_citability_visibility: 'AI citability',
  content_quality: 'Content quality (E-E-A-T)',
  technical_foundations: 'Technical foundations',
  structured_data: 'Structured data',
  platform_optimization: 'Platform optimization',
};

const KIND_COMPONENTS: Record<ReportKind, ScoreComponentId[]> = {
  geo: ['ai_citability_visibility', 'platform_optimization'],
  seo: ['content_quality', 'technical_foundations', 'structured_data'],
  overview: [
    'ai_citability_visibility',
    'content_quality',
    'technical_foundations',
    'structured_data',
    'platform_optimization',
  ],
};

const CRAWLER_WEIGHT: Record<string, number> = {
  Googlebot: 1.2,
  Bingbot: 1.2,
  'OAI-SearchBot': 2,
  'ChatGPT-User': 2,
  ClaudeBot: 0.8,
  'Claude-SearchBot': 2,
  PerplexityBot: 2,
  GPTBot: 0.8,
  'Google-Extended': 0.8,
  'anthropic-ai': 0.8,
  CCBot: 0.7,
  Bytespider: 0.7,
  'Applebot-Extended': 0.8,
  Amazonbot: 0.8,
  'cohere-ai': 0.7,
};

export const LIVE_RETRIEVAL_BOTS = new Set([
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'PerplexityBot',
  'Googlebot',
  'Bingbot',
]);

export interface AuditScores {
  overall: number;
  label: ScoreLabel;
  band: ScoreBand;
  confidence: ScoreConfidence;
  evidence_quality: EvidenceType;
  breakdown: ScoreBreakdownItem[];
}

export interface KindScore {
  value: number | null;
  label: ScoreLabel | null;
  band: ScoreBand | null;
  breakdown: ScoreBreakdownItem[];
}

const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n)));

export function scoreLabel(score: number | null): ScoreLabel | null {
  if (score === null) {
    return null;
  }

  if (score >= 85) {
    return 'Excellent';
  }

  if (score >= 70) {
    return 'Good';
  }

  if (score >= 55) {
    return 'Moderate';
  }

  if (score >= 40) {
    return 'Below Average';
  }

  return 'Needs Attention';
}

const LABEL_BAND: Record<ScoreLabel, ScoreBand> = {
  Excellent: 'excellent',
  Good: 'good',
  Moderate: 'moderate',
  'Below Average': 'below_average',
  'Needs Attention': 'needs_attention',
};

/** Language-neutral band of a score, at the `scoreLabel` thresholds. */
export function scoreBand(score: number | null): ScoreBand | null {
  const label = scoreLabel(score);

  return label === null ? null : LABEL_BAND[label];
}

interface WeightedScorePart {
  value: number | null;
  weight: number;
}

function weightedAverage(parts: WeightedScorePart[]): number | null {
  const available = parts.filter((p) => p.value !== null);
  const weightSum = available.reduce((sum, p) => sum + p.weight, 0);

  if (weightSum === 0) {
    return null;
  }

  const total = available.reduce((sum, p) => sum + (p.value as number) * p.weight, 0);

  return total / weightSum;
}

/** Share of crawler access: allowed scores 100, anything closed scores 0 (a restricted path is closed). */
function crawlerBotScore(status: CrawlerAccessStatus): number {
  return status === 'allowed' ? 100 : 0;
}

/** Null when robots.txt gave no crawler rows, so the caller redistributes the weight. */
function scoreCrawlerAccess(discovery: DiscoveryResult): number | null {
  const entries = discovery.crawlerAccess.crawlers;

  if (entries.length === 0) {
    return null;
  }

  let totalWeight = 0;
  let earned = 0;

  for (const { bot, status } of entries) {
    const w = CRAWLER_WEIGHT[bot] ?? 1;

    if (w === 0) {
      continue;
    }

    totalWeight += w;
    earned += (crawlerBotScore(status) / 100) * w;
  }

  return clamp((earned / totalWeight) * 100);
}

/** Search crawlers whose robots.txt access the SEO score and findings read. */
export const SEARCH_BOTS = ['Googlebot', 'Bingbot'] as const;

/** True when robots.txt closes the audited path to Googlebot or Bingbot. */
function searchBotBlocked(discovery: DiscoveryResult): boolean {
  return discovery.crawlerAccess.crawlers.some(
    (c) => (SEARCH_BOTS as readonly string[]).includes(c.bot) && c.status !== 'allowed',
  );
}

/** Googlebot cannot fetch the audited path (`blocked` or `restricted`). */
function googlebotBlocked(discovery: DiscoveryResult): boolean {
  return discovery.crawlerAccess.crawlers.some(
    (c) => c.bot === 'Googlebot' && c.status !== 'allowed',
  );
}

function liveRetrievalFullyBlocked(discovery: DiscoveryResult): boolean {
  const live = discovery.crawlerAccess.crawlers.filter((c) => LIVE_RETRIEVAL_BOTS.has(c.bot));

  return live.length > 0 && live.every((c) => c.status !== 'allowed');
}

/** `direct` only when the audited URL has its own field data. */
export function coreWebVitalsEvidence(discovery: DiscoveryResult): EvidenceType {
  return readCoreWebVitals(discovery).evidence;
}

interface CwvReading {
  score: number | null;
  evidence: EvidenceType;
  poor: boolean;
}

const CORE_VITALS = [
  'largest_contentful_paint',
  'interaction_to_next_paint',
  'cumulative_layout_shift',
] as const;

const RATING_SCORE: Record<string, number> = {
  good: 100,
  needs_improvement: 60,
  poor: 20,
};

function isKnownRating(rating: string | undefined): rating is string {
  return Boolean(rating) && rating !== 'unknown';
}

function readCoreWebVitals(discovery: DiscoveryResult): CwvReading {
  const results = (discovery.crux.results ?? []) as CruxUrlResult[];
  const match = results.find((r) => r.url === discovery.auditedPage.url) ?? null;

  if (!match) {
    return { score: null, evidence: 'insufficient', poor: false };
  }

  const urlHasVital = CORE_VITALS.some((name) =>
    isKnownRating(match.url_data?.metrics[name]?.rating),
  );
  const record = urlHasVital ? match.url_data : match.origin_data;

  if (!record) {
    return { score: null, evidence: 'insufficient', poor: false };
  }

  const evidence: EvidenceType = urlHasVital ? 'direct' : 'proxy';
  const vitalRating = (name: (typeof CORE_VITALS)[number]): string | undefined =>
    record.metrics[name]?.rating;
  const ratings = CORE_VITALS.map((name) => vitalRating(name)).filter(isKnownRating);

  if (ratings.length === 0) {
    return { score: null, evidence: 'insufficient', poor: false };
  }

  // Origin data still feeds the score, but a site-wide record does not cap this page.

  // The methodology caps on poor LCP or INP only. A poor CLS still lowers the average.
  const poor =
    urlHasVital &&
    (vitalRating('largest_contentful_paint') === 'poor' ||
      vitalRating('interaction_to_next_paint') === 'poor');
  const avg = ratings.reduce((sum, r) => sum + (RATING_SCORE[r] ?? 50), 0) / ratings.length;

  return { score: avg, evidence, poor };
}

interface ComponentResult {
  score: number;
  evidence: EvidenceType;
}

/**
 * Deterministic critical blocker. Each id maps 1:1 to a cap enforced by the
 * component scorers below.
 */
type CriticalBlockerId =
  | 'noindex_or_error'
  | 'no_https'
  | 'poor_core_web_vitals'
  | 'csr_only_rendering'
  | 'oversized_html'
  | 'thin_content'
  | 'no_structured_data'
  | 'live_retrieval_blocked';

/** A critical blocker detected in the current audit, with its score cap. */
export interface CriticalBlocker {
  id: CriticalBlockerId;
  component: ScoreComponentId;
  cap: number;
}

function indexabilityScore(
  page: DiscoveryResult['auditedPage'],
  indexable: boolean,
  noindex: boolean,
): number {
  let indexability = 50;

  if (indexable && page.canonicalUrl) {
    indexability = 100;
  } else if (indexable) {
    indexability = 80;
  } else if (noindex) {
    indexability = 0;
  }

  if (page.hreflang.length > 0 && hreflangIssues(page).length === 0) {
    indexability = Math.min(100, indexability + 10);
  }

  return indexability;
}

/** Lowers `score` to the blocker's cap, recording the blocker when `collect` is given. */
function applyCap(score: number, blocker: CriticalBlocker, collect?: CriticalBlocker[]): number {
  collect?.push(blocker);

  return Math.min(score, blocker.cap);
}

function technicalBlocker(id: CriticalBlockerId, cap: number): CriticalBlocker {
  return { id, component: 'technical_foundations', cap };
}

function applyTechnicalCaps(
  score: number,
  discovery: DiscoveryResult,
  noindex: boolean,
  https: boolean,
  poorCwv: boolean,
  collect?: CriticalBlocker[],
): number {
  const p = discovery.auditedPage;
  let next = score;

  if (p.statusCode < 200 || p.statusCode >= 300 || noindex || googlebotBlocked(discovery)) {
    next = applyCap(next, technicalBlocker('noindex_or_error', 20), collect);
  }

  if (!https) {
    next = applyCap(next, technicalBlocker('no_https', 40), collect);
  }

  if (poorCwv) {
    next = applyCap(next, technicalBlocker('poor_core_web_vitals', 50), collect);
  }

  // AI crawlers (GPTBot, ClaudeBot, PerplexityBot) do not run JavaScript, so
  // a shell page stays capped even when a browser render would show content.

  if (p.jsRenderingRisk.isLikelyCsr) {
    next = applyCap(next, technicalBlocker('csr_only_rendering', 40), collect);
  }

  // Googlebot indexes the first 2 MiB of the response, headers included. criticalPastIndexLimit
  // is true only when that cut is over, so it is the gate.
  // https://www.debugbear.com/blog/googlebot-crawler-file-size-limit

  if (p.criticalPastIndexLimit) {
    next = applyCap(next, technicalBlocker('oversized_html', 60), collect);
  }

  return next;
}

/** Status, robots.txt, and sitemap points, minus 10 per redirect hop after the first (at most 20). */
export function crawlabilityScore(discovery: DiscoveryResult): number {
  const p = discovery.auditedPage;
  const redirectPenalty = Math.min(20, Math.max(0, discovery.redirects.chain_length - 1) * 10);

  return Math.max(
    0,
    (p.statusCode >= 200 && p.statusCode < 300 ? 40 : 0) +
      (p.robotsStatus === 'present' && !searchBotBlocked(discovery) ? 30 : 0) +
      (p.sitemapStatus === 'present' ? 30 : 0) -
      redirectPenalty,
  );
}

function scoreTechnical(discovery: DiscoveryResult, collect?: CriticalBlocker[]): ComponentResult {
  const p = discovery.auditedPage;
  const sh = discovery.securityHeaders;
  const noindex = isNoindexCombined(p.robotsDirective, sh.x_robots_tag, p.metaRobotsByBot);
  const indexable = isPageIndexable(
    p.statusCode,
    p.robotsDirective,
    sh.x_robots_tag,
    p.metaRobotsByBot,
  );
  const https = servedSecurely(p.url);
  const cwv = readCoreWebVitals(discovery);

  // Browsers ignore HSTS received over http: (RFC 6797 §8.1), so loopback does not count it.
  const headerChecks = isLocalTarget(p.url)
    ? [sh.csp, sh.x_frame, sh.x_content_type, sh.referrer_policy]
    : [sh.hsts, sh.csp, sh.x_frame, sh.x_content_type, sh.referrer_policy];
  const presentHeaders = headerChecks.filter(Boolean).length;
  const security = (https ? 60 : 0) + (presentHeaders * 40) / headerChecks.length;
  const mobile = p.viewport ? 100 : 20;

  const score =
    weightedAverage([
      { value: crawlabilityScore(discovery), weight: 0.25 },
      { value: cwv.score, weight: 0.25 },
      { value: indexabilityScore(p, indexable, noindex), weight: 0.2 },
      { value: Math.min(100, security), weight: 0.15 },
      { value: mobile, weight: 0.15 },
    ]) ?? 0;
  const capped = applyTechnicalCaps(score, discovery, noindex, https, cwv.poor, collect);

  // Without field CWV for the URL or its origin, the CWV weight moves to the other parts (risk estimate).

  return { score: capped, evidence: cwv.evidence === 'direct' ? 'direct' : 'mixed' };
}

/**
 * Freshness of `modified` measured against `fetchedAt` (the page fetch time
 * stored in the payload), not the wall clock, so a payload rescored later
 * gives the same number.
 */
function freshnessScore(modified: string | null, fetchedAt: string): number {
  if (!modified) {
    return 35;
  }

  const ts = Date.parse(modified);
  const now = Date.parse(fetchedAt);

  if (Number.isNaN(ts) || Number.isNaN(now)) {
    return 40;
  }

  const days = (now - ts) / (1000 * 60 * 60 * 24);

  if (days < 0) {
    return 35;
  }

  if (days <= 90) {
    return 100;
  }

  if (days <= 180) {
    return 80;
  }

  if (days <= 365) {
    return 60;
  }

  return 35;
}

function wordDepth(wordCount: number): number {
  if (wordCount >= 800) {
    return 100;
  }

  if (wordCount >= 300) {
    return 70;
  }

  if (wordCount >= 120) {
    return 40;
  }

  return 15;
}

/** Word count is the main part. Statistics in the page (original data) add 10. */
function contentDepth(wordCount: number, statisticCount: number): number {
  return Math.min(100, wordDepth(wordCount) + (statisticCount > 0 ? 10 : 0));
}

function editorialScore(page: DiscoveryResult['auditedPage']): number {
  const cs = page.contentSignals;
  let h1Score = 0;
  const { h1Count, h1ElementCount } = page.headings;

  if (h1Count === 1) {
    h1Score = 25;
  } else if (h1Count > 1) {
    h1Score = 10;
  } else if (h1ElementCount > 0 && h1Count === 0) {
    h1Score = 10;
  }

  let h2Score = 0;

  if (page.headings.h2Count >= 2) {
    h2Score = 25;
  } else if (page.headings.h2Count > 0) {
    h2Score = 15;
  }

  return (
    h1Score +
    h2Score +
    (cs.lists > 0 ? 20 : 0) +
    (cs.tables > 0 ? 15 : 0) +
    (cs.paragraphs >= 4 ? 15 : 0)
  );
}

function scoreContentQuality(
  discovery: DiscoveryResult,
  collect?: CriticalBlocker[],
): ComponentResult {
  const p = discovery.auditedPage;

  const { contact, privacy, terms } = p.trustPages;
  const eeat =
    (p.author.hasAuthor ? 20 : 0) +
    (p.dates.published ? 15 : 0) +
    (p.dates.modified ? 20 : 0) +
    (servedSecurely(p.url) ? 20 : 0) +
    (p.title && p.metaDescription ? 15 : 0) +
    (contact || privacy || terms ? 10 : 0);

  const depth = contentDepth(p.wordCount, p.contentSignals.statistic_snippet_count);
  const freshness = freshnessScore(p.dates.modified, discovery.fetchedAt);

  // Image alt is one third of editorial quality, which keeps the 0.15 weight.
  const imageAltScore =
    p.images.total === 0 ? 50 : clamp((p.images.withAlt / p.images.total) * 100);
  const editorial = (2 * editorialScore(p) + imageAltScore) / 3;

  let score =
    weightedAverage([
      { value: Math.min(100, eeat), weight: 0.4 },
      { value: depth, weight: 0.25 },
      { value: freshness, weight: 0.2 },
      { value: editorial, weight: 0.15 },
    ]) ?? 0;

  if (p.wordCount < 120) {
    score = applyCap(score, { id: 'thin_content', component: 'content_quality', cap: 35 }, collect);
  }

  return { score: clamp(score), evidence: 'direct' };
}

function scoreStructuredData(
  discovery: DiscoveryResult,
  collect?: CriticalBlocker[],
): ComponentResult {
  const p = discovery.auditedPage;
  const sd = p.structuredData;
  const formats = p.markupFormats;

  // No structured data caps this component at 25 (minimum readiness), not 15.
  // Microdata or RDFa without JSON-LD is still markup: it counts for coverage, not validation.

  if (sd.blocks.length === 0 && !formats.has_microdata && !formats.has_rdfa) {
    collect?.push({ id: 'no_structured_data', component: 'structured_data', cap: 25 });

    return { score: 25, evidence: 'direct' };
  }

  const typeSource =
    sd.blocks.length > 0 ? sd.types : [...formats.microdata_types, ...formats.rdfa_types];
  const typeList = typeSource.map((t) => t.toLowerCase());
  const expected = expectedSchemaTypes(discovery.siteType, discovery.pageKind);
  const matched = expected.filter((group) =>
    group.some((name) => typeList.some((t) => t.includes(name.toLowerCase()))),
  );
  const coverage = expected.length === 0 ? null : clamp((matched.length / expected.length) * 100);

  const validation =
    sd.blocks.length === 0
      ? null
      : clamp(
          (sd.blocks.filter((b) => b.hasRequiredProps).length / sd.blocks.length) * 100 -
            sd.parse_errors * 15,
        );

  const score =
    weightedAverage([
      { value: coverage, weight: 0.3 },
      { value: validation, weight: 0.3 },
      { value: entityGraphScore(sd), weight: 0.25 },
      { value: geoReadinessScore(p, sd), weight: 0.15 },
    ]) ?? 25;

  return { score: clamp(score), evidence: 'direct' };
}

function hasSameAsLinks(sd: StructuredDataSummary): boolean {
  return sd.blocks.some((b) => b.sameAs.length > 0);
}

function entityGraphScore(sd: StructuredDataSummary): number {
  if (sd.hasGraph) {
    const { total, resolved } = sd.idReferences;

    return total === 0 ? 90 : 60 + Math.round((30 * resolved) / total);
  }

  return hasSameAsLinks(sd) ? 70 : 35;
}

/** GEO-relevant structured data: speakable, then sameAs on an Organization, then sameAs or an author. */
function geoReadinessScore(
  page: DiscoveryResult['auditedPage'],
  sd: StructuredDataSummary,
): number {
  if (page.hasSpeakable) {
    return 100;
  }

  if (hasSameAsLinks(sd) && sd.blocks.some((b) => b.type?.toLowerCase().includes('organization'))) {
    return 95;
  }

  return hasSameAsLinks(sd) || page.author.hasAuthor ? 65 : 25;
}

const CITABILITY_WEIGHTS = {
  answer_block: 0.25,
  self_containment: 0.2,
  structure: 0.2,
  statistical_density: 0.2,
  uniqueness: 0.15,
} as const;

function hasCitabilityDefinition(text: string): boolean {
  return /^(what is|o que é|refers to|é um|é uma|means |significa )/i.test(text.trim());
}

function hasCitabilityStats(text: string): boolean {
  return STATISTIC_SNIPPET_RE.test(text);
}

function countCitabilitySignals(text: string): number {
  return text.match(STATISTIC_SNIPPET_GLOBAL_RE)?.length ?? 0;
}

/**
 * Sentences end at `.`, `!` or `?` followed by whitespace or the end of the block.
 * A period after a common abbreviation (`e.g.`, `Dr.`) does not end one.
 */
const SENTENCE_END = /(?<!\b(?:e\.g|i\.e|vs|dr|mr|sr|sra))[.!?]+(?=\s|$)/i;

/** The sentences of a citability text. Every citability dimension counts with this splitter. */
function citabilitySentences(text: string): string[] {
  return text
    .trim()
    .split(SENTENCE_END)
    .filter((part) => part.trim().length > 0);
}

function scoreCitabilityAnswer(text: string, words: number): number {
  let score = 20;

  if (hasCitabilityDefinition(text)) {
    score += 35;
  }

  if (words >= 30 && words <= 220) {
    score += 25;
  }

  const sentences = citabilitySentences(text).length;

  if (SENTENCE_END.test(text) && sentences >= 1 && sentences <= 3) {
    score += 10;
  }

  if (/\?/.test(text.slice(0, 80))) {
    score += 10;
  }

  return Math.min(100, score);
}

function scoreCitabilitySelf(text: string, words: number): number {
  let score = 15;

  if (words >= 40) {
    score += 25;
  }

  if (!/\b(it|this|they|ele|ela|isso|aquilo)\b/i.test(text.slice(0, 50))) {
    score += 25;
  }

  if (/(?<!\p{L})(is|are|é|são|means|refers)(?!\p{L})/iu.test(text)) {
    score += 15;
  }

  if (citabilitySentences(text).filter((s) => s.trim().length > 10).length >= 2) {
    score += 20;
  }

  return Math.min(100, score);
}

function scoreCitabilityStructure(text: string, words: number, kind: CitabilityKind): number {
  let score = 20;

  if (kind === 'list') {
    score += 25;
  }

  if (words >= 80 && words <= 220) {
    score += 15;
  }

  if (/\*\*[^*]+\*\*|__[^_]+__/.test(text)) {
    score += 10;
  }

  if (citabilitySentences(text).filter((s) => s.trim().length > 8).length >= 3) {
    score += 10;
  }

  return Math.min(100, score);
}

function scoreCitabilityStats(text: string): number {
  const count = countCitabilitySignals(text);

  if (count === 0) {
    return 15;
  }

  if (count === 1) {
    return 45;
  }

  if (count === 2) {
    return 65;
  }

  return Math.min(100, 70 + count * 8);
}

function scoreCitabilityUniqueness(text: string): number {
  let score = 25;

  if (/(?<!\p{L})(we|our|nós|nossa|estudo|research|proprietary|exclusive)(?!\p{L})/iu.test(text)) {
    score += 25;
  }

  if (/\b(case study|estudo de caso|according to our|segundo nossa)\b/i.test(text)) {
    score += 20;
  }

  if (hasCitabilityStats(text) && text.length > 120) {
    score += 15;
  }

  if (!/\b(click here|saiba mais|read more|lorem ipsum)\b/i.test(text)) {
    score += 10;
  }

  return Math.min(100, score);
}

const CITABILITY_TEXT_CAP = 1500;
const CITABILITY_PREVIEW_CAP = 120;

function scoreCitabilityDimensions(
  text: string,
  words: number,
  kind: CitabilityKind,
): CitabilityDimensions {
  return {
    answer_block: scoreCitabilityAnswer(text, words),
    self_containment: scoreCitabilitySelf(text, words),
    structure: scoreCitabilityStructure(text, words, kind),
    statistical_density: scoreCitabilityStats(text),
    uniqueness: scoreCitabilityUniqueness(text),
  };
}

/** Ready above 70, unlikely below 30 (the citability rubric). */
export function citationFlags(score: number): {
  citation_ready: boolean;
  citation_unlikely: boolean;
} {
  return { citation_ready: score > 70, citation_unlikely: score < 30 };
}

/** Weighted block score, rounded to an integer. */
function citabilityTotal(dimensions: CitabilityDimensions): number {
  return Math.round(
    dimensions.answer_block * CITABILITY_WEIGHTS.answer_block +
      dimensions.self_containment * CITABILITY_WEIGHTS.self_containment +
      dimensions.structure * CITABILITY_WEIGHTS.structure +
      dimensions.statistical_density * CITABILITY_WEIGHTS.statistical_density +
      dimensions.uniqueness * CITABILITY_WEIGHTS.uniqueness,
  );
}

function scoreCitabilityBlock(candidate: CitabilityText, textCap: number): CitabilityBlockScore {
  const { text, kind } = candidate;
  const words = citabilityWordCount(text);
  // Regex checks read composed text, so "é" written as e plus a combining accent still matches.
  const dimensions = scoreCitabilityDimensions(text.normalize('NFC'), words, kind);
  const score = citabilityTotal(dimensions);

  return {
    text: Number.isFinite(textCap) ? text.slice(0, textCap) : text,
    text_preview: text.slice(0, CITABILITY_PREVIEW_CAP),
    word_count: words,
    score,
    dimensions,
    in_ideal_word_range: words >= CITABILITY_IDEAL_MIN_WORDS && words <= CITABILITY_IDEAL_MAX_WORDS,
    ...citationFlags(score),
  };
}

/** Five-dimension citability scores (GEO). Parser only supplies candidate texts. */
export function scoreCitabilityTexts(
  texts: CitabilityText[],
  textCap = CITABILITY_TEXT_CAP,
): CitabilitySummary {
  const blocks: CitabilityBlockScore[] = texts.map((c) => scoreCitabilityBlock(c, textCap));
  const scored = blocks.filter((b) => b.word_count >= 25);
  const ranked = scored.toSorted((a, b) => b.score - a.score);
  const page_score =
    scored.length === 0 ? 20 : Math.round(scored.reduce((s, b) => s + b.score, 0) / scored.length);
  const kept = ranked.slice(0, 12);
  const weakBlocks = ranked
    .slice(12)
    .slice(-12)
    .toSorted((a, b) => a.score - b.score);

  return {
    blocks: kept,
    weakBlocks,
    blocksTruncated: ranked.length > kept.length + weakBlocks.length,
    opening: null,
    page_score,
    citation_ready_blocks: scored.filter((b) => b.citation_ready).length,
    citation_unlikely_blocks: scored.filter((b) => b.citation_unlikely).length,
    ideal_range_blocks: scored.filter((b) => b.in_ideal_word_range).length,
  };
}

/** Text citability (70%) and weighted AI crawler access (30%) of the audited page. */
function scoreAiCitability(
  discovery: DiscoveryResult,
  collect?: CriticalBlocker[],
): ComponentResult {
  let score =
    weightedAverage([
      { value: discovery.auditedPage.citability.page_score, weight: 0.7 },
      { value: scoreCrawlerAccess(discovery), weight: 0.3 },
    ]) ?? 0;

  if (liveRetrievalFullyBlocked(discovery)) {
    score = applyCap(
      score,
      { id: 'live_retrieval_blocked', component: 'ai_citability_visibility', cap: 30 },
      collect,
    );
  }

  return { score: clamp(score), evidence: 'inferred' };
}

function answerFormatScore(discovery: DiscoveryResult): number {
  const signals = discovery.platform_signals;
  const content = discovery.auditedPage.contentSignals;

  return (
    (signals.question_heading_count > 0 ? 30 : 0) +
    (signals.faq_pattern ? 30 : 0) +
    (signals.table_count > 0 || signals.list_count > 0 ? 20 : 0) +
    (content.hasDefinitionPattern ? 20 : 0)
  );
}

/** Author and visible dates. `sameAs` is brand evidence, so it stays in structured data. */
function entitySignalScore(discovery: DiscoveryResult): number {
  return (
    (discovery.platform_signals.has_author ? 50 : 0) +
    (discovery.platform_signals.visible_dates ? 50 : 0)
  );
}

/**
 * How well AI platforms can reuse the page: answer formats and entity signals.
 * Crawler access lives in AI citability and llms.txt stays a finding, so
 * neither counts twice. Heuristic, so the evidence is `inferred`.
 */
function scorePlatform(discovery: DiscoveryResult): ComponentResult {
  const score = (answerFormatScore(discovery) * 0.25 + entitySignalScore(discovery) * 0.2) / 0.45;

  return { score: clamp(score), evidence: 'inferred' };
}

export function computeAuditScores(
  discovery: DiscoveryResult,
  collect?: CriticalBlocker[],
): AuditScores {
  const blockers = collect ?? [];
  const technical = scoreTechnical(discovery, blockers);
  const content = scoreContentQuality(discovery, blockers);
  const citability = scoreAiCitability(discovery, blockers);
  const structured = scoreStructuredData(discovery, blockers);

  const raw: Record<ScoreComponentId, ComponentResult> = {
    ai_citability_visibility: citability,
    content_quality: content,
    technical_foundations: technical,
    structured_data: structured,
    platform_optimization: scorePlatform(discovery),
  };
  const breakdown = scoreBreakdown(raw);
  const overallRaw = weightedAverage(breakdown.map((b) => ({ value: b.score, weight: b.weight })));
  const overall = overallRaw === null ? 0 : clamp(overallRaw);

  return {
    overall,
    label: scoreLabel(overall) ?? 'Needs Attention',
    band: scoreBand(overall) ?? 'needs_attention',
    confidence: scoreConfidence(breakdown, discovery),
    evidence_quality: evidenceQualityOf(breakdown),
    breakdown,
  };
}

function scoreBreakdown(raw: Record<ScoreComponentId, ComponentResult>): ScoreBreakdownItem[] {
  return (Object.keys(COMPONENT_WEIGHT) as ScoreComponentId[]).map((component) => {
    const weight = COMPONENT_WEIGHT[component];
    const score = clamp(raw[component].score);

    return {
      component,
      display_name: COMPONENT_LABEL[component],
      score,
      weight,
      weighted: Math.round(score * weight),
      evidence_type: raw[component].evidence,
    };
  });
}

/** `mixed` when any scored component has direct or mixed evidence, else `inferred`. */
function evidenceQualityOf(breakdown: ScoreBreakdownItem[]): EvidenceType {
  const evidences = breakdown.filter((b) => b.score !== null).map((b) => b.evidence_type);

  return evidences.some((e) => e === 'direct' || e === 'mixed') ? 'mixed' : 'inferred';
}

const MIN_CITABILITY_BLOCKS = 10;

const EVIDENCE_QUALITY_SCORE: Record<EvidenceType, number> = {
  direct: 100,
  mixed: 75,
  proxy: 60,
  lab: 50,
  inferred: 40,
  insufficient: 0,
};

/** Confidence formula, 0-100: sample coverage 40%, data freshness 30%, evidence quality 30%. It never changes a score. */
export function confidenceValue(
  breakdown: ScoreBreakdownItem[],
  discovery: DiscoveryResult,
): number {
  const measured = breakdown.filter((b) => b.score !== null);
  // Under 10 useful citability blocks, citability counts as half a sample (methodology rule).
  const { blocks, weakBlocks } = discovery.auditedPage.citability;
  const smallCitabilitySample = blocks.length + weakBlocks.length < MIN_CITABILITY_BLOCKS ? 0.5 : 0;
  const sampleCoverage = ((measured.length - smallCitabilitySample) / breakdown.length) * 100;
  const dataFreshness = readCoreWebVitals(discovery).score === null ? 50 : 100;
  const evidenceQuality =
    measured.length === 0
      ? 0
      : measured.reduce((sum, b) => sum + EVIDENCE_QUALITY_SCORE[b.evidence_type], 0) /
        measured.length;

  return sampleCoverage * 0.4 + dataFreshness * 0.3 + evidenceQuality * 0.3;
}

export function scoreConfidence(
  breakdown: ScoreBreakdownItem[],
  discovery: DiscoveryResult,
): ScoreConfidence {
  const confidence = Math.round(confidenceValue(breakdown, discovery));

  if (confidence >= 80) {
    return 'high';
  }

  return confidence >= 60 ? 'medium' : 'low';
}

export function scoreForKind(kind: ReportKind, scores: AuditScores): KindScore {
  const ids = new Set(KIND_COMPONENTS[kind]);
  const breakdown = scores.breakdown.filter((b) => ids.has(b.component));
  const value = weightedAverage(breakdown.map((b) => ({ value: b.score, weight: b.weight })));
  const rounded = value === null ? null : clamp(value);

  return { value: rounded, label: scoreLabel(rounded), band: scoreBand(rounded), breakdown };
}
