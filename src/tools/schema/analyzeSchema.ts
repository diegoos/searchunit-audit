import { isIP } from 'node:net';
import type { Check, CheckStatus } from '../types';
import { scoreToCheckStatus, statusWeightedScore } from '../types';
import {
  isBlockedHostname,
  isBlockedIpString,
  isLoopbackHostname,
  normalizeHostname,
} from '../../ip-policy';
import type { ParsedSchemaBlock } from './parseSchema';
import { asRecord } from '../../lib/guards';
import { getRulesForType, isDeprecatedType, isKnownType, schemaPropPresent } from './schemaRules';

interface SchemaBlockResult {
  index: number;
  types: string[];
  checks: Check[];
  score: number;
  status: CheckStatus;
  raw: string;
  parseError?: string;
}

export interface SchemaAnalysis {
  score: number;
  overallStatus: CheckStatus;
  blocks: SchemaBlockResult[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T[\d:Z+.-]+)?$/;

function isSchemaObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Returns true for parseable absolute URL strings in schema property values. */
function isAbsoluteUrl(val: unknown): boolean {
  return typeof val === 'string' && URL.canParse(val);
}

function contextHasSchemaOrg(context: unknown): boolean {
  if (typeof context === 'string') {
    return context.includes('schema.org');
  }

  if (Array.isArray(context)) {
    return context.some((item) => contextHasSchemaOrg(item));
  }

  if (context && typeof context === 'object') {
    return Object.values(context).some((item) => contextHasSchemaOrg(item));
  }

  return false;
}

function contextCheckDetail(context: unknown, hasContext: boolean): string {
  if (!hasContext) {
    return 'missing or not schema.org';
  }

  if (typeof context === 'string') {
    return context;
  }

  return 'schema.org';
}

/** Reads a top-level property from a JSON-LD node object. */
function readProp(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') {
    return undefined;
  }

  return (obj as Record<string, unknown>)[key];
}

/**
 * JSON-LD often wraps several entities in `@graph`; required/recommended props
 * live on those nodes, not on the top-level object. Resolve the inspectable
 * nodes so prop checks target the right entity.
 */
function getNodes(obj: Record<string, unknown>): Record<string, unknown>[] {
  const graph = obj['@graph'];

  if (Array.isArray(graph)) {
    return graph.filter(isSchemaObject);
  }

  return [obj];
}

/** Returns true when a node declares the given schema.org @type. */
function nodeHasType(node: Record<string, unknown>, type: string): boolean {
  const t = node['@type'];

  if (Array.isArray(t)) {
    return t.includes(type);
  }

  return t === type;
}

const ARTICLE_TYPES = new Set([
  'Article',
  'BlogPosting',
  'NewsArticle',
  'TechArticle',
  'ScholarlyArticle',
  'ReportageNewsArticle',
]);

const URL_FIELDS = ['url', 'logo', 'image', 'sameAs'];

function jsonParseError(block: ParsedSchemaBlock): string | undefined {
  if (block.parseError) {
    return block.parseError;
  }

  if (!block.json || typeof block.json !== 'object' || Array.isArray(block.json)) {
    return 'JSON-LD node is not an object';
  }

  return undefined;
}

function failedParse(block: ParsedSchemaBlock, parseError: string): SchemaBlockResult {
  return {
    index: block.index,
    types: [],
    checks: [
      {
        id: 'valid_json',
        label: 'valid_json',
        status: 'fail',
        detail: parseError,
        code: 'schema.valid_json.parse_error',
        data: { block: block.index, error: parseError },
      },
    ],
    score: 0,
    status: 'fail',
    raw: block.raw,
    parseError,
  };
}

function typeCheck(types: string[]): Check {
  const deprecated = types.filter((type) => isDeprecatedType(type));

  const data = { types, deprecated };

  if (deprecated.length > 0) {
    return {
      id: 'type',
      label: 'type',
      status: 'warn',
      detail: `${deprecated.join(', ')} — remove: no longer produces a useful rich result`,
      value: types.join(', '),
      code: 'schema.type.deprecated',
      data,
    };
  }

  const hasKnownType = types.some((type) => isKnownType(type));
  let detail = `${types.join(', ')} — type not in supported list; property checks skipped`;
  let status: CheckStatus = 'warn';
  let code = 'schema.type.unsupported';

  if (types.length === 0) {
    detail = 'missing';
    status = 'fail';
    code = 'schema.type.missing';
  } else if (hasKnownType) {
    detail = types.join(', ');
    status = 'pass';
    code = 'schema.type';
  }

  return { id: 'type', label: 'type', status, detail, value: types.join(', '), code, data };
}

function missingProps(
  node: Record<string, unknown>,
  root: Record<string, unknown>,
  props: string[],
): string[] {
  return props.filter((prop) => !schemaPropPresent(node, prop) && !schemaPropPresent(root, prop));
}

/** Names why a sameAs value is not a safe public https URL, or null when it is. */
function sameAsProblem(value: string): string | null {
  let url: URL;

  try {
    url = new URL(value);
  } catch {
    return 'not_absolute';
  }

  if (url.protocol !== 'https:') {
    return 'not_https';
  }

  if (url.username || url.password) {
    return 'userinfo';
  }

  const host = normalizeHostname(url.hostname);

  if (isBlockedHostname(host) || isLoopbackHostname(host)) {
    return 'local_host';
  }

  return isIP(host) !== 0 && isBlockedIpString(host) ? 'private_address' : null;
}

const SAME_AS_PROBLEM_TEXT: Record<string, string> = {
  not_absolute: 'not an absolute URL',
  not_https: 'not https',
  userinfo: 'userinfo',
  local_host: 'local host',
  private_address: 'private address',
};

/** One warn check per sameAs value that is not a safe public https URL. A valid URL adds none. */
function sameAsChecks(node: Record<string, unknown>): Check[] {
  const values = [readProp(node, 'sameAs')]
    .flat()
    .filter((v): v is string => typeof v === 'string');
  const checks: Check[] = [];

  for (const [index, value] of values.entries()) {
    const problem = sameAsProblem(value);

    if (!problem) {
      continue;
    }

    checks.push({
      id: `sameas_${index}`,
      label: `sameAs[${index}]`,
      status: 'warn',
      detail: `${SAME_AS_PROBLEM_TEXT[problem]}: ${value}`,
      code: `schema.same_as.${problem}`,
      data: { index, value },
    });
  }

  return checks;
}

/** Passes when no listed prop is missing; otherwise reports the missing names at `failStatus`. */
function propCheck(
  id: string,
  missing: string[],
  failStatus: CheckStatus,
  type: string | undefined,
): Check {
  return {
    id,
    label: id,
    status: missing.length === 0 ? 'pass' : failStatus,
    detail: missing.length === 0 ? 'all present' : missing.join(', '),
    code: `schema.${id}`,
    data: { type: type ?? null, missing },
  };
}

function propertyChecks(
  node: Record<string, unknown>,
  root: Record<string, unknown>,
  mainType: string | undefined,
): Check[] {
  const rules = mainType ? getRulesForType(mainType) : null;

  if (!rules) {
    return [];
  }

  return [
    propCheck('required_props', missingProps(node, root, rules.required), 'fail', mainType),
    propCheck('recommended_props', missingProps(node, root, rules.recommended), 'warn', mainType),
  ];
}

function authorIsObject(author: unknown): boolean {
  if (isSchemaObject(author)) {
    return true;
  }

  return Array.isArray(author) && author.length > 0 && author.every(isSchemaObject);
}

function authorCheck(node: Record<string, unknown>): Check {
  const author = readProp(node, 'author');
  let status: CheckStatus = 'warn';
  let detail = 'missing';
  let code = 'schema.author_object.invalid';

  if (typeof author === 'undefined') {
    status = 'fail';
    code = 'schema.author_object.missing';
  } else if (typeof author === 'string') {
    detail = 'author is a plain string — use a Person/Organization object';
    code = 'schema.author_object.plain_string';
  } else if (authorIsObject(author)) {
    status = 'pass';
    detail = 'ok';
    code = 'schema.author_object';
  }

  return { id: 'author_object', label: 'author_object', status, detail, code };
}

function datesCheck(node: Record<string, unknown>): Check {
  const dateModified = readProp(node, 'dateModified');
  const dateModifiedOk = typeof dateModified === 'string' && ISO_DATE_RE.test(dateModified);
  let status: CheckStatus = 'warn';
  let detail = `unexpected format: ${dateModified}`;
  let code = 'schema.dates.not_iso';

  if (dateModified === undefined) {
    detail = 'dateModified missing';
    code = 'schema.dates.missing';
  } else if (dateModifiedOk) {
    status = 'pass';
    detail = 'ISO 8601 format';
    code = 'schema.dates';
  }

  const value = typeof dateModified === 'string' ? dateModified : null;

  return { id: 'dates', label: 'dates', status, detail, code, data: { dateModified: value } };
}

/** Review author names and LocalBusiness priceRange stay under this many characters. */
const RICH_TEXT_CAP = 100;
const ISO_DURATION_RE = /^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$/;
const RECIPE_DURATIONS = ['cookTime', 'prepTime', 'totalTime'];

/** True for LocalBusiness and for a type whose rules are the LocalBusiness rules. */
function hasLocalBusinessRules(types: string[]): boolean {
  const rules = getRulesForType('LocalBusiness');

  return rules !== null && types.some((type) => getRulesForType(type) === rules);
}

/**
 * Google rich-result limits: the Review author name and LocalBusiness priceRange are under 100
 * characters, a Recipe duration is one ISO 8601 value, and a Review needs a body and an author name.
 */
function richResultChecks(node: Record<string, unknown>, types: string[]): Check[] {
  const checks: Check[] = [];

  if (types.includes('Review')) {
    const author = [readProp(node, 'author')].flat()[0];
    const name = isSchemaObject(author) ? readProp(author, 'name') : undefined;
    const length = typeof name === 'string' ? name.length : 0;
    let detail = 'ok';
    let code = 'schema.review_author_name';

    if (length === 0) {
      detail = 'author.name missing';
      code = 'schema.review_author_name.missing';
    } else if (length >= RICH_TEXT_CAP) {
      detail = `author.name is ${length} characters, 100 or more`;
      code = 'schema.review_author_name.too_long';
    }

    checks.push({
      id: 'review_author_name',
      label: 'review_author_name',
      status: detail === 'ok' ? 'pass' : 'warn',
      detail,
      code,
      data: { length, maxLength: RICH_TEXT_CAP - 1 },
    });
  }

  if (hasLocalBusinessRules(types)) {
    const range = readProp(node, 'priceRange');
    const length = typeof range === 'string' ? range.length : 0;
    const long = length >= RICH_TEXT_CAP;

    checks.push({
      id: 'price_range',
      label: 'price_range',
      status: long ? 'warn' : 'pass',
      detail: long ? `priceRange is ${length} characters, 100 or more` : 'ok',
      code: 'schema.price_range',
      data: { length, maxLength: RICH_TEXT_CAP - 1 },
    });
  }

  if (types.includes('Recipe')) {
    const bad = RECIPE_DURATIONS.filter((prop) => {
      const value = readProp(node, prop);

      return value !== undefined && !(typeof value === 'string' && ISO_DURATION_RE.test(value));
    });

    checks.push({
      id: 'iso_durations',
      label: 'iso_durations',
      status: bad.length > 0 ? 'warn' : 'pass',
      detail: bad.length > 0 ? `${bad.join(', ')}: not one ISO 8601 duration` : 'ok',
      code: 'schema.iso_durations',
      data: { invalid: bad },
    });
  }

  return checks;
}

function articleChecks(node: Record<string, unknown>, types: string[]): Check[] {
  if (!types.some((type) => ARTICLE_TYPES.has(type))) {
    return [];
  }

  return [authorCheck(node), datesCheck(node)];
}

function absoluteUrlCheck(node: Record<string, unknown>): Check {
  const relativeUrls = URL_FIELDS.filter((field) => {
    const value = readProp(node, field);
    const values = Array.isArray(value) ? value : [value];

    return values.some((item) => typeof item === 'string' && item && !isAbsoluteUrl(item));
  });
  if (relativeUrls.length > 0) {
    return {
      id: 'absolute_urls',
      label: 'absolute_urls',
      status: 'warn',
      detail: `relative URLs in: ${relativeUrls.join(', ')}`,
      code: 'schema.absolute_urls',
      data: { relativeFields: relativeUrls },
    };
  }

  return {
    id: 'absolute_urls',
    label: 'absolute_urls',
    status: 'pass',
    detail: 'ok',
    code: 'schema.absolute_urls',
    data: { relativeFields: [] },
  };
}

function inspectNode(obj: Record<string, unknown>, types: string[]): Record<string, unknown> {
  const nodes = getNodes(obj);
  const mainType = types.find((type) => isKnownType(type));

  return (mainType ? nodes.find((node) => nodeHasType(node, mainType)) : undefined) ?? obj;
}

/** Runs validation checks for a single parsed JSON-LD block. */
function analyzeBlock(block: ParsedSchemaBlock): SchemaBlockResult {
  const parseError = jsonParseError(block);

  if (parseError) {
    return failedParse(block, parseError);
  }

  const obj = block.json as Record<string, unknown>;
  const root = asRecord(block.root) ?? obj;
  const node = inspectNode(obj, block.types);
  const mainType = block.types.find((type) => isKnownType(type));
  const context = obj['@context'];
  const hasContext = contextHasSchemaOrg(context);
  const checks: Check[] = [
    {
      id: 'valid_json',
      label: 'valid_json',
      status: 'pass',
      detail: 'valid',
      code: 'schema.valid_json',
    },
    {
      id: 'context',
      label: 'context',
      status: hasContext ? 'pass' : 'fail',
      detail: contextCheckDetail(context, hasContext),
      code: hasContext ? 'schema.context' : 'schema.context.missing',
    },
    typeCheck(block.types),
    ...propertyChecks(node, root, mainType),
    ...articleChecks(node, block.types),
    absoluteUrlCheck(node),
    ...richResultChecks(node, block.types),
    ...sameAsChecks(node),
  ];
  const score = statusWeightedScore(checks);

  return {
    index: block.index,
    types: block.types,
    checks,
    score,
    status: scoreToCheckStatus(score),
    raw: block.raw,
  };
}

/** Validates all JSON-LD blocks and returns per-block checks plus overall score. */
export function analyzeSchema(blocks: ParsedSchemaBlock[]): SchemaAnalysis {
  if (blocks.length === 0) {
    return { score: 0, overallStatus: 'fail', blocks: [] };
  }

  const results = blocks.map(analyzeBlock);
  const avgScore = Math.round(results.reduce((s, r) => s + r.score, 0) / results.length);
  const overallStatus = scoreToCheckStatus(avgScore);

  return { score: avgScore, overallStatus, blocks: results };
}
