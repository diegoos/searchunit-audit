import { createHash } from 'node:crypto';

// Values shared by the audit scripts. workstreams.md defines them in the return schema.
// Keep this file the only copy. Report-language words live in the run label map (labels.mjs).
export const CHECK_RESULTS = new Set(['observed', 'not observed', 'insufficient']);

// Only these slugs may use `not applicable` (workstreams.md gbp-nap: the business is not local).
export const NOT_APPLICABLE_SLUGS = new Set(['gbp-nap']);
export const EVIDENCE = new Set(['direct', 'proxy', 'lab', 'mixed', 'inferred', 'insufficient']);
export const SEVERITIES = new Set(['critical', 'high', 'medium', 'low']);
// The confidence of a finding item (user-report.md): high, medium, or low.
export const CONFIDENCES = new Set(['high', 'medium', 'low']);

// Expected reading band by site type (SearchUnit scoring methodology). Context only.
export const SITE_TYPE_BANDS = {
  saas: [60, 80],
  ecommerce: [50, 70],
  publisher: [65, 85],
  'local-business': [40, 60],
  // Intake type only: the validator accepts it when the CLI siteType is Undefined.
  agency: [70, 90],
};
export const RECURRENCE_STATES = new Set(['new', 'recurring', 'worsened', 'improved', 'resolved']);
// A fix that is code, a header, server config, or schema needs a copy-pasteable example.
export const EXAMPLE_KINDS = new Set(['markup', 'header', 'config', 'schema']);
// A finding's level: its severity, or its status when the payload has no severity.
export const findingLevel = (finding) => finding.severity ?? finding.status;

// Loopback targets: localhost, *.localhost, 127.0.0.0/8, and ::1.
export function isLoopbackUrl(url) {
  let host;

  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return false;
  }

  return (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '::1' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)
  );
}

// The answer_block score of the opening and the opening text (workstreams.md citability-answer-block).
// The opening block is the scored block in `citability.blocks` or `weakBlocks` whose text starts with
// `citability.opening`. Returns null when the opening is not scored or no list kept its block.
export function openingAnswerBlock(cli) {
  const citability = cli?.discovery?.auditedPage?.citability ?? {};
  const squash = (text) =>
    String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  const opening = squash(citability.opening);

  if (opening === '') return null;

  const block = [...(citability.blocks ?? []), ...(citability.weakBlocks ?? [])].find((entry) =>
    squash(entry?.text).startsWith(opening),
  );
  const score = block?.dimensions?.answer_block;

  return typeof score === 'number' ? { score, opening } : null;
}

// The band of an answer_block score: `not observed` from 70, `observed` under 50, else null (judged).
export function answerBlockBand(score) {
  if (score >= 70) return 'not observed';
  if (score < 50) return 'observed';

  return null;
}

// Page kinds where the opening paragraph is the answer. `home` and `listing` judge section summaries.
export const OPENING_ANSWER_KINDS = new Set(['article', 'product', 'profile', 'Undefined']);

// Slugs the run files can decide without judgment: the CLI payloads and the Search Console files.
// prefill-checks.mjs writes a row only when its rule decides the slug. The validator compares a Checks row with that row.
export const MECHANICAL_SLUGS = [
  'viewport',
  'redirects',
  'sitemap-url',
  'html-bytes',
  'speakable',
  'crux',
  'lighthouse-lab',
  'mobile-parity',
  'pagination',
  'hreflang',
  'h1-text',
  'heading-hierarchy',
  'question-headings',
  'schema-inventory',
  'social-tags',
  'llms-txt',
  'url-structure',
  'backlinks',
  'crawl-logs',
  'observed-citations',
  'gbp-nap',
  'conversions',
  'crawler-access',
  'https',
  'iframe-header',
  'title-length-uniqueness',
  'meta-length-uniqueness',
  'prompt-injection',
  'platform-aio',
  'platform-chatgpt',
  'platform-copilot',
  'same-as',
  'cannibalization',
  'url-inspection',
];

// How a Checks row got its result (user-report.md Checks, `Basis` column): a prefill rule, the
// answer_block band, the previous run on the same page text, a worker judgment, a worker that
// overrode a prefill rule row, or a verifier correction.
export const BASES = ['rule', 'band', 'previous', 'judgment', 'override', 'verified'];
// The typed reason of a changed previous result (user-report.md Check changes).
export const CHANGE_KINDS = ['data', 'rule', 'correction'];

// JSON with sorted object keys, so equal facts give equal text.
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value != null && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  }

  return JSON.stringify(value ?? null);
}

// The hash of the facts behind one Checks row: `sha256:` and 16 hex digits. With the same hash and
// the same report language as the previous run, the writer reuses the previous note verbatim.
export function factsHash(value) {
  return `sha256:${createHash('sha256').update(canonicalJson(value)).digest('hex').slice(0, 16)}`;
}
