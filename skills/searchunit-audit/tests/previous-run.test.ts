import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { rulesVersion } from '../scripts/audit-sections.mjs';
import {
  changedChecks,
  deltaCause,
  PAGE_UNCHANGED_CAUSE,
  hashState,
  previousCheckRow,
  previousChecksLang,
  previousChecksRows,
  previousDiff,
  runOrder,
  textHashMatches,
} from '../scripts/previous-run.mjs';

const SCRIPT = new URL('../scripts/previous-run.mjs', import.meta.url).pathname;
const URL_A = 'https://www.example.com/post';

/** An audit-report.html as the fill writes it: the payload JSON with `<` escaped. */
function html(cli: Record<string, unknown>, prose: Record<string, unknown> = {}, version?: string) {
  const json = JSON.stringify({
    kind: 'searchunit-audit-fill',
    cli,
    prose,
    ...(version ? { rulesVersion: version } : {}),
  }).replaceAll('<', '\\u003c');

  return `<html><body><script type="application/json" id="audit-data">${json}</script></body></html>`;
}

function root(folders: Record<string, Record<string, string>>) {
  const dir = mkdtempSync(join(tmpdir(), 'su-prev-'));

  for (const [name, files] of Object.entries(folders)) {
    mkdirSync(join(dir, name));
    for (const [file, body] of Object.entries(files)) writeFileSync(join(dir, name, file), body);
  }

  return dir;
}

function run(dir: string, exclude: string, extra: string[] = []) {
  const out = join(dir, 'previous.json');
  const result = spawnSync(
    'node',
    [SCRIPT, '--root', dir, '--url', URL_A, '--exclude', exclude, '--out', out, ...extra],
    { encoding: 'utf8' },
  );

  return { result, summary: JSON.parse(result.stdout), out };
}

describe('previous-run', () => {
  test('orders run folders by timestamp, then by numeric suffix', () => {
    expect(
      runOrder([
        '2026-10-18_21-00',
        '2026-10-18_21-00-10',
        '2026-10-18_21-00-9',
        'notes',
        '2026-10-19_08-00',
      ]),
    ).toEqual([
      '2026-10-19_08-00',
      '2026-10-18_21-00-10',
      '2026-10-18_21-00-9',
      '2026-10-18_21-00',
    ]);
  });

  test('reads the payload embedded in the newest matching audit-report.html', () => {
    const dir = root({
      '2026-10-18_21-00': { 'cli-audit.json': JSON.stringify({ url: URL_A, v: 'old' }) },
      '2026-10-19_08-00': { 'audit-report.html': html({ url: URL_A, title: 'a <b>' }) },
      '2026-10-20_08-00': { 'audit-report.html': html({ url: 'https://searchunit.io/' }) },
      '2026-10-21_08-00': { 'audit-report.md': '# current' },
    });
    const { result, summary, out } = run(dir, '2026-10-21_08-00');

    expect(result.status).toBe(0);
    expect(summary).toEqual({
      dir: `${join(dir, '2026-10-19_08-00')}/`,
      source: 'audit-report.html',
    });
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual({ url: URL_A, title: 'a <b>' });
  });

  test('restores findings from the markdown appendix when the HTML payload omits them', () => {
    const markdown = [
      '## Apêndice Técnico',
      '',
      '### Achados',
      '',
      '| Severidade | ID | Título | Detalhe |',
      '| --- | --- | --- | --- |',
      '| fail | `meta:title` | title | 115 chars \\| brand |',
      '| warn | `content:prompt-injection` | Prompt injection | 1 passage |',
      '| info | `security:cross-origin-embedder-policy` | coep | missing |',
      '',
    ].join('\n');
    const dir = root({
      '2026-10-19_08-00': {
        'audit-report.html': html({ url: URL_A }),
        'audit-report.md': markdown,
        'cli-audit.json': JSON.stringify({
          url: URL_A,
          findings: [{ id: 'meta:title', severity: 'pass', title: 'stale', detail: 'stale' }],
        }),
      },
    });
    const { result, out } = run(dir, '2026-10-21_08-00');

    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(out, 'utf8')).findings).toEqual([
      { id: 'meta:title', severity: 'fail', title: 'title', detail: '115 chars | brand' },
      {
        id: 'content:prompt-injection',
        severity: 'warn',
        title: 'Prompt injection',
        detail: '1 passage',
      },
      {
        id: 'security:cross-origin-embedder-policy',
        severity: 'info',
        title: 'coep',
        detail: 'missing',
      },
    ]);
  });

  test('a legacy folder with cli-audit.json still counts', () => {
    const dir = root({
      '2026-10-18_21-00': { 'cli-audit.json': JSON.stringify({ url: URL_A, v: 'old' }) },
      '2026-10-19_08-00': { 'audit-report.html': '<html>no data</html>' },
    });
    const { summary, out } = run(dir, 'none');

    expect(summary.source).toBe('cli-audit.json');
    expect(JSON.parse(readFileSync(out, 'utf8')).v).toBe('old');
  });

  test('a www, trailing-slash, or tracking-query variant of the same URL still matches', () => {
    const dir = root({
      '2026-10-19_08-00': {
        'audit-report.html': html({ url: 'https://example.com/post/?utm_source=x' }),
      },
    });
    const { summary } = run(dir, 'none');

    expect(summary.dir).toBe(`${join(dir, '2026-10-19_08-00')}/`);
  });

  test('no match prints a null dir and writes no file', () => {
    const dir = root({
      '2026-10-18_21-00': { 'audit-report.html': html({ url: 'https://searchunit.io/' }) },
    });
    const { summary } = run(dir, 'none');

    expect(summary).toEqual({ dir: null });
    expect(run(join(dir, 'missing'), 'none').summary).toEqual({ dir: null });
  });

  test('--checks-out writes the Checks rows, the language, and the item severities of the previous report', () => {
    const checks = [
      {
        slug: 'crux',
        result: 'not observed',
        evidence: 'proxy',
        basis: 'rule',
        plan: [],
        note: 'ok',
        factsHash: 'sha256:0123456789abcdef',
      },
    ];
    const wrong = [{ title: 'Title is long', severity: 'medium', text: 'x' }];
    const improve = [{ title: 'Optional: Add COOP', severity: 'low', text: 'y' }];
    const dir = root({
      '2026-10-19_08-00': {
        'audit-report.html': html({ url: URL_A }, { lang: 'pt-BR', checks, wrong, improve }),
      },
    });
    const checksOut = join(dir, 'previous-checks.json');
    const { summary } = run(dir, 'none', ['--checks-out', checksOut]);

    expect(summary.checks).toBe(1);
    expect(summary.rulesChanged).toBeNull();
    expect(JSON.parse(readFileSync(checksOut, 'utf8'))).toEqual({
      rulesVersion: null,
      lang: 'pt-BR',
      checks: [
        {
          slug: 'crux',
          result: 'not observed',
          evidence: 'proxy',
          basis: 'rule',
          note: 'ok',
          factsHash: 'sha256:0123456789abcdef',
        },
      ],
      items: [
        { title: 'Title is long', severity: 'medium' },
        { title: 'Optional: Add COOP', severity: 'low' },
      ],
    });
  });

  test('--checks-out keeps the rules version that the previous fill embedded', () => {
    const checks = [{ slug: 'crux', result: 'not observed', evidence: 'proxy', note: 'ok' }];
    const report = (version: string) =>
      root({
        '2026-10-19_08-00': { 'audit-report.html': html({ url: URL_A }, { checks }, version) },
      });

    for (const [version, changed] of [
      [rulesVersion(), false],
      ['sha256:000000000000', true],
    ] as const) {
      const dir = report(version);
      const checksOut = join(dir, 'previous-checks.json');
      const { summary } = run(dir, 'none', ['--checks-out', checksOut]);

      expect(summary.rulesChanged).toBe(changed);
      expect(JSON.parse(readFileSync(checksOut, 'utf8')).rulesVersion).toBe(version);
    }
  });

  test('a legacy folder has no Checks rows to write', () => {
    const dir = root({
      '2026-10-18_21-00': { 'cli-audit.json': JSON.stringify({ url: URL_A }) },
    });
    const checksOut = join(dir, 'previous-checks.json');
    const { summary } = run(dir, 'none', ['--checks-out', checksOut]);

    expect(summary.checks).toBe(0);
    expect(existsSync(checksOut)).toBe(false);
  });

  test('changedChecks and textHashMatches', () => {
    const page = (hash?: string) => ({ discovery: { auditedPage: { visibleTextSha256: hash } } });
    const withMain = (main: string, visible: string) => ({
      discovery: { auditedPage: { mainTextSha256: main, visibleTextSha256: visible } },
    });

    expect(textHashMatches(page('a'), page('a'))).toBe(true);
    expect(textHashMatches(page('a'), page('b'))).toBe(false);
    expect(textHashMatches(page(), page())).toBe(false);
    expect(textHashMatches(withMain('same', 'v1'), withMain('same', 'v2'))).toBe(true);
    expect(textHashMatches(withMain('m1', 'same'), withMain('m2', 'same'))).toBe(false);
    expect(
      changedChecks(
        [
          { slug: 'crux', result: 'not observed' },
          { slug: 'canonical', result: 'observed' },
        ],
        [
          { slug: 'crux', result: 'observed' },
          { slug: 'canonical', result: 'observed' },
          { slug: 'new-slug', result: 'observed' },
        ],
      ),
    ).toEqual([{ slug: 'crux', from: 'not observed', to: 'observed' }]);
  });

  test('an equal text hash never gives the cause "page change"', () => {
    const run = (hash: string, scores: number[], words: number) => ({
      kindScores: {
        overview: { value: scores[0] },
        geo: { value: scores[1] },
        seo: { value: scores[2] },
      },
      discovery: { auditedPage: { visibleTextSha256: hash, wordCount: words, title: 'T' } },
    });
    const before = run('a', [77, 57, 93], 329);
    const after = run('a', [75, 57, 89], 213);

    expect(deltaCause(before, after)).toBe('page unchanged; extraction or scoring changed');
    expect(deltaCause(before, run('b', [75, 57, 89], 213))).toBe('page change');
    expect(deltaCause(before, run('a', [77, 57, 93], 329))).toBe('no change');
    expect(hashState(before, after)).toBe('matches');
    expect(hashState(before, run('b', [1, 1, 1], 1))).toBe('changed');
    expect(hashState({}, after)).toBe('absent');
  });

  test('equal text hash with a score change is data freshness only when CrUX differs', () => {
    const run = (scores: number[], crux: unknown) => ({
      kindScores: {
        overview: { value: scores[0] },
        geo: { value: scores[1] },
        seo: { value: scores[2] },
      },
      discovery: { auditedPage: { visibleTextSha256: 'a', wordCount: 100, title: 'T' }, crux },
    });
    const before = run([77, 57, 93], { status: 'ok' });

    expect(deltaCause(before, run([75, 57, 89], { status: 'ok' }))).toBe(PAGE_UNCHANGED_CAUSE);
    expect(deltaCause(before, run([75, 57, 89], { status: 'changed' }))).toBe('data freshness');
    expect(deltaCause(run([77, 57, 93], null), run([75, 57, 89], { status: 'ok' }))).toBe(
      'data freshness',
    );
  });

  test('previousDiff holds the facts of the Previous run and Delta lines', () => {
    const page = (words: number, cliVersion?: string) => ({
      url: URL_A,
      ...(cliVersion ? { cliVersion } : {}),
      kindScores: { overview: { value: 75 }, geo: { value: 57 }, seo: { value: 89 } },
      blockers: [{ id: 'thin_content' }],
      discovery: {
        auditedPage: {
          visibleTextSha256: 'h',
          wordCount: words,
          title: 'T',
          headings: { h1: ['H'] },
          canonicalUrl: URL_A,
        },
      },
    });
    const diff = previousDiff('docs/x/', page(167, '0.0.1'), page(120, '0.0.2'), [
      { title: 'A', severity: 'low' },
    ]);

    expect(diff).toEqual({
      dir: 'docs/x/',
      hash: 'matches',
      readiness: {
        before: { overview: 75, geo: 57, seo: 89 },
        after: { overview: 75, geo: 57, seo: 89 },
      },
      delta: { overview: 0, geo: 0, seo: 0 },
      cause: 'page unchanged; extraction or scoring changed',
      blockersBefore: ['thin_content'],
      fields: {
        title: { before: 'T', after: 'T', same: true },
        h1: { before: 'H', after: 'H', same: true },
        words: { before: 167, after: 120, same: false },
        canonical: { before: URL_A, after: URL_A, same: true },
      },
      cliVersion: { before: '0.0.1', after: '0.0.2', changed: true },
      items: [{ title: 'A', severity: 'low' }],
    });
    expect(previousDiff('docs/x/', null, page(1))).toBeNull();
    expect(previousDiff('d/', page(1, '0.0.2'), page(1, '0.0.2'))?.cliVersion.changed).toBe(false);
  });

  test('--cli prints the diff and writes previous-diff.json, with no sentence', () => {
    const page = (words: number) => ({
      url: URL_A,
      kindScores: { overview: { value: 70 }, geo: { value: 60 }, seo: { value: 80 } },
      discovery: { auditedPage: { visibleTextSha256: 'h', wordCount: words } },
    });
    const dir = root({ '2026-10-19_08-00': { 'audit-report.html': html(page(329)) } });
    const cliFile = join(dir, 'now.json');

    writeFileSync(cliFile, JSON.stringify(page(213)));

    const { summary } = run(dir, 'none', ['--cli', cliFile]);

    expect(summary).not.toHaveProperty('previousLine');
    expect(summary).not.toHaveProperty('delta');
    expect(summary.diff.fields.words).toEqual({ before: 329, after: 213, same: false });
    expect(summary.diff.cause).toBe('page unchanged; extraction or scoring changed');
    expect(JSON.parse(readFileSync(join(dir, 'previous-diff.json'), 'utf8'))).toEqual(summary.diff);

    const diffOut = join(dir, 'custom-diff.json');

    run(dir, 'none', ['--cli', cliFile, '--diff-out', diffOut]);
    expect(JSON.parse(readFileSync(diffOut, 'utf8')).dir).toBe(summary.diff.dir);
  });

  test('--cli with no previous run prints a null diff', () => {
    const dir = root({});
    const cliFile = join(dir, 'now.json');

    writeFileSync(cliFile, JSON.stringify({ url: URL_A }));

    const { summary } = run(dir, 'none', ['--cli', cliFile]);

    expect(summary).toEqual({ dir: null, diff: null });
    expect(JSON.parse(readFileSync(join(dir, 'previous-diff.json'), 'utf8'))).toBeNull();
  });
});
