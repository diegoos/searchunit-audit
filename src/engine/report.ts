import type { DiscoveryBundle } from './discovery.ts';
import { skippedLighthouse, type LighthouseReport } from './lighthouse.ts';
import {
  computeAuditScores,
  scoreForKind,
  type AuditScores,
  type CriticalBlocker,
  type KindScore,
} from './scoring.ts';

import {
  BLOCKERS_BY_KIND,
  collectFindings,
  filterFindingsForKind,
  kindExtras,
  type KindReportKind,
} from './findings.ts';
import { cruxApiKeyAvailable } from '../lib/config.ts';
import { VERSION } from '../lib/help.ts';
import { googleProfileFromAuditedUrl, type GoogleProfileSummary } from '../lib/googleProfile.ts';
import type { DiscoveryResult, Finding, ReportKind } from './types.ts';

export type KindCommand = 'geo-check' | 'seo-check';

/** Kind score, blockers, and findings without repeating discovery. */
export interface KindReportBody {
  command: KindCommand;
  kind: KindReportKind;
  scores: AuditScores;
  blockers: CriticalBlocker[];
  findings: Finding[];
}

export interface AuditReport {
  ok: true;
  command: 'audit';
  /** Version of the CLI and its scoring methodology. Compare audits only at the same value. */
  cliVersion: string;
  url: string;
  fetchedAt: string;
  /** True when `CRUX_API_KEY` is set. The key value is never included. */
  cruxApiKeyAvailable: boolean;
  scores: AuditScores;
  kindScores: Record<ReportKind, KindScore>;
  blockers: CriticalBlocker[];
  findings: Finding[];
  seo: KindReportBody;
  geo: KindReportBody;
  googleProfile: GoogleProfileSummary;
  discovery: DiscoveryResult;
  lighthouse: LighthouseReport;
}

export interface KindReport extends KindReportBody {
  ok: true;
  cliVersion: string;
  url: string;
  fetchedAt: string;
  /** True when `CRUX_API_KEY` is set. The key value is never included. */
  cruxApiKeyAvailable: boolean;
  discovery: DiscoveryResult;
}

export const REPORT_KINDS: readonly ReportKind[] = ['overview', 'geo', 'seo'];

/**
 * Drops fetch-only fields so JSON reports do not embed the HTML body.
 */
export function discoveryForReport(bundle: DiscoveryBundle): DiscoveryResult {
  return {
    domain: bundle.domain,
    auditedUrl: bundle.auditedUrl,
    auditScope: bundle.auditScope,
    fetchedAt: bundle.fetchedAt,
    pageKind: bundle.pageKind,
    siteType: bundle.siteType,
    technicalUrls: bundle.technicalUrls,
    crux: bundle.crux,
    llmsTxt: {
      ...bundle.llmsTxt,
      content: null,
      full_content: null,
    },
    llms_txt_status: bundle.llms_txt_status,
    securityHeaders: bundle.securityHeaders,
    crawlerAccess: bundle.crawlerAccess,
    sitemap: bundle.sitemap,
    redirects: bundle.redirects,
    platform_signals: bundle.platform_signals,
    auditedPage: bundle.auditedPage,
    mobilePage: bundle.mobilePage,
    mobileFetchError: bundle.mobileFetchError,
    linkStatus: bundle.linkStatus,
    httpsReadiness: bundle.httpsReadiness,
    renderedPage: bundle.renderedPage,
    pagesSampled: bundle.pagesSampled,
  };
}

/** Kind reports drop the sitemap URL list and llms.txt links to keep the payload small. */
function discoveryForKindReport(bundle: DiscoveryBundle): DiscoveryResult {
  const discovery = discoveryForReport(bundle);

  return {
    ...discovery,
    sitemap: { ...discovery.sitemap, urls: [] },
    llmsTxt: { ...discovery.llmsTxt, links: [] },
  };
}

function scoresFromKind(full: AuditScores, kind: KindScore): AuditScores {
  return {
    overall: kind.value ?? 0,
    label: kind.label ?? 'Needs Attention',
    band: kind.band ?? 'needs_attention',
    confidence: full.confidence,
    evidence_quality: full.evidence_quality,
    breakdown: kind.breakdown,
  };
}

function scoreBundle(bundle: DiscoveryBundle): {
  blockers: CriticalBlocker[];
  scores: AuditScores;
  collected: Finding[];
} {
  const blockers: CriticalBlocker[] = [];
  const scores = computeAuditScores(bundle, blockers);

  return { blockers, scores, collected: collectFindings(bundle, blockers) };
}

function kindReportBody(input: {
  command: KindCommand;
  kind: KindReportKind;
  scores: AuditScores;
  kindScore: KindScore;
  collected: readonly Finding[];
  blockers: readonly CriticalBlocker[];
  extras: readonly Finding[];
}): KindReportBody {
  const { command, kind, scores, kindScore, collected, blockers, extras } = input;

  return {
    command,
    kind,
    scores: scoresFromKind(scores, kindScore),
    blockers: blockers.filter((blocker) => BLOCKERS_BY_KIND[kind].has(blocker.id)),
    findings: [...filterFindingsForKind(kind, collected), ...extras],
  };
}

/**
 * Scores discovery, lists every tool finding, and embeds seo-check / geo-check.
 */
export function buildAuditReport(bundle: DiscoveryBundle): AuditReport {
  const { blockers, scores, collected } = scoreBundle(bundle);
  const kindScores = Object.fromEntries(
    REPORT_KINDS.map((kind) => [kind, scoreForKind(kind, scores)]),
  ) as AuditReport['kindScores'];
  const seoExtras = kindExtras('seo', bundle);
  const geoExtras = kindExtras('geo', bundle);

  return {
    ok: true,
    command: 'audit',
    cliVersion: VERSION,
    url: bundle.auditedUrl,
    fetchedAt: bundle.fetchedAt,
    cruxApiKeyAvailable: cruxApiKeyAvailable(),
    scores,
    kindScores,
    blockers,
    findings: [...collected, ...seoExtras, ...geoExtras],
    seo: kindReportBody({
      command: 'seo-check',
      kind: 'seo',
      scores,
      kindScore: kindScores.seo,
      collected,
      blockers,
      extras: seoExtras,
    }),
    geo: kindReportBody({
      command: 'geo-check',
      kind: 'geo',
      scores,
      kindScore: kindScores.geo,
      collected,
      blockers,
      extras: geoExtras,
    }),
    googleProfile: googleProfileFromAuditedUrl(bundle.auditedUrl),
    discovery: discoveryForReport(bundle),
    lighthouse: skippedLighthouse(bundle.auditedUrl),
  };
}

/**
 * Same discovery as audit, with the kind score as the headline and findings
 * filtered (plus kind-only extras).
 */
export function buildKindReport(
  bundle: DiscoveryBundle,
  command: KindCommand,
  kind: KindReportKind,
): KindReport {
  const { blockers, scores, collected } = scoreBundle(bundle);
  const body = kindReportBody({
    command,
    kind,
    scores,
    kindScore: scoreForKind(kind, scores),
    collected,
    blockers,
    extras: kindExtras(kind, bundle),
  });

  return {
    ok: true,
    cliVersion: VERSION,
    url: bundle.auditedUrl,
    fetchedAt: bundle.fetchedAt,
    cruxApiKeyAvailable: cruxApiKeyAvailable(),
    ...body,
    discovery: discoveryForKindReport(bundle),
  };
}
