import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  AUDITORS,
  evidenceLimits,
  judgmentSlugs,
  rulesVersion,
  VERIFIERS,
  workstreamSections,
} from '../scripts/audit-sections.mjs';
import { factsHash } from '../scripts/audit-vocabulary.mjs';

const SCRIPT = new URL('../scripts/merge-returns.mjs', import.meta.url).pathname;

type Json = Record<string, any>;

const PREFILLED = 'viewport';
const PREFILL_HASH = 'sha256:00000000000000aa';
const PREFILL_ROW: Json = {
  slug: PREFILLED,
  result: 'not observed',
  evidence: 'direct',
  basis: 'rule',
  reasonCode: 'viewport.present',
  facts: { viewport: 'width=device-width' },
  mention: ['viewport'],
  factsHash: PREFILL_HASH,
};
const FORBIDDEN = [
  'Corrigido na verificação',
  'Corrected in verification',
  'Dropped in verification',
];
const cli: Json = {
  command: 'audit',
  url: 'https://www.example.com/post',
  blockers: [{ id: 'thin_content', component: 'content_quality', cap: 35 }],
  findings: [
    { id: 'meta:title', severity: 'warn' },
    { id: 'security:x-frame-options', severity: 'fail' },
    { id: 'content:landmarks', severity: 'info' },
  ],
};

function finding(id: string, fields: Json = {}): Json {
  return {
    id,
    slug: 'title-length-uniqueness',
    area: 'Title',
    severity: 'medium',
    evidence: 'direct',
    cli_ids: [],
    impact: 'medium',
    effort: 'S',
    ...fields,
  };
}

/** One return per auditor with a row for each slug of its sections, except the prefilled one. */
function returns(): Record<string, Json> {
  const sections = workstreamSections();
  const out: Record<string, Json> = {};

  for (const [name, ids] of Object.entries(AUDITORS)) {
    const slugs = sections.filter((s: Json) => ids.includes(s.id)).flatMap((s: Json) => s.slugs);

    out[name] = {
      worker: name,
      checks: slugs
        .filter((slug: string) => slug !== PREFILLED)
        .map((slug: string) => ({
          item: slug,
          result: 'not observed',
          evidence: 'direct',
          rationale: 'The page shows no issue.',
        })),
      findings: [],
      dismissed: [],
      blockers: [],
    };
  }
  out['on-page'].findings.push(finding('on-page-1', { cli_ids: ['meta:title'] }));
  out.machine.findings.push(
    finding('machine-1', {
      slug: 'iframe-header',
      area: 'Headers',
      cli_ids: ['security:x-frame-options'],
      severity: 'medium',
      effort: 'M',
    }),
  );
  out['page-text'].findings.push(
    finding('page-text-1', {
      slug: 'thin-pages',
      area: 'Thin',
      cli_ids: ['blocker:thin_content'],
      severity: 'critical',
    }),
  );

  return out;
}

function verification(): Record<string, Json> {
  const judgment = new Set(judgmentSlugs());
  const sections = workstreamSections();
  const out: Record<string, Json> = {};

  for (const [name, ids] of Object.entries(VERIFIERS)) {
    const slugs = sections
      .filter((s: Json) => ids.includes(s.id))
      .flatMap((s: Json) => s.slugs)
      .filter((slug: string) => judgment.has(slug));

    out[name] = {
      verifier: name,
      confirmedRows: slugs,
      rows: [],
      confirmedFindings: [],
      findings: [],
    };
  }

  return out;
}

function merge(
  edit: (r: Record<string, Json>, v: Record<string, Json>) => void = () => {},
  skip: string[] = [],
  extra: Record<string, unknown> = {},
  args: string[] = [],
) {
  const dir = mkdtempSync(join(tmpdir(), 'su-merge-'));
  const r = returns();
  const v = verification();

  edit(r, v);
  mkdirSync(join(dir, 'returns'));
  mkdirSync(join(dir, 'verification'));
  writeFileSync(join(dir, 'cli-audit.json'), JSON.stringify(cli));
  writeFileSync(join(dir, 'checks-prefill.json'), JSON.stringify([PREFILL_ROW]));
  for (const [name, body] of Object.entries(r)) {
    if (!skip.includes(name))
      writeFileSync(join(dir, 'returns', `${name}.json`), JSON.stringify(body));
  }
  for (const [name, body] of Object.entries(v)) {
    writeFileSync(join(dir, 'verification', `${name}.json`), JSON.stringify(body));
  }
  for (const [name, body] of Object.entries(extra)) {
    writeFileSync(join(dir, name), JSON.stringify(body));
  }

  const result = spawnSync('node', [SCRIPT, '--work', dir, ...args], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  const merged = JSON.parse(readFileSync(join(dir, 'merged.json'), 'utf8'));

  return { result, merged };
}

/** A previous-run setup: same text hash, previous-checks.json, and a `previous` prefill row. */
function previousFiles(checks: Json[], version: string | null = null, lang = 'pt-BR') {
  const hashed = { ...cli, discovery: { auditedPage: { visibleTextSha256: 'abc' } } };

  return {
    'cli-audit.json': hashed,
    'previous-cli-audit.json': hashed,
    'previous-checks.json': { rulesVersion: version, lang, checks, items: [] },
    'checks-prefill.json': [
      PREFILL_ROW,
      {
        slug: 'expertise',
        result: 'not observed',
        evidence: 'direct',
        basis: 'previous',
        reasonCode: 'previous.same-text',
        facts: { visibleTextSha256: 'abc' },
        mention: [],
        factsHash: 'sha256:prefillprevious0',
        previous: { note: 'Sem credencial.', factsHash: 'sha256:old', lang },
      },
    ],
  };
}

const hashOf = (slug: string, result: string, evidence: string, text: string | null = null) =>
  factsHash({ slug, result, evidence, visibleTextSha256: text });

describe('merge-returns', () => {
  test('a complete run exits 0 with every slug, ordered items, and the verification counts', () => {
    const { result, merged } = merge();
    const total = judgmentSlugs().length;
    const row = (slug: string) => merged.checks.find((entry: Json) => entry.slug === slug);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      path: expect.stringMatching(/merged\.json$/),
      items: 3,
      checks: merged.checks.length,
      verification: merged.verification,
    });
    expect(merged.checks.map((entry: Json) => entry.slug)).toEqual(
      workstreamSections().flatMap((section: Json) => section.slugs),
    );
    expect(row(PREFILLED)).toEqual({
      section: row(PREFILLED).section,
      ...PREFILL_ROW,
      source: 'prefill',
      rationale: null,
      quotes: [],
      fieldRefs: [],
      ids: [],
      verification: null,
      previous: null,
      reuseNote: false,
    });
    expect(row('canonical')).toMatchObject({
      basis: 'judgment',
      source: 'machine',
      reasonCode: null,
      rationale: 'The page shows no issue.',
      factsHash: hashOf('canonical', 'not observed', 'direct'),
      verification: { verdict: 'confirmed', reason: null },
    });
    expect(merged.checks.every((entry: Json) => !('note' in entry))).toBe(true);
    expect(merged.items.map((item: Json) => [item.rank, item.findingIds[0], item.bucket])).toEqual([
      [1, 'page-text-1', 'wrong'],
      [2, 'on-page-1', 'improve'],
      [3, 'machine-1', 'wrong'],
    ]);
    expect(merged.verification).toEqual({ confirmed: total, corrected: 0, insufficient: 0, total });
    expect(merged.evidenceLimits.map((entry: Json) => entry.slug)).toEqual(
      evidenceLimits().map((entry: Json) => entry.slug),
    );
    expect(Object.keys(merged.evidenceLimits[0])).toEqual([
      'slug',
      'result',
      'evidence',
      'basis',
      'reasonCode',
      'facts',
      'mention',
      'factsHash',
      'rationale',
    ]);
  });

  test('findings that share a CLI id become one item', () => {
    const { merged } = merge((r) => {
      r.machine.findings.push(finding('machine-2', { slug: 'html-lang', cli_ids: ['meta:title'] }));
    });
    const item = merged.items.find((entry: Json) => entry.cliIds.includes('meta:title'));

    expect(item.findingIds).toEqual(['on-page-1', 'machine-2']);
    expect(item.slugs).toEqual(['title-length-uniqueness', 'html-lang']);
  });

  test('judgment findings that share a fix_key become one item', () => {
    const { merged } = merge((r) => {
      r['page-text'].findings.push(
        finding('page-text-2', { slug: 'claim-proof', fix_key: 'source-link' }),
      );
      r.machine.findings.push(
        finding('machine-2', { slug: 'platform-perplexity', fix_key: 'source-link' }),
        finding('machine-3', { slug: 'platform-claude', fix_key: 'source-link' }),
        finding('machine-4', { slug: 'platform-gemini', fix_key: 'hero-image' }),
      );
    });
    const item = merged.items.find((entry: Json) => entry.fixKeys.includes('source-link'));

    expect(item.findingIds).toEqual(['page-text-2', 'machine-2', 'machine-3']);
    expect(item.slugs).toEqual(['claim-proof', 'platform-perplexity', 'platform-claude']);
    expect(item.cliIds).toEqual([]);
    expect(merged.items).toHaveLength(5);
  });

  test('a fix_key joins a CLI-id group', () => {
    const { merged } = merge((r) => {
      r['on-page'].findings[0].fix_key = 'title';
      r.machine.findings.push(finding('machine-2', { slug: 'social-tags', fix_key: 'title' }));
    });
    const item = merged.items.find((entry: Json) => entry.cliIds.includes('meta:title'));

    expect(item.findingIds).toEqual(['on-page-1', 'machine-2']);
  });

  test('the new worker return shape keeps rationale, quotes, fieldRefs, and ids', () => {
    const { result, merged } = merge((r) => {
      Object.assign(
        r.machine.checks.find((row: Json) => row.item === 'canonical'),
        {
          result: 'observed',
          rationale: 'Canonical points to another host.',
          quotes: ['<link rel="canonical">'],
          fieldRefs: ['discovery.auditedPage.canonicalUrl'],
          ids: ['meta:canonical'],
        },
      );
      r.machine.dismissed.push({ cli_id: 'x', reasonCode: 'x.duplicate', rationale: 'Same as y.' });
    });

    expect(result.status).toBe(0);
    expect(merged.checks.find((row: Json) => row.slug === 'canonical')).toMatchObject({
      result: 'observed',
      basis: 'judgment',
      rationale: 'Canonical points to another host.',
      quotes: ['<link rel="canonical">'],
      fieldRefs: ['discovery.auditedPage.canonicalUrl'],
      ids: ['meta:canonical'],
    });
    expect(merged.dismissed).toEqual([
      { cli_id: 'x', reasonCode: 'x.duplicate', rationale: 'Same as y.', worker: 'machine' },
    ]);
  });

  test('a matching text hash lists each check whose result changed', () => {
    const hashed = (hash: string) => ({
      ...cli,
      discovery: { auditedPage: { visibleTextSha256: hash } },
    });
    const previousChecks = [
      { slug: 'canonical', result: 'observed', evidence: 'direct' },
      { slug: PREFILLED, result: 'not observed', evidence: 'direct' },
    ];
    const files = (previous: string) => ({
      'cli-audit.json': hashed('abc'),
      'previous-cli-audit.json': hashed(previous),
      'previous-checks.json': previousChecks,
    });

    expect(merge(undefined, [], files('abc')).merged.checkChanges).toEqual([
      { slug: 'canonical', from: 'observed', to: 'not observed', kind: null, rationale: null },
    ]);
    expect(merge(undefined, [], files('other')).merged.checkChanges).toEqual([]);
  });

  test('verdicts correct a row, mark one insufficient, and drop a finding into a dismissed note', () => {
    const [first, second] = verification()['on-page'].confirmedRows;
    const { result, merged } = merge((_r, v) => {
      v['on-page'].confirmedRows = v['on-page'].confirmedRows.filter(
        (slug: string) => slug !== first && slug !== second,
      );
      v['on-page'].rows.push(
        {
          item: first,
          verdict: 'corrected',
          result: 'observed',
          evidence: 'direct',
          reason: 'quote shows it',
        },
        { item: second, verdict: 'insufficient', reason: 'payload cut it' },
      );
      v['on-page'].findings.push({ id: 'on-page-1', verdict: 'dropped', reason: 'no support' });
      v.technical.findings.push({
        id: 'machine-1',
        verdict: 'corrected',
        changes: { severity: 'low' },
      });
    });
    const row = (slug: string) => merged.checks.find((entry: Json) => entry.slug === slug);
    const total = judgmentSlugs().length;

    expect(result.status).toBe(0);
    expect(row(first)).toMatchObject({
      result: 'observed',
      basis: 'verified',
      source: 'verification',
      rationale: 'The page shows no issue.',
      verification: { verdict: 'corrected', reason: 'quote shows it' },
      factsHash: hashOf(first, 'observed', 'direct'),
    });
    expect(row(second)).toMatchObject({
      result: 'insufficient',
      evidence: 'insufficient',
      basis: 'verified',
      rationale: 'The page shows no issue.',
      verification: { verdict: 'insufficient', reason: 'payload cut it' },
    });
    expect(merged.dismissed).toEqual([
      {
        cli_id: 'meta:title',
        reasonCode: 'dropped-in-verification',
        rationale: 'no support',
        worker: 'verification',
      },
    ]);
    expect(merged.items.find((item: Json) => item.findingIds.includes('machine-1')).severity).toBe(
      'low',
    );
    expect(merged.verification).toEqual({
      confirmed: total - 2,
      corrected: 1,
      insufficient: 1,
      total,
    });

    const text = JSON.stringify(merged);

    for (const phrase of FORBIDDEN) expect(text).not.toContain(phrase);
  });

  test('gaps exit 1 and name each one', () => {
    const { result } = merge((r, v) => {
      r.machine.findings = [];
      r.machine.checks = r.machine.checks.filter((row: Json) => row.item !== 'canonical');
      v.technical.confirmedRows = v.technical.confirmedRows.filter(
        (slug: string) => slug !== 'js-rendering',
      );
      r['on-page'].checks.push({
        item: PREFILLED,
        result: 'observed',
        evidence: 'direct',
        rationale: 'x',
      });
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'CLI id security:x-frame-options: no finding and no dismissed note',
    );
    expect(result.stderr).toContain('Checks: no row for slug canonical');
    expect(result.stderr).toContain('Verification: no verdict for judgment slug js-rendering');
    expect(result.stderr).toContain(`slug ${PREFILLED} is not in its sections`);
  });

  test('a row that changes a rule row is an override and needs a rationale of 3+ words', () => {
    const { result } = merge((r) => {
      r.machine.checks.push({ item: PREFILLED, result: 'observed', evidence: 'direct', note: 'x' });
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      `${PREFILLED}: overrides the prefill (rule) without a rationale of 3+ words`,
    );

    const fixed = merge((r) => {
      r.machine.checks.push({
        item: PREFILLED,
        result: 'observed',
        evidence: 'direct',
        rationale: 'The mobile snapshot lacks it.',
      });
    });
    const row = fixed.merged.checks.find((entry: Json) => entry.slug === PREFILLED);

    expect(fixed.result.status).toBe(0);
    expect(row).toMatchObject({
      basis: 'override',
      source: 'machine',
      reasonCode: null,
      facts: null,
      mention: [],
      factsHash: hashOf(PREFILLED, 'observed', 'direct'),
    });
  });

  test('a worker row that repeats a rule row keeps the rule basis and the prefill hash', () => {
    const { result, merged } = merge((r) => {
      r.machine.checks.push({ ...PREFILL_ROW, item: PREFILLED, rationale: 'Agrees.' });
    });
    const row = merged.checks.find((entry: Json) => entry.slug === PREFILLED);

    expect(result.status).toBe(0);
    expect(row).toMatchObject({
      basis: 'rule',
      reasonCode: 'viewport.present',
      mention: ['viewport'],
      factsHash: PREFILL_HASH,
      rationale: 'Agrees.',
    });
  });

  test('a missing return exits 1', () => {
    const { result } = merge(undefined, ['page-text']);

    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/missing .*returns\/page-text\.json/);
  });

  test('a previous row keeps its basis on the same result, and reuseNote follows the factsHash', () => {
    const same = hashOf('expertise', 'not observed', 'direct', 'abc');
    const files = (hash: string) =>
      previousFiles([
        {
          slug: 'expertise',
          result: 'not observed',
          evidence: 'direct',
          note: 'N.',
          factsHash: hash,
        },
      ]);
    const equal = merge(undefined, [], files(same));
    const row = equal.merged.checks.find((entry: Json) => entry.slug === 'expertise');

    expect(equal.result.status).toBe(0);
    expect(row).toMatchObject({
      basis: 'previous',
      reasonCode: 'previous.same-text',
      factsHash: same,
      previous: { note: 'N.', factsHash: same, lang: 'pt-BR', result: 'not observed' },
      reuseNote: true,
    });

    const other = merge(undefined, [], files('sha256:ffffffffffffffff'));

    expect(other.merged.checks.find((entry: Json) => entry.slug === 'expertise').reuseNote).toBe(
      false,
    );
  });

  test('a changed previous result needs a typed change, which checkChanges copies', () => {
    const files = previousFiles([
      { slug: 'expertise', result: 'not observed', evidence: 'direct' },
    ]);
    const flip = (change?: unknown) => (r: Record<string, Json>) => {
      const row = r['page-text'].checks.find((entry: Json) => entry.item === 'expertise');

      row.result = 'observed';
      if (change) row.change = change;
    };
    const missing = merge(flip(), [], files);

    expect(missing.result.status).toBe(1);
    expect(missing.result.stderr).toContain(
      'expertise: changes the previous result (same page text) without a typed change',
    );

    const typed = merge(
      flip({ kind: 'correction', rationale: 'The page names no author credential.' }),
      [],
      files,
    );
    const row = typed.merged.checks.find((entry: Json) => entry.slug === 'expertise');

    expect(typed.result.status).toBe(0);
    expect(typed.merged.checkChanges).toEqual([
      {
        slug: 'expertise',
        from: 'not observed',
        to: 'observed',
        kind: 'correction',
        rationale: 'The page names no author credential.',
      },
    ]);
    expect(row.basis).toBe('judgment');
    expect(row).not.toHaveProperty('change');

    const short = merge(flip({ kind: 'data', rationale: 'too short' }), [], files);

    expect(short.result.stderr).toContain('expertise: the change rationale has under 3 words');

    const kind = merge(
      flip({ kind: 'guess', rationale: 'The page names no credential.' }),
      [],
      files,
    );

    expect(kind.result.stderr).toContain(
      'expertise: change kind guess is not data, rule, correction',
    );
  });

  test('a verifier correction of a previous row is a correction change', () => {
    const files = previousFiles([
      { slug: 'expertise', result: 'not observed', evidence: 'direct' },
    ]);
    const { result, merged } = merge(
      (_r, v) => {
        v['page-text'].confirmedRows = v['page-text'].confirmedRows.filter(
          (slug: string) => slug !== 'expertise',
        );
        v['page-text'].rows.push({
          item: 'expertise',
          verdict: 'corrected',
          result: 'observed',
          evidence: 'direct',
          reason: 'the byline has no credential',
        });
      },
      [],
      files,
    );

    expect(result.status).toBe(0);
    expect(merged.checkChanges).toEqual([
      {
        slug: 'expertise',
        from: 'not observed',
        to: 'observed',
        kind: 'correction',
        rationale: 'the byline has no credential',
      },
    ]);
  });

  test('skips re-verification for unchanged basis:previous rows when text hash matches', () => {
    const files = previousFiles([
      { slug: 'expertise', result: 'not observed', evidence: 'direct' },
    ]);
    const { result, merged } = merge(
      (_r, v) => {
        v['page-text'].confirmedRows = v['page-text'].confirmedRows.filter(
          (slug: string) => slug !== 'expertise',
        );
      },
      [],
      files,
    );

    expect(result.status).toBe(0);
    expect(merged.verification.confirmed).toBe(judgmentSlugs().length);
  });

  test('a rule change needs another rules version, and its reason is not the row rationale', () => {
    const files = (version: string | null) =>
      previousFiles([{ slug: 'expertise', result: 'not observed', evidence: 'direct' }], version);
    const flip =
      (change: unknown, rationale = 'The byline names no credential.') =>
      (r: Record<string, Json>) => {
        const row = r['page-text'].checks.find((entry: Json) => entry.item === 'expertise');

        Object.assign(row, { result: 'observed', change, rationale });
      };
    const RULE = { kind: 'rule', rationale: 'The credential rule now reads the byline.' };
    const same = merge(flip(RULE), [], files(rulesVersion()));

    expect(same.result.status).toBe(1);
    expect(same.result.stderr).toContain('change kind rule, but the skill rules version');
    expect(merge(flip(RULE), [], files('sha256:000000000000')).result.status).toBe(0);
    expect(same.merged.rulesVersion).toEqual({
      previous: rulesVersion(),
      current: rulesVersion(),
    });

    const copied = merge(
      flip({ kind: 'correction', rationale: 'The byline names no credential.' }),
      [],
      files(rulesVersion()),
    );

    expect(copied.result.stderr).toContain('the change reason repeats the row rationale');
  });
});
