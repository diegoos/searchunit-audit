import type { Check, CheckStatus } from '../types';
import { STATUS_WEIGHT, scoreToCheckStatus } from '../types';
import type { ParsedRobots, RobotsGroup, RobotsSyntaxError } from './parseRobots';
import { AI_CRAWLERS } from './aiCrawlers';
import type { AICrawler } from './aiCrawlers';
import { resolveRobotsAccess, type RobotsAccess } from '../../lib/robotsAccess';

interface CrawlerResult extends AICrawler {
  allowed: boolean;
  access: RobotsAccess;
}

export interface RobotsAnalysis {
  /** False when the origin returned HTTP 404 for `/robots.txt`. */
  present: boolean;
  score: number;
  overallStatus: CheckStatus;
  checks: Check[];
  crawlers: CrawlerResult[];
  sitemaps: string[];
}

/** Collects groups for `agent` (all blocks), else all `*` groups. */
function groupsForAgent(groups: RobotsGroup[], agent: string): RobotsGroup[] {
  const lower = agent.toLowerCase();
  const specific = groups.filter((g) => g.userAgents.some((ua) => ua.toLowerCase() === lower));

  if (specific.length > 0) {
    return specific;
  }

  return groups.filter((g) => g.userAgents.some((ua) => ua === '*'));
}

/** Longest-match access for `path` (merged specific groups, else `*`). */
function agentAccess(groups: RobotsGroup[], agent: string, path: string): RobotsAccess {
  const matched = groupsForAgent(groups, agent);

  if (matched.length === 0) {
    return 'allowed';
  }

  const allow = matched.flatMap((g) => g.allow);
  const disallow = matched.flatMap((g) => g.disallow);

  return resolveRobotsAccess(allow, disallow, path);
}

const SYNTAX_DETAIL_CAP = 3;
const SYNTAX_DATA_CAP = 50;
const HIGH_CRAWL_DELAY = 10;

function syntaxErrorText(error: RobotsSyntaxError): string {
  if (error.code === 'missing_colon') {
    return `Line ${error.line}: missing colon — "${error.lineText}"`;
  }

  if (error.code === 'unknown_directive') {
    return `Line ${error.line}: unknown directive "${error.directive}"`;
  }

  return `Line ${error.line}: directive "${error.directive}" without User-agent block`;
}

/** `robots.syntax.<code>` when every error shares one code, `robots.syntax.mixed` otherwise. */
function syntaxCode(errors: readonly RobotsSyntaxError[]): string {
  const codes = new Set(errors.map((error) => error.code));

  if (codes.size === 0) {
    return 'robots.syntax';
  }

  return codes.size === 1 ? `robots.syntax.${errors[0].code}` : 'robots.syntax.mixed';
}

function syntaxCheck(errors: readonly RobotsSyntaxError[]): Check {
  const hasErrors = errors.length > 0;

  return {
    id: 'syntax',
    label: 'syntax',
    status: hasErrors ? 'warn' : 'pass',
    detail: hasErrors
      ? errors.slice(0, SYNTAX_DETAIL_CAP).map(syntaxErrorText).join('; ')
      : 'valid',
    value: hasErrors ? String(errors.length) : undefined,
    code: syntaxCode(errors),
    data: {
      errorCount: errors.length,
      errors: errors.slice(0, SYNTAX_DATA_CAP).map((error) => ({ ...error })),
    },
  };
}

/** Mean status weight of the checks, scaled to 60 points. */
function checkBaseScore(checks: readonly Check[]): number {
  return (checks.reduce((sum, c) => sum + STATUS_WEIGHT[c.status], 0) / checks.length) * 60;
}

/** Scores robots.txt syntax, sitemap, crawl-delay, and AI crawler access. */
export function analyzeRobots(parsed: ParsedRobots, requestPath = '/'): RobotsAnalysis {
  const { groups, sitemaps, syntaxErrors, unsupported } = parsed;
  const checks: Check[] = [];

  checks.push(syntaxCheck(syntaxErrors));
  const unsupportedNames = [...new Set(unsupported)];

  checks.push({
    id: 'unsupported_fields',
    label: 'unsupported_fields',
    status: unsupportedNames.length > 0 ? 'warn' : 'pass',
    detail: unsupportedNames.length > 0 ? unsupportedNames.join(', ') : 'none',
    code: 'robots.unsupported_fields',
    data: { fields: unsupportedNames },
  });
  const hasDefault = groups.some((g) => g.userAgents.includes('*'));

  checks.push({
    id: 'default_rule',
    label: 'default_rule',
    status: hasDefault ? 'pass' : 'warn',
    detail: hasDefault ? 'present' : 'missing',
    code: 'robots.default_rule',
    data: { present: hasDefault },
  });
  checks.push({
    id: 'sitemap',
    label: 'sitemap',
    status: sitemaps.length > 0 ? 'pass' : 'warn',
    detail: sitemaps.length > 0 ? sitemaps[0] : 'missing',
    code: 'robots.sitemap',
    data: { sitemapCount: sitemaps.length, sitemaps },
  });
  const highDelay = groups.find(
    (g) => g.crawlDelay !== undefined && g.crawlDelay > HIGH_CRAWL_DELAY,
  );

  checks.push({
    id: 'crawl_delay',
    label: 'crawl_delay',
    status: highDelay ? 'warn' : 'pass',
    detail: highDelay ? `${highDelay.crawlDelay}s` : 'ok',
    value: highDelay ? String(highDelay.crawlDelay) : undefined,
    code: 'robots.crawl_delay',
    data: { crawlDelay: highDelay?.crawlDelay ?? null, maxSeconds: HIGH_CRAWL_DELAY },
  });
  const crawlers: CrawlerResult[] = AI_CRAWLERS.map((crawler) => {
    const access = agentAccess(groups, crawler.userAgent, requestPath);

    return { ...crawler, access, allowed: access === 'allowed' };
  });
  const baseScore = checkBaseScore(checks);

  const criticalCrawlers = crawlers.filter((c) => c.geoImpact === 'critical');
  const highCrawlers = crawlers.filter((c) => c.geoImpact === 'high');
  const criticalBlocked = criticalCrawlers.filter((c) => c.access === 'blocked').length;
  const highBlocked = highCrawlers.filter((c) => c.access === 'blocked').length;

  const crawlerScore = Math.max(0, 40 - criticalBlocked * 15 - highBlocked * 5);
  const score = Math.round(Math.min(100, baseScore + crawlerScore));

  const criticalAllBlocked = criticalCrawlers.every((c) => c.access === 'blocked');
  const overallStatus: CheckStatus = criticalAllBlocked ? 'fail' : scoreToCheckStatus(score);

  return { present: true, score, overallStatus, checks, crawlers, sitemaps };
}

/** Returns analysis when `/robots.txt` is missing (HTTP 404). Crawlers are implicitly allowed. */
export function analyzeAbsentRobots(): RobotsAnalysis {
  const base = analyzeRobots({ groups: [], sitemaps: [], syntaxErrors: [], unsupported: [] });
  const checks: RobotsAnalysis['checks'] = [
    {
      id: 'presence',
      label: 'presence',
      status: 'fail',
      detail: 'not_found',
      code: 'robots.presence.not_found',
    },
    ...base.checks,
  ];
  const score = Math.round(Math.min(100, checkBaseScore(checks) + 40));

  return {
    ...base,
    present: false,
    score,
    overallStatus: 'fail',
    checks,
  };
}

/** Fetch failed: crawler access unknown (not implicit allow-all). */
export function analyzeRobotsFetchError(): RobotsAnalysis {
  return {
    present: false,
    score: 50,
    overallStatus: 'warn',
    checks: [
      {
        id: 'presence',
        label: 'presence',
        status: 'warn',
        detail: 'fetch_error',
        code: 'robots.presence.fetch_error',
      },
    ],
    crawlers: [],
    sitemaps: [],
  };
}
