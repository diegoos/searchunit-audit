import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Reads the section, slug, and finding tables from the references, so the scripts keep no second copy.
// workstreams.md, verification.md, and cli-facts.md stay the only source of these lists.
const REFERENCES = new URL('../references/', import.meta.url);
const SKILL_ROOT = new URL('../', import.meta.url);
// The files whose text decides a Checks result: the check rules, the judgment list, the prefill rules,
// and the shared bands. Any edit to them gives a new rules version.
export const RULE_FILES = [
  'references/workstreams.md',
  'references/verification.md',
  'scripts/prefill-checks.mjs',
  'scripts/audit-vocabulary.mjs',
];

export function readRef(name) {
  return readFileSync(new URL(name, REFERENCES), 'utf8');
}

// "geo, platform, brand" -> "geo-platform-brand".
export const sectionId = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// Level-2 headings outside fenced code, with 1-based start and end lines.
export function headingRanges(text) {
  const lines = text.split('\n');
  const ranges = [];
  let fenced = false;

  lines.forEach((line, index) => {
    if (/^(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced || !line.startsWith('## ')) return;
    if (ranges.length > 0) ranges.at(-1).end = index;
    ranges.push({ title: line.slice(3).trim(), start: index + 1, end: lines.length });
  });

  return ranges;
}

// The workstream sections of workstreams.md: the headings that hold "- `slug`:" lines.
export function workstreamSections(text = readRef('workstreams.md')) {
  const lines = text.split('\n');

  return headingRanges(text)
    .map((range) => {
      const body = lines.slice(range.start, range.end).join('\n');
      const slugs = [...body.matchAll(/^- `([a-z][a-z0-9-]*)`:/gm)].map((match) => match[1]);

      return { id: sectionId(range.title), ...range, slugs };
    })
    .filter((section) => section.slugs.length > 0);
}

export function workstreamSlugs(text = readRef('workstreams.md')) {
  return [...new Set(workstreamSections(text).flatMap((section) => section.slugs))];
}

// Evidence limit lines are "- `Label:` owner `slug`" in workstreams.md.
export function evidenceLimits(text = readRef('workstreams.md')) {
  return [...text.matchAll(/^- `([^`]+:)` owner `([a-z][a-z0-9-]*)`/gm)].map((match) => ({
    label: match[1],
    slug: match[2],
  }));
}

// Judgment slugs are the backticked slugs after the colon of each line under "## Judgment slugs"
// in verification.md.
export function judgmentSlugs(text = readRef('verification.md')) {
  const section = text.split(/^## Judgment slugs$/m)[1]?.split(/^## /m)[0] ?? '';
  const lines = section.split('\n').filter((line) => line.startsWith('- `'));

  return lines.flatMap((line) =>
    [...line.slice(line.indexOf(':') + 1).matchAll(/`([a-z][a-z0-9-]*)`/g)].map(
      (match) => match[1],
    ),
  );
}

function matchTokens(tokens, tokenIndex, value, valueIndex) {
  if (tokenIndex === tokens.length) return valueIndex === value.length;

  const token = tokens[tokenIndex];

  if (token.kind === 'star') {
    for (let next = value.length; next >= valueIndex; next -= 1) {
      if (matchTokens(tokens, tokenIndex + 1, value, next)) return true;
    }

    return false;
  }

  if (token.kind === 'segment') {
    const colon = value.indexOf(':', valueIndex);
    const limit = colon === -1 ? value.length : colon;

    for (let next = limit; next > valueIndex; next -= 1) {
      if (matchTokens(tokens, tokenIndex + 1, value, next)) return true;
    }

    return false;
  }

  if (!value.startsWith(token.text, valueIndex)) return false;

  return matchTokens(tokens, tokenIndex + 1, value, valueIndex + token.text.length);
}

// A table id pattern matcher: `*` is any text, `<name>` is one segment.
function idPattern(id) {
  const tokens = id
    .split(/(\*|<[^>]+>)/)
    .filter(Boolean)
    .map((part) => {
      if (part === '*') return { kind: 'star' };
      if (/^<[^>]+>$/.test(part)) return { kind: 'segment' };

      return { kind: 'literal', text: part };
    });

  return {
    test(value) {
      return typeof value === 'string' && matchTokens(tokens, 0, value, 0);
    },
  };
}

// The "Page check findings" table of cli-facts.md, as a function from a finding or blocker id
// to its slug. An exact id wins, then the pattern with the longest literal text, then table order.
export function findingSlugMatcher(text = readRef('cli-facts.md')) {
  const section = text.split(/^## Page check findings$/m)[1]?.split(/^## /m)[0] ?? '';
  const rules = [];

  for (const line of section.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());

    if (cells.length < 4 || !cells[1].startsWith('`')) continue;

    const slug = cells[2].match(/`([a-z][a-z0-9-]*)`/)?.[1];

    for (const [, id] of cells[1].matchAll(/`([^`]+)`/g)) {
      if (slug == null || rules.some((rule) => rule.id === id)) continue;
      rules.push({
        id,
        slug,
        exact: !/[*<]/.test(id),
        literal: id.replace(/\*|<[^>]+>/g, '').length,
        pattern: idPattern(id),
      });
    }
  }

  rules.sort((a, b) => Number(b.exact) - Number(a.exact) || b.literal - a.literal);

  return (id) => rules.find((rule) => rule.pattern.test(id))?.slug ?? null;
}

// Step 4 auditors and step 5 verifiers, by the workstream sections each one owns (SKILL.md Dispatch).
// Each auditor writes $RUN/returns/<name>.json. Each verifier writes $RUN/verification/<name>.json.
export const AUDITORS = {
  'page-text': ['content-and-citability'],
  'on-page': ['on-page-and-spam'],
  machine: ['technical', 'schema-and-entity', 'geo-platform-brand'],
};
export const VERIFIERS = {
  'page-text': ['content-and-citability'],
  'on-page': ['on-page-and-spam'],
  technical: ['technical', 'schema-and-entity', 'geo-platform-brand'],
};

// The skill rules version: `sha256:` and the first 12 hex digits of the hash of RULE_FILES, in order.
// The fill embeds it in audit-report.html, so the next run can tell a rule change from a correction.
export function rulesVersion() {
  const hash = createHash('sha256');

  for (const file of RULE_FILES) {
    hash.update(`${file}\n`);
    hash.update(readFileSync(new URL(file, SKILL_ROOT)));
  }

  return `sha256:${hash.digest('hex').slice(0, 12)}`;
}
