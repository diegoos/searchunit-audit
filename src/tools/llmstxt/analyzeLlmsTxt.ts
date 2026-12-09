import type { CheckData, CheckStatus } from '../types';
import { scoreToCheckStatus, statusWeightedScore } from '../types';
import type { LlmsSyntaxError, LlmsTxtLink, LlmsTxtSection, ParsedLlmsTxt } from './parseLlmsTxt';
import { hasMdExtension, isAbsoluteUrl } from './parseLlmsTxt';

interface LlmsTxtCheck {
  id: string;
  label: string;
  status: CheckStatus | 'info';
  detail: string;
  detailItems?: string[];
  syntaxErrors?: LlmsSyntaxError[];
  value?: string;
  code: string;
  data?: CheckData;
}

export interface LlmsTxtAnalysis {
  score: number;
  overallStatus: CheckStatus;
  checks: LlmsTxtCheck[];
  llmsFullChecks: LlmsTxtCheck[];
  hasLlmsFull: boolean;
  sections: LlmsTxtSection[];
  links: LlmsTxtLink[];
}

export interface AnalyzeLlmsTxtOptions {
  present: boolean;
  contentType?: string;
  /** Raw file body used for byte-size validation (full content, not parsed subset). */
  rawContent?: string;
  hasLlmsFull?: boolean;
  isCompanion?: boolean;
}

export interface AnalyzeLlmsTxtFullOptions {
  contentType?: string;
  rawContent?: string;
}

const MAX_SIZE_BYTES = 200 * 1024;
/** Cap of URL and syntax error lists in check data. */
const DATA_LIST_CAP = 50;

function isLikelyUtf8(content: string): boolean {
  return !content.includes('\uFFFD');
}

function mdConvention(sections: LlmsTxtSection[]): {
  status: CheckStatus;
  detail: string;
  data: CheckData;
} {
  const docs = sections.filter((s) => /doc/i.test(s.heading));
  const mdCount = docs.flatMap((s) => s.links).filter((l) => hasMdExtension(l.url)).length;
  const data = { docsSectionCount: docs.length, mdLinkCount: mdCount };

  if (docs.length === 0) {
    return { status: 'pass', detail: 'no_docs_section', data };
  }

  if (mdCount > 0) {
    return { status: 'pass', detail: `${mdCount} .md link(s)`, data };
  }

  return { status: 'warn', detail: 'no_md_links_in_docs', data };
}

function sizeDetail(empty: boolean, tooLarge: boolean, maxKb: number): string {
  if (empty) {
    return 'empty';
  }

  if (tooLarge) {
    return `>${maxKb}KB`;
  }

  return 'ok';
}

const LLMS_TXT_FORMAT_URL = 'https://llmstxt.org/#format';

function formatSyntaxDetail(errors: readonly LlmsSyntaxError[], total = errors.length): string {
  const groups = new Map<LlmsSyntaxError['code'], number[]>();

  for (const err of errors) {
    const lines = groups.get(err.code);

    if (lines) {
      lines.push(err.line);
    } else {
      groups.set(err.code, [err.line]);
    }
  }

  const body = [...groups]
    .map(([code, lines]) => {
      const loc = lines.length === 1 ? `line ${lines[0]}` : `lines ${lines.join(', ')}`;

      return `${loc}: ${code}`;
    })
    .join('; ');

  return total > errors.length ? `${total} errors; ${body}` : body;
}

function llmsCheck(
  prefix: string,
  id: string,
  status: LlmsTxtCheck['status'],
  detail: string,
  extra?: {
    detailItems?: string[];
    syntaxErrors?: LlmsSyntaxError[];
    value?: string;
    data?: CheckData;
  },
): LlmsTxtCheck {
  const name = `${prefix}${id}`;
  const family = prefix ? 'llms_full' : 'llms';

  return { id: name, label: name, status, detail, code: `${family}.${id}`, ...extra };
}

const COMPANION_SYNTAX_CODES = new Set(['content_before_h1', 'multiple_h1']);

/** Core text/encoding/title checks shared by both llms.txt and llms-full.txt. */
function headerChecks(
  prefix: string,
  parsed: ParsedLlmsTxt,
  contentType: string | undefined,
): LlmsTxtCheck[] {
  const isText =
    !contentType ||
    contentType.includes('text/') ||
    contentType.includes('markdown') ||
    contentType.includes('application/octet-stream');

  return [
    llmsCheck(prefix, 'content_type', isText ? 'pass' : 'warn', contentType ?? 'unknown', {
      data: { contentType: contentType ?? null, isText },
    }),
    llmsCheck(prefix, 'h1_title', parsed.h1 ? 'pass' : 'fail', parsed.h1 ?? 'missing', {
      data: { present: Boolean(parsed.h1), value: parsed.h1 },
    }),
  ];
}

/** Structure checks: content type, H1, summary, file lists, link format, optional section, .md convention. */
function structureChecks(
  prefix: string,
  parsed: ParsedLlmsTxt,
  contentType: string | undefined,
): LlmsTxtCheck[] {
  const sectionCount = parsed.sections.filter((s) => s.links.length > 0).length;
  const hasFileLists = sectionCount > 0;
  const badLinks = parsed.links.filter((l) => !isAbsoluteUrl(l.url));
  const hasOptional = parsed.sections.some((s) => s.isOptional);
  const md = mdConvention(parsed.sections);

  return [
    ...headerChecks(prefix, parsed, contentType),
    llmsCheck(
      prefix,
      'summary',
      parsed.summary ? 'pass' : 'warn',
      parsed.summary ? 'present' : 'missing',
      { data: { present: Boolean(parsed.summary) } },
    ),
    llmsCheck(
      prefix,
      'file_lists',
      hasFileLists ? 'pass' : 'warn',
      hasFileLists ? `${sectionCount} section(s)` : 'none',
      { data: { sectionsWithLinks: sectionCount, sectionCount: parsed.sections.length } },
    ),
    llmsCheck(
      prefix,
      'links_format',
      badLinks.length === 0 ? 'pass' : 'warn',
      badLinks.length === 0 ? 'all_absolute' : badLinks.map((l) => l.url).join('; '),
      {
        detailItems: badLinks.length > 0 ? badLinks.slice(0, 5).map((l) => l.url) : undefined,
        value: badLinks.length > 0 ? String(badLinks.length) : undefined,
        data: {
          linkCount: parsed.links.length,
          relativeCount: badLinks.length,
          relativeUrls: badLinks.slice(0, DATA_LIST_CAP).map((l) => l.url),
        },
      },
    ),
    llmsCheck(
      prefix,
      'optional_section',
      hasOptional ? 'pass' : 'warn',
      hasOptional ? 'present' : 'absent',
      { data: { present: hasOptional } },
    ),
    llmsCheck(prefix, 'md_convention', md.status, md.detail, { data: md.data }),
  ];
}

function sizeCheck(prefix: string, parsed: ParsedLlmsTxt, rawContent: string): LlmsTxtCheck {
  const byteSize = new TextEncoder().encode(rawContent).length;
  const empty =
    rawContent.trim().length === 0 || (!parsed.h1 && parsed.links.length === 0 && !parsed.summary);
  const tooLarge = byteSize > MAX_SIZE_BYTES;

  return llmsCheck(
    prefix,
    'size',
    empty || tooLarge ? 'warn' : 'pass',
    sizeDetail(empty, tooLarge, MAX_SIZE_BYTES / 1024),
    {
      value: String(byteSize),
      data: { bytes: byteSize, maxBytes: MAX_SIZE_BYTES, empty, tooLarge },
    },
  );
}

/** Syntax warnings for the first 8 errors, plus an info row when H2 lists hold non-list lines. */
function syntaxChecks(prefix: string, errors: readonly LlmsSyntaxError[]): LlmsTxtCheck[] {
  if (errors.length === 0) {
    return [];
  }

  const shown = errors.slice(0, 8);
  const checks = [
    llmsCheck(prefix, 'syntax', 'warn', formatSyntaxDetail(shown, errors.length), {
      syntaxErrors: shown,
      value: String(errors.length),
      data: {
        errorCount: errors.length,
        errors: errors.slice(0, DATA_LIST_CAP).map((err) => ({
          line: err.line,
          code: err.code,
          lineText: err.lineText,
          section: err.section ?? null,
        })),
      },
    }),
  ];

  if (shown.some((err) => err.code === 'non_list_in_section')) {
    checks.push(
      llmsCheck(
        prefix,
        'non_list_in_section',
        'info',
        `H2 file lists only allow - [name](url). ${LLMS_TXT_FORMAT_URL}`,
        { data: { formatUrl: LLMS_TXT_FORMAT_URL } },
      ),
    );
  }

  return checks;
}

function encodingChecks(prefix: string, parsed: ParsedLlmsTxt): LlmsTxtCheck[] {
  const text = [parsed.h1 ?? '', parsed.summary ?? '', ...parsed.details].join('\n');

  return isLikelyUtf8(text)
    ? []
    : [llmsCheck(prefix, 'encoding', 'warn', 'non_utf8', { data: { utf8: false } })];
}

/** Builds the full checklist for llms.txt or llms-full.txt (prefixed when companion). */
function buildChecks(parsed: ParsedLlmsTxt, options: AnalyzeLlmsTxtOptions): LlmsTxtCheck[] {
  const { present, contentType, isCompanion = false } = options;
  const prefix = isCompanion ? 'full_' : '';
  const presence = llmsCheck(
    prefix,
    'presence',
    present ? 'pass' : 'fail',
    present ? 'found' : 'not_found',
    { data: { present } },
  );

  if (!present) {
    return [presence];
  }

  // llms-full.txt holds expanded prose/code blocks, not the strict llms.txt link-list format.
  if (isCompanion) {
    const companionErrors = parsed.syntaxErrors.filter((err) =>
      COMPANION_SYNTAX_CODES.has(err.code),
    );

    return [
      presence,
      ...headerChecks(prefix, parsed, contentType),
      sizeCheck(prefix, parsed, options.rawContent ?? ''),
      ...syntaxChecks(prefix, companionErrors),
      ...encodingChecks(prefix, parsed),
    ];
  }

  return [
    presence,
    ...structureChecks(prefix, parsed, contentType),
    sizeCheck(prefix, parsed, options.rawContent ?? ''),
    ...syntaxChecks(prefix, parsed.syntaxErrors),
    ...encodingChecks(prefix, parsed),
  ];
}

/** Derives overall pass/warn/fail from presence, H1, and weighted score. */
function computeOverallStatus(checks: LlmsTxtCheck[], score: number): CheckStatus {
  const presence = checks.find((c) => c.id === 'presence' || c.id === 'full_presence');
  const h1 = checks.find((c) => c.id === 'h1_title' || c.id === 'full_h1_title');

  if (presence?.status === 'fail' || h1?.status === 'fail') {
    return 'fail';
  }

  return scoreToCheckStatus(score);
}

/** Runs llms.txt validation checks and computes score from parsed structure. */
export function analyzeLlmsTxt(
  parsed: ParsedLlmsTxt,
  options: AnalyzeLlmsTxtOptions,
): LlmsTxtAnalysis {
  const checks = buildChecks(parsed, options);
  const score = statusWeightedScore(checks);
  const overallStatus = computeOverallStatus(checks, score);

  return {
    score,
    overallStatus,
    checks,
    llmsFullChecks: [],
    hasLlmsFull: options.hasLlmsFull ?? false,
    sections: parsed.sections,
    links: parsed.links,
  };
}

/** Merges main and companion analyses when llms-full.txt is present. */
function mergeCompanionAnalysis(
  main: LlmsTxtAnalysis,
  fullAnalysis: LlmsTxtAnalysis,
): LlmsTxtAnalysis {
  const combinedScore = Math.round((main.score + fullAnalysis.score) / 2);

  return {
    ...main,
    hasLlmsFull: true,
    llmsFullChecks: fullAnalysis.checks,
    score: combinedScore,
    overallStatus: computeOverallStatus([...main.checks, ...fullAnalysis.checks], combinedScore),
  };
}

/** Analyzes llms.txt and optional llms-full.txt companion; averages scores when both exist. */
export function analyzeLlmsTxtPair(
  llmsParsed: ParsedLlmsTxt,
  llmsOptions: AnalyzeLlmsTxtOptions,
  fullParsed: ParsedLlmsTxt | null,
  fullPresent: boolean,
  fullOptions?: AnalyzeLlmsTxtFullOptions,
): LlmsTxtAnalysis {
  const main = analyzeLlmsTxt(llmsParsed, { ...llmsOptions, hasLlmsFull: fullPresent });

  if (!fullPresent || !fullParsed) {
    return main;
  }

  const fullAnalysis = analyzeLlmsTxt(fullParsed, {
    present: true,
    contentType: fullOptions?.contentType,
    rawContent: fullOptions?.rawContent,
    isCompanion: true,
  });

  return mergeCompanionAnalysis(main, fullAnalysis);
}

/** Returns analysis for a missing llms.txt (presence fail, no error UI). */
export function analyzeAbsentLlmsTxt(): LlmsTxtAnalysis {
  const empty: ParsedLlmsTxt = {
    h1: null,
    summary: null,
    details: [],
    sections: [],
    links: [],
    syntaxErrors: [],
    hasBom: false,
  };

  return analyzeLlmsTxt(empty, { present: false, hasLlmsFull: false });
}

/** Fetch failed: file presence unknown (not the same as HTTP 404). */
export function analyzeLlmsTxtFetchError(): LlmsTxtAnalysis {
  return {
    score: 50,
    overallStatus: 'warn',
    checks: [
      {
        id: 'presence',
        label: 'presence',
        status: 'warn',
        detail: 'fetch_error',
        code: 'llms.presence.fetch_error',
      },
    ],
    llmsFullChecks: [],
    hasLlmsFull: false,
    sections: [],
    links: [],
  };
}
