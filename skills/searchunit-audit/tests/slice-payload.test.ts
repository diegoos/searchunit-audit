import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  findingSlugMatcher,
  workstreamSections,
  workstreamSlugs,
} from '../scripts/audit-sections.mjs';
import { pick, textExcerpts } from '../scripts/slice-payload.mjs';

const SCRIPT = new URL('../scripts/slice-payload.mjs', import.meta.url).pathname;

type Payload = Record<string, any>;

function payload(): Payload {
  return {
    command: 'audit',
    url: 'https://www.example.com/post',
    blockers: [{ id: 'thin_content', component: 'content_quality', cap: 35 }],
    findings: [
      {
        id: 'meta:title',
        severity: 'warn',
        title: 'Title',
        detail: 'too short',
        code: 'meta.title.length',
        data: { length: 12, min: 50, max: 60 },
      },
      { id: 'security:x-frame-options', severity: 'fail', title: 'XFO', detail: 'missing' },
      { id: 'content:landmarks', severity: 'info', title: 'Landmarks', detail: 'no nav' },
      { id: 'meta:viewport', severity: 'pass', title: 'Viewport', detail: 'ok' },
      { id: 'unknown:check', severity: 'warn', title: 'Unknown', detail: 'x' },
    ],
    seo: { findings: ['duplicate'] },
    discovery: {
      pageKind: 'article',
      securityHeaders: { x_frame_options: null },
      crawlerAccess: { crawlers: [{ bot: 'GPTBot', status: 'allowed' }] },
      renderedPage: { status: 'ok', mainText: 'Rendered text.' },
      sitemap: { fetchStatus: 'present', urls: ['https://www.example.com/a'] },
      auditedPage: {
        url: 'https://www.example.com/post',
        title: 'Post',
        wordCount: 900,
        jsRenderingRisk: { isLikelyCsr: false },
        mainText: 'Main text of the post.',
        citability: { blocks: [{ text: 'Block' }] },
        headings: { h1: ['Post'], h2: [] },
        internalLinks: [{ href: '/a', text: 'A' }],
      },
    },
  };
}

function run(cli: Payload, files: Record<string, unknown> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'su-slice-'));

  writeFileSync(join(dir, 'cli-audit.json'), JSON.stringify(cli));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), JSON.stringify(content));
  }

  const result = spawnSync('node', [SCRIPT, '--work', dir], { encoding: 'utf8', timeout: 10_000 });
  const read = (name: string) =>
    JSON.parse(readFileSync(join(dir, 'packets', `${name}.json`), 'utf8'));

  return { result, read, summary: result.status === 0 ? JSON.parse(result.stdout) : null };
}

describe('audit-sections', () => {
  test('every workstream slug belongs to one section', () => {
    const sections = workstreamSections();
    const owned = sections.flatMap((section) => section.slugs);

    expect(new Set(owned).size).toBe(owned.length);
    expect(owned.sort()).toEqual([...workstreamSlugs()].sort());
  });

  test('an exact id wins over a pattern, and a longer pattern over a shorter one', () => {
    const slugOf = findingSlugMatcher();

    expect(slugOf('meta:og_url')).toBe('canonical');
    expect(slugOf('meta:og_title')).toBe('social-tags');
    expect(slugOf('schema:0:sameas_1')).toBe('same-as');
    expect(slugOf('schema:0:required_props')).toBe('schema-inventory');
    expect(slugOf('robots:unsupported_fields')).toBe('http-status-robots');
    expect(slugOf('blocker:thin_content')).toBe('thin-pages');
    expect(slugOf('nothing:here')).toBeNull();
  });
});

describe('pick', () => {
  test('copies nested paths and leaves the source unchanged', () => {
    const source = { a: { b: { c: 1, d: 2 }, e: 3 } };
    const out = pick(source, ['a.b', 'a.b.c', 'a.missing']);

    out.a.b.c = 9;
    expect(out).toEqual({ a: { b: { c: 9, d: 2 } } });
    expect(source.a.b.c).toBe(1);
  });
});

describe('textExcerpts', () => {
  const page = (mainText: string, extra: Payload = {}) => ({
    discovery: { auditedPage: { mainText, headings: { h1: ['Acme Widgets'] }, ...extra } },
  });

  test('keeps the start of the text, cut at a word, with whitespace collapsed', () => {
    const excerpts = textExcerpts(page(`Hello\n\n  world ${'word '.repeat(400)}`));

    expect(excerpts.head.startsWith('Hello world word')).toBe(true);
    expect(excerpts.head.length).toBeLessThanOrEqual(1500);
    expect(excerpts.head.endsWith('word')).toBe(true);
    expect(excerpts.mainTextChars).toBeGreaterThan(1500);
  });

  test('keeps the sentences that name a schema entity or the H1', () => {
    const excerpts = textExcerpts(
      page('Acme widgets ship fast. Other text here. The Widget Pro costs R$ 10,00! Bye.', {
        structuredData: { blocks: [{ name: 'Widget Pro', headline: null }, { name: 'X' }] },
      }),
    );

    expect(excerpts.terms).toEqual(['widget pro', 'acme widgets']);
    expect(excerpts.termSentences).toEqual([
      'Acme widgets ship fast.',
      'The Widget Pro costs R$ 10,00!',
    ]);
  });

  test('an empty main text gives empty excerpts', () => {
    expect(textExcerpts({})).toEqual({
      head: '',
      terms: [],
      termSentences: [],
      mainTextChars: 0,
      mainTextTruncated: null,
    });
  });
});

describe('slice-payload', () => {
  test('writes one packet per auditor and verifier, and prints the summary', () => {
    const { result, summary } = run(payload());

    expect(result.status).toBe(0);
    expect(Object.keys(summary.packets).sort()).toEqual(
      [
        'machine',
        'on-page',
        'page-text',
        'verify-on-page',
        'verify-page-text',
        'verify-technical',
      ].sort(),
    );
    expect(summary.rules['workstreams.md#Shared order']).toHaveLength(2);
    expect(summary.rules['user-report.md#Severity']).toHaveLength(2);
    expect(summary.unmapped).toEqual(['unknown:check']);
  });

  test('a packet keeps the fields and CLI checks of its sections only', () => {
    const { read } = run(payload());
    const machine = read('machine');
    const pageText = read('page-text');

    expect(machine.payload.discovery.securityHeaders).toEqual({ x_frame_options: null });
    expect(machine.payload.seo).toBeUndefined();
    expect(machine.payload.discovery.auditedPage.citability).toBeUndefined();
    expect(machine.payload.discovery.auditedPage.mainText).toBeUndefined();
    expect(machine.textExcerpts.head).toBe('Main text of the post.');
    expect(pageText.payload.discovery.auditedPage.mainText).toBe('Main text of the post.');
    expect(pageText.textExcerpts).toBeUndefined();
    expect(pageText.judge).toContain('ecommerce-product');
    expect(machine.cliChecks.map((check: Payload) => check.id)).toEqual([
      'security:x-frame-options',
      'unknown:check',
    ]);
    expect(pageText.payload.discovery.auditedPage.citability).toEqual({
      blocks: [{ text: 'Block' }],
    });
    expect(pageText.payload.discovery.securityHeaders).toBeUndefined();
    expect(pageText.payload.discovery.sitemap.urls).toEqual({
      urlCount: 1,
      sample: ['https://www.example.com/a'],
      urlsTruncated: false,
    });
    expect(pageText.cliChecks.map((check: Payload) => check.id)).toEqual(['blocker:thin_content']);
    expect(read('on-page').cliChecks.map((check: Payload) => [check.id, check.mustCover])).toEqual([
      ['meta:title', true],
      ['content:landmarks', false],
    ]);
  });

  test('a prefilled slug leaves the judge list and keeps its row', () => {
    const prefill = [
      {
        slug: 'title-length-uniqueness',
        result: 'observed',
        evidence: 'direct',
        basis: 'rule',
        reasonCode: 'title-length-uniqueness.out-of-band',
        facts: { length: 12, band: [50, 60], repeatedOn: [] },
        mention: ['12', '50-60'],
        factsHash: 'sha256:0123456789abcdef',
      },
    ];
    const { read } = run(payload(), { 'checks-prefill.json': prefill });
    const onPage = read('on-page');

    expect(onPage.judge).not.toContain('title-length-uniqueness');
    expect(onPage.judge).toContain('hidden-text');
    expect(onPage.prefill).toEqual(prefill);
    expect(read('machine').prefill).toEqual([]);
  });

  test('a previous-run row stays in the judge list as a start value', () => {
    const prefill = [
      {
        slug: 'hidden-text',
        result: 'not observed',
        evidence: 'direct',
        basis: 'previous',
        reasonCode: 'previous.same-text',
        facts: { visibleTextSha256: 'abc' },
        mention: [],
        factsHash: 'sha256:fedcba9876543210',
        previous: { note: 'Old note.', factsHash: null, lang: 'en' },
      },
    ];
    const onPage = run(payload(), { 'checks-prefill.json': prefill }).read('on-page');

    expect(onPage.judge).toContain('hidden-text');
    expect(onPage.prefill).toEqual(prefill);
  });

  test('a CLI check carries the finding code and data, and omits them when absent', () => {
    const { read } = run(payload());
    const title = read('on-page').cliChecks.find((check: Payload) => check.id === 'meta:title');
    const landmarks = read('on-page').cliChecks.find(
      (check: Payload) => check.id === 'content:landmarks',
    );
    const blocker = read('page-text').cliChecks[0];

    expect(title).toMatchObject({
      code: 'meta.title.length',
      data: { length: 12, min: 50, max: 60 },
    });
    expect(landmarks).not.toHaveProperty('code');
    expect(landmarks).not.toHaveProperty('data');
    expect(blocker).not.toHaveProperty('code');
  });

  test('the rendered text stays out unless the HTML is a shell', () => {
    expect(run(payload()).read('machine').payload.discovery.renderedPage).toEqual({
      status: 'ok',
    });

    const shell = payload();

    shell.discovery.auditedPage.jsRenderingRisk.isLikelyCsr = true;
    expect(run(shell).read('on-page').payload.discovery.renderedPage.mainText).toBe(
      'Rendered text.',
    );
  });

  test('context payloads add their page fields, and the content packet adds their text', () => {
    const context = {
      url: 'https://www.example.com/author',
      scores: { overall: 50 },
      discovery: { auditedPage: { title: 'Author', mainText: 'Bio text.', images: { items: [] } } },
    };
    const { read } = run(payload(), { 'cli-seo-1.json': context });

    expect(read('machine').context).toEqual([
      {
        file: 'cli-seo-1.json',
        url: 'https://www.example.com/author',
        scores: { overall: 50 },
        discovery: { auditedPage: { title: 'Author' } },
      },
    ]);
    expect(read('page-text').context[0].discovery.auditedPage.mainText).toBe('Bio text.');
  });

  test('a missing cli-audit.json exits 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'su-slice-'));
    const result = spawnSync('node', [SCRIPT, '--work', dir], { encoding: 'utf8' });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cannot slice');
  });

  test('verifier packet keeps prefilled judgment slugs and embeds audited GSC slice', () => {
    const prefill = [
      {
        slug: 'html-lang',
        result: 'not observed',
        evidence: 'direct',
        basis: 'rule',
        reasonCode: 'html-lang.matches',
        facts: { lang: 'pt-BR' },
        mention: ['pt-BR'],
        factsHash: 'sha256:0123456789abcdef',
      },
      {
        slug: 'viewport',
        result: 'not observed',
        evidence: 'direct',
        basis: 'rule',
        reasonCode: 'viewport.present',
        facts: { viewport: true },
        mention: [],
        factsHash: 'sha256:fedcba9876543210',
      },
    ];
    const gscPerf = {
      property: 'sc-domain:example.com',
      range: { startDate: '2026-11-01', endDate: '2026-11-28' },
      pageQueries: {
        pages: [
          {
            url: 'https://www.example.com/post',
            rows: [{ keys: ['test query'], clicks: 10, impressions: 100, position: 2.1 }],
          },
          {
            url: 'https://www.example.com/other',
            rows: [{ keys: ['other'], clicks: 5, impressions: 50, position: 4.0 }],
          },
        ],
      },
      sampledPages: {
        rows: [
          { keys: ['https://www.example.com/post'], clicks: 10, impressions: 100, position: 2.1 },
          { keys: ['https://www.example.com/other'], clicks: 5, impressions: 50, position: 4.0 },
        ],
      },
    };
    const { read } = run(payload(), {
      'checks-prefill.json': prefill,
      'gsc-performance.json': gscPerf,
    });
    const verifyOnPage = read('verify-on-page');
    const onPage = read('on-page');

    expect(verifyOnPage.prefill.map((r: Payload) => r.slug)).toEqual(['html-lang']);
    expect(onPage.gsc.pageQueries.pages).toHaveLength(1);
    expect(onPage.gsc.pageQueries.pages[0].url).toBe('https://www.example.com/post');
    expect(onPage.gsc.sampledPages.rows).toHaveLength(1);
    expect(verifyOnPage.gsc.pageQueries.pages).toHaveLength(1);
    expect(read('page-text').gsc).toBeUndefined();
  });
});
