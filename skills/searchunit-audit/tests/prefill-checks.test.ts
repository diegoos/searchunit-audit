import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { factsHash, MECHANICAL_SLUGS } from '../scripts/audit-vocabulary.mjs';
import { contextFacts, prefillChecks } from '../scripts/prefill-checks.mjs';

const SCRIPT = new URL('../scripts/prefill-checks.mjs', import.meta.url).pathname;

interface Row {
  slug: string;
  result: string;
  evidence: string;
  basis: string;
  reasonCode: string;
  facts: Record<string, any>;
  mention: string[];
  factsHash: string;
  previous?: { note: string | null; factsHash: string | null; lang: string | null };
}

type Payload = Record<string, any>;

/** A payload where the CLI decides most mechanical slugs. Each test changes one part of it. */
function payload(): Payload {
  return {
    command: 'audit',
    url: 'https://www.example.com/post',
    findings: [
      { id: 'discovery:redirects', severity: 'pass' },
      { id: 'content:url-structure', severity: 'info' },
      { id: 'meta:charset', severity: 'pass' },
    ],
    blockers: [],
    cruxApiKeyAvailable: false,
    lighthouse: { status: 'skipped', reason: 'binary-missing' },
    discovery: {
      siteType: 'publisher',
      sitemap: {
        fetchStatus: 'present',
        audited_url_listed: true,
        coverage: 'complete',
        filesRead: 1,
      },
      mobilePage: null,
      mobileFetchError: 'timeout',
      auditedPage: {
        title: 'Widgets for teams',
        viewport: false,
        byteLength: 1000,
        hasSpeakable: false,
        pageKind: 'article',
        siteType: 'publisher',
        headings: { h1Count: 0, h1ElementCount: 1, h2: [], h3: [], outline: [] },
        contentSignals: { question_heading_count: 0 },
        structuredData: { types: ['Article'] },
        markupFormats: { microdata_types: [], rdfa_types: [], jsonld_blocks_missing_type: 0 },
        pagination: {},
        hreflangLinks: [],
        headerHreflang: [],
        social: {
          openGraph: {
            title: 'Widgets for teams',
            image: 'https://www.example.com/og.png',
            type: 'article',
          },
          twitter: { card: 'summary' },
        },
      },
    },
  };
}

/** Runs the script on the payload in a temp dir, with `files` next to it, and returns the rows. */
function prefill(
  cli: Record<string, unknown>,
  extraArgs: string[] = [],
  files: Record<string, unknown> = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'su-prefill-'));
  const cliPath = join(dir, 'cli-audit.json');

  writeFileSync(cliPath, JSON.stringify(cli));

  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), JSON.stringify(content));
  }

  const result = spawnSync('node', [SCRIPT, '--cli', cliPath, ...extraArgs], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  const outPath = join(dir, 'checks-prefill.json');
  const rows: Row[] | null = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : null;

  return { status: result.status, stderr: result.stderr, stdout: result.stdout, rows, dir };
}

function rowFor(rows: Row[] | null, slug: string): Row | undefined {
  return rows?.find((row) => row.slug === slug);
}

function withPage(change: Record<string, unknown>, cli = payload()): Payload {
  return {
    ...cli,
    discovery: { ...cli.discovery, auditedPage: { ...cli.discovery.auditedPage, ...change } },
  };
}

function withDiscovery(change: Record<string, unknown>): Payload {
  return { ...payload(), discovery: { ...payload().discovery, ...change } };
}

const { status: PAGE_STATUS, rows: PAGE_ROWS } = prefill(payload());

describe('prefill-checks decides the slugs the payload decides', () => {
  test('the payload writes a file', () => {
    expect(PAGE_STATUS).toBe(0);
    expect(PAGE_ROWS?.length).toBeGreaterThan(0);
  });

  test.each([
    ['viewport', { result: 'observed', evidence: 'direct', reasonCode: 'viewport.missing' }],
    [
      'redirects',
      {
        result: 'not observed',
        reasonCode: 'redirects.not-flagged',
        facts: { finding: { id: 'discovery:redirects', level: 'pass' } },
        mention: ['discovery:redirects'],
      },
    ],
    ['sitemap-url', { result: 'not observed', reasonCode: 'sitemap-url.listed' }],
    [
      'html-bytes',
      {
        result: 'not observed',
        reasonCode: 'html-bytes.under-limit',
        facts: { byteLength: 1000, limitBytes: 2097152, charsetFlagged: false },
        mention: ['1000'],
      },
    ],
    ['speakable', { result: 'observed', reasonCode: 'speakable.missing' }],
    [
      'crux',
      {
        result: 'insufficient',
        reasonCode: 'crux.no-key',
        facts: { cruxApiKeyAvailable: false },
        mention: ['cruxApiKeyAvailable'],
      },
    ],
    [
      'lighthouse-lab',
      {
        result: 'insufficient',
        evidence: 'insufficient',
        reasonCode: 'lighthouse-lab.not-run',
        facts: { status: 'skipped', reason: 'binary-missing' },
        mention: ['skipped', 'binary-missing'],
      },
    ],
    [
      'mobile-parity',
      {
        result: 'insufficient',
        reasonCode: 'mobile-parity.no-snapshot',
        facts: { mobileFetchError: 'timeout' },
        mention: ['timeout'],
      },
    ],
    [
      'pagination',
      {
        result: 'not observed',
        reasonCode: 'pagination.no-links',
        facts: { pageKind: 'article', next: null, prev: null },
      },
    ],
    ['hreflang', { result: 'not observed', reasonCode: 'hreflang.no-markup' }],
    [
      'h1-text',
      {
        result: 'observed',
        reasonCode: 'h1-text.empty',
        facts: { h1Count: 0, h1ElementCount: 1 },
      },
    ],
    [
      'question-headings',
      {
        result: 'not observed',
        reasonCode: 'question-headings.none',
        facts: { questionHeadings: 0, headingsRead: 0 },
      },
    ],
    [
      'schema-inventory',
      {
        result: 'not observed',
        reasonCode: 'schema-inventory.present',
        facts: { types: ['Article'] },
      },
    ],
    ['social-tags', { result: 'not observed', reasonCode: 'social-tags.complete' }],
    ['llms-txt', { result: 'not observed', reasonCode: 'llms-txt.not-flagged' }],
    [
      'url-structure',
      {
        result: 'observed',
        reasonCode: 'url-structure.flagged',
        mention: ['content:url-structure', 'info'],
      },
    ],
    ['backlinks', { result: 'insufficient', reasonCode: 'backlinks.no-source', facts: {} }],
    ['crawl-logs', { result: 'insufficient', reasonCode: 'crawl-logs.no-logs' }],
    [
      'observed-citations',
      { result: 'insufficient', reasonCode: 'observed-citations.no-platform-test' },
    ],
    ['conversions', { result: 'insufficient', reasonCode: 'conversions.no-analytics' }],
    [
      'gbp-nap',
      {
        result: 'not applicable',
        reasonCode: 'gbp-nap.not-local',
        facts: { siteType: 'publisher' },
        mention: ['publisher'],
      },
    ],
  ])('%s has the expected row', (slug, expected) => {
    expect(rowFor(PAGE_ROWS, slug)).toMatchObject(expected);
  });

  test('only slugs from MECHANICAL_SLUGS (and partial rules) are written', () => {
    const allowed = new Set<string>([
      ...MECHANICAL_SLUGS,
      'measurement',
      'citability-answer-block',
      'http-status-robots',
      'canonical',
      'js-rendering',
      'html-lang',
      'schema-deprecated',
      'ecommerce-product',
      'local-readiness',
    ]);

    for (const row of PAGE_ROWS ?? []) {
      expect(allowed.has(row.slug)).toBe(true);
    }
  });

  test('each row is data: the contract fields, basis rule, and no note', () => {
    for (const row of PAGE_ROWS ?? []) {
      expect(Object.keys(row).sort()).toEqual([
        'basis',
        'evidence',
        'facts',
        'factsHash',
        'mention',
        'reasonCode',
        'result',
        'slug',
      ]);
      expect(row).not.toHaveProperty('note');
      expect(row.basis).toBe('rule');
      expect(row.reasonCode).toMatch(new RegExp(`^${row.slug}\\.[a-z0-9]+(-[a-z0-9]+)*$`));
      expect(row.mention.length).toBeLessThanOrEqual(4);
      for (const token of row.mention) expect(typeof token).toBe('string');
    }
  });

  test('factsHash hashes the slug, result, evidence, reason code, and facts', () => {
    for (const row of PAGE_ROWS ?? []) {
      const { slug, result, evidence, reasonCode, facts } = row;

      expect(row.factsHash).toBe(factsHash({ slug, result, evidence, reasonCode, facts }));
      expect(row.factsHash).toMatch(/^sha256:[0-9a-f]{16}$/);
    }
  });

  test('the same inputs give the same factsHash, and a changed fact gives another', () => {
    const again = prefillChecks(payload());
    const hashes = (rows: Row[]) => rows.map((row) => [row.slug, row.factsHash]);

    expect(hashes(again)).toEqual(hashes(PAGE_ROWS ?? []));
    expect(rowFor(prefillChecks(withPage({ byteLength: 2000 })), 'html-bytes')?.factsHash).not.toBe(
      rowFor(again, 'html-bytes')?.factsHash,
    );
  });
});

describe('prefill-checks leaves undecided slugs out', () => {
  test.each([
    [
      'html-bytes is undecided above 2 MiB with no blocker',
      withPage({ byteLength: 3 * 1024 * 1024 }),
      'html-bytes',
    ],
    [
      'a local-business site type leaves gbp-nap to the intake',
      withDiscovery({ siteType: 'local-business' }),
      'gbp-nap',
    ],
    [
      'pagination is undecided when a next link is present',
      withPage({ pagination: { next: 'https://www.example.com/post/2' } }),
      'pagination',
    ],
    [
      'hreflang is undecided when the page has hreflang markup',
      withPage({ hreflangLinks: [{ lang: 'en', href: 'https://www.example.com/post' }] }),
      'hreflang',
    ],
    [
      'question-headings is undecided when the payload cut the heading list',
      withPage({
        headings: {
          h1Count: 1,
          h1ElementCount: 1,
          h2: ['Pricing'],
          h3: [],
          h2Count: 3,
          h3Count: 0,
        },
      }),
      'question-headings',
    ],
    [
      'schema-inventory is undecided with no JSON-LD and no ok render',
      withPage({ structuredData: { types: [], blocks: [] } }),
      'schema-inventory',
    ],
    [
      'an unknown business type leaves gbp-nap to the worker',
      withDiscovery({ siteType: 'Undefined' }),
      'gbp-nap',
    ],
    [
      'heading-hierarchy past the 60-heading outline cut',
      withPage({
        headings: {
          h1Count: 1,
          h1ElementCount: 1,
          h2: [],
          h3: [],
          outline: Array.from({ length: 60 }, () => ({ level: 2 })),
        },
      }),
      'heading-hierarchy',
    ],
    ['viewport with no boolean', withPage({ viewport: undefined }), 'viewport'],
    [
      'lighthouse-lab with no Lighthouse run',
      { ...payload(), lighthouse: undefined },
      'lighthouse-lab',
    ],
  ])('%s', (_, cli, slug) => {
    expect(rowFor(prefill(cli).rows, slug)).toBeUndefined();
  });
});

type ObservedCase = [string, Payload, string, Partial<Row>];

const NO_OG_IMAGE = {
  social: {
    openGraph: { title: 'Widgets for teams', image: null, type: 'article' },
    twitter: { card: 'summary' },
  },
};

const OBSERVED_CASES: ObservedCase[] = [
  [
    'a viewport meta tag is not observed',
    withPage({ viewport: true }),
    'viewport',
    { result: 'not observed', reasonCode: 'viewport.present', facts: { viewport: true } },
  ],
  [
    'a Speakable node is not observed',
    withPage({ hasSpeakable: true }),
    'speakable',
    { result: 'not observed', reasonCode: 'speakable.present' },
  ],
  [
    'crux is observed only with the poor_core_web_vitals blocker',
    { ...withPage({}), cruxApiKeyAvailable: true, blockers: [{ id: 'poor_core_web_vitals' }] },
    'crux',
    {
      result: 'observed',
      evidence: 'direct',
      reasonCode: 'crux.poor-cwv-blocker',
      mention: ['blocker:poor_core_web_vitals'],
    },
  ],
  [
    'crux is insufficient when the CLI skipped CrUX with a key, as on a loopback URL',
    {
      ...withDiscovery({ crux: { status: 'skipped', results: [], errors: [] } }),
      cruxApiKeyAvailable: true,
    },
    'crux',
    {
      result: 'insufficient',
      evidence: 'insufficient',
      reasonCode: 'crux.skipped',
      facts: { status: 'skipped' },
      mention: ['discovery.crux'],
    },
  ],
  [
    'skipped CrUX carries the CLI error codes when the payload has them',
    {
      ...withDiscovery({
        crux: { status: 'skipped', results: [], errors: ['x'], errorCodes: ['loopback'] },
      }),
      cruxApiKeyAvailable: true,
    },
    'crux',
    { reasonCode: 'crux.skipped', facts: { status: 'skipped', errorCodes: ['loopback'] } },
  ],
  [
    'meta:og_url belongs to canonical, so it does not flag social-tags',
    { ...payload(), findings: [{ id: 'meta:og_url', severity: 'warn' }] },
    'social-tags',
    {
      result: 'not observed',
      reasonCode: 'social-tags.complete',
      facts: { missing: [], flagged: [] },
    },
  ],
  [
    'an og:title that differs from the title is observed',
    withPage({
      social: {
        openGraph: { title: 'Other', image: 'https://www.example.com/og.png', type: 'article' },
        twitter: { card: 'summary' },
      },
    }),
    'social-tags',
    {
      result: 'observed',
      reasonCode: 'social-tags.og-title-differs',
      facts: { missing: [], flagged: [], ogTitle: 'Other', title: 'Widgets for teams' },
      mention: ['og:title'],
    },
  ],
  [
    'a missing sitemap file is not observed',
    withDiscovery({ sitemap: { fetchStatus: 'missing' } }),
    'sitemap-url',
    {
      result: 'not observed',
      reasonCode: 'sitemap-url.missing',
      facts: { fetchStatus: 'missing' },
      mention: ['fetchStatus'],
    },
  ],
  [
    'a failed sitemap fetch is insufficient',
    withDiscovery({ sitemap: { fetchStatus: 'error' } }),
    'sitemap-url',
    { result: 'insufficient', evidence: 'insufficient', reasonCode: 'sitemap-url.fetch-error' },
  ],
  [
    'a sitemap that is missing from the audited URL is observed',
    withDiscovery({
      sitemap: {
        fetchStatus: 'present',
        audited_url_listed: false,
        coverage: 'complete',
        filesRead: 1,
      },
    }),
    'sitemap-url',
    {
      result: 'observed',
      evidence: 'direct',
      reasonCode: 'sitemap-url.not-listed',
      facts: { auditedUrlListed: false, coverage: 'complete', filesRead: 1 },
    },
  ],
  [
    'a partial sitemap read is insufficient',
    withDiscovery({
      sitemap: {
        fetchStatus: 'present',
        audited_url_listed: false,
        coverage: 'partial',
        filesRead: 25,
      },
    }),
    'sitemap-url',
    {
      result: 'insufficient',
      evidence: 'insufficient',
      reasonCode: 'sitemap-url.partial',
      facts: { coverage: 'partial', filesRead: 25 },
      mention: ['25'],
    },
  ],
  [
    'a warn on discovery:sitemap-indexable is observed',
    { ...payload(), findings: [{ id: 'discovery:sitemap-indexable', severity: 'warn' }] },
    'sitemap-url',
    {
      result: 'observed',
      evidence: 'direct',
      reasonCode: 'sitemap-url.listed-not-indexable',
      mention: ['discovery:sitemap-indexable'],
    },
  ],
  [
    'a warn on discovery:redirects is observed, with the CLI code and data',
    {
      ...payload(),
      findings: [
        {
          id: 'discovery:redirects',
          severity: 'warn',
          code: 'discovery.redirects.chain',
          data: { hops: 3 },
        },
      ],
    },
    'redirects',
    {
      result: 'observed',
      reasonCode: 'redirects.chain',
      facts: {
        finding: {
          id: 'discovery:redirects',
          level: 'warn',
          code: 'discovery.redirects.chain',
          data: { hops: 3 },
        },
      },
    },
  ],
  [
    'a listing page with no pagination links is observed',
    withPage({ pageKind: 'listing', pagination: {} }),
    'pagination',
    { result: 'observed', reasonCode: 'pagination.listing-no-links' },
  ],
  [
    'a meta:hreflang warn is observed',
    { ...payload(), findings: [{ id: 'meta:hreflang', severity: 'warn' }] },
    'hreflang',
    { result: 'observed', reasonCode: 'hreflang.flagged', mention: ['meta:hreflang'] },
  ],
  [
    'a failed Lighthouse run is insufficient with its reason',
    { ...payload(), lighthouse: { status: 'error', reason: 'timeout' } },
    'lighthouse-lab',
    {
      reasonCode: 'lighthouse-lab.not-run',
      facts: { status: 'error', reason: 'timeout' },
      mention: ['error', 'timeout'],
    },
  ],
  [
    'a Lighthouse run with no failed audits is not observed, lab',
    { ...payload(), lighthouse: { status: 'ok', failedAudits: [] } },
    'lighthouse-lab',
    { result: 'not observed', evidence: 'lab', reasonCode: 'lighthouse-lab.no-failed-audits' },
  ],
  [
    'a Lighthouse run with failed audits lists their ids',
    {
      ...payload(),
      lighthouse: {
        status: 'ok',
        failedAudits: [{ id: 'unsized-images' }, { id: 'uses-webp-images' }],
      },
    },
    'lighthouse-lab',
    {
      result: 'observed',
      evidence: 'lab',
      reasonCode: 'lighthouse-lab.failed-audits',
      facts: { status: 'ok', failedAudits: ['unsized-images', 'uses-webp-images'] },
      mention: ['unsized-images', 'uses-webp-images'],
    },
  ],
  [
    'a heading-order finding makes heading-hierarchy observed',
    {
      ...payload(),
      findings: [...payload().findings, { id: 'content:heading-order', severity: 'warn' }],
    },
    'heading-hierarchy',
    {
      result: 'observed',
      reasonCode: 'heading-hierarchy.skipped-level',
      mention: ['content:heading-order'],
    },
  ],
  [
    'heading levels in order are not observed',
    payload(),
    'heading-hierarchy',
    {
      result: 'not observed',
      reasonCode: 'heading-hierarchy.in-order',
      facts: { finding: { id: 'content:heading-order', level: null } },
    },
  ],
  [
    'no H1 element is observed',
    withPage({ headings: { h1Count: 0, h1ElementCount: 0, h2: [], h3: [] } }),
    'h1-text',
    { result: 'observed', reasonCode: 'h1-text.no-element' },
  ],
  [
    'two H1 texts are observed, with the count',
    withPage({ headings: { h1Count: 2, h1ElementCount: 2, h2: [], h3: [] } }),
    'h1-text',
    { result: 'observed', reasonCode: 'h1-text.multiple', mention: ['2'] },
  ],
  [
    'one H1 with text is not observed',
    withPage({ headings: { h1Count: 1, h1ElementCount: 1, h2: [], h3: [] } }),
    'h1-text',
    { result: 'not observed', reasonCode: 'h1-text.one' },
  ],
  [
    'a null Open Graph field makes social-tags observed',
    withPage(NO_OG_IMAGE),
    'social-tags',
    {
      result: 'observed',
      reasonCode: 'social-tags.missing',
      facts: { missing: ['og:image'], flagged: [] },
      mention: ['og:image'],
    },
  ],
  [
    'a missing social tag lists the flagged CLI ids, and meta:og_url stays out',
    {
      ...withPage(NO_OG_IMAGE),
      findings: [
        { id: 'meta:og_image', severity: 'warn' },
        { id: 'meta:og_url', severity: 'warn' },
      ],
    },
    'social-tags',
    {
      result: 'observed',
      reasonCode: 'social-tags.missing',
      facts: { missing: ['og:image'], flagged: ['meta:og_image'] },
      mention: ['og:image', 'meta:og_image'],
    },
  ],
  [
    'social tag findings that warn or fail name their ids',
    {
      ...payload(),
      findings: [
        { id: 'meta:og_image', severity: 'warn' },
        { id: 'meta:twitter_card', severity: 'fail' },
      ],
    },
    'social-tags',
    {
      result: 'observed',
      reasonCode: 'social-tags.flagged',
      facts: { missing: [], flagged: ['meta:og_image', 'meta:twitter_card'] },
      mention: ['meta:og_image', 'meta:twitter_card'],
    },
  ],
  [
    'an llms.txt warn is observed with its id',
    { ...payload(), findings: [{ id: 'llms:sections', severity: 'warn' }] },
    'llms-txt',
    {
      result: 'observed',
      reasonCode: 'llms-txt.flagged',
      facts: { flagged: ['llms:sections'] },
      mention: ['llms:sections'],
    },
  ],
  [
    'a question heading ending with ? is not observed, with its count',
    withPage({
      headings: {
        h1Count: 1,
        h1ElementCount: 1,
        h2: ['Why choose us?'],
        h3: [],
        h2Count: 1,
        h3Count: 0,
      },
    }),
    'question-headings',
    {
      result: 'not observed',
      reasonCode: 'question-headings.present',
      facts: { questionHeadings: 1, headingsRead: 1 },
      mention: ['1'],
    },
  ],
  [
    'an empty H2 does not cut the heading list, so the row is decided',
    withPage({
      headings: {
        h1Count: 1,
        h1ElementCount: 1,
        h2: ['Pricing'],
        h3: [],
        h2Count: 2,
        h2NonEmpty: 1,
        h3Count: 0,
        h3NonEmpty: 0,
      },
    }),
    'question-headings',
    { result: 'not observed', reasonCode: 'question-headings.none' },
  ],
  [
    'no JSON-LD in the HTML or the ok render makes schema-inventory observed',
    withPage(
      { structuredData: { types: [], blocks: [] } },
      withDiscovery({ renderedPage: { status: 'ok', structuredDataTypes: [] } }),
    ),
    'schema-inventory',
    {
      result: 'observed',
      reasonCode: 'schema-inventory.none',
      facts: { types: [], renderedTypes: [] },
    },
  ],
  [
    'a JSON-LD type only in the ok render keeps schema-inventory not observed',
    withPage(
      { structuredData: { types: [], blocks: [] } },
      withDiscovery({ renderedPage: { status: 'ok', structuredDataTypes: ['Article'] } }),
    ),
    'schema-inventory',
    {
      result: 'not observed',
      reasonCode: 'schema-inventory.rendered-only',
      facts: { types: [], renderedTypes: ['Article'] },
    },
  ],
  [
    'a JSON-LD block with no @type makes schema-inventory observed',
    withPage({
      markupFormats: { microdata_types: [], rdfa_types: [], jsonld_blocks_missing_type: 1 },
    }),
    'schema-inventory',
    {
      result: 'observed',
      reasonCode: 'schema-inventory.missing-type',
      facts: { types: ['Article'], jsonldBlocksMissingType: 1 },
      mention: ['@type', '1'],
    },
  ],
  [
    'Microdata types that share no type with JSON-LD are observed',
    withPage({
      markupFormats: {
        microdata_types: ['Product'],
        rdfa_types: [],
        jsonld_blocks_missing_type: 0,
      },
    }),
    'schema-inventory',
    {
      result: 'observed',
      reasonCode: 'schema-inventory.format-mismatch',
      facts: { types: ['Article'], otherTypes: ['Product'] },
    },
  ],
  [
    'a mobile snapshot that differs is observed',
    {
      ...withDiscovery({ mobilePage: { title: 'x' } }),
      findings: [{ id: 'discovery:mobile', severity: 'warn' }],
    },
    'mobile-parity',
    { result: 'observed', reasonCode: 'mobile-parity.differs', mention: ['discovery:mobile'] },
  ],
  [
    'a matching mobile snapshot is not observed',
    withDiscovery({ mobilePage: { title: 'x' } }),
    'mobile-parity',
    { result: 'not observed', reasonCode: 'mobile-parity.matches' },
  ],
  [
    'a meta:charset warn makes html-bytes observed',
    { ...payload(), findings: [{ id: 'meta:charset', severity: 'warn' }] },
    'html-bytes',
    { result: 'observed', reasonCode: 'html-bytes.charset', mention: ['meta:charset'] },
  ],
];

describe('prefill-checks reads the findings and the page', () => {
  test.each(OBSERVED_CASES)('%s', (_, cli, slug, expected) => {
    expect(rowFor(prefill(cli).rows, slug)).toMatchObject(expected);
  });

  test('oversized_html names the blocker', () => {
    const cli = payload();

    cli.blockers = [{ id: 'oversized_html' }];

    expect(rowFor(prefill(cli).rows, 'html-bytes')).toMatchObject({
      result: 'observed',
      reasonCode: 'html-bytes.oversized-html',
      facts: { blocker: 'oversized_html', byteLength: 1000 },
      mention: ['blocker:oversized_html'],
    });
  });
  test('a url-structure finding of warn is observed, and pass is not', () => {
    const cli = payload();

    cli.findings[1].severity = 'warn';
    expect(rowFor(prefill(cli).rows, 'url-structure')).toMatchObject({
      result: 'observed',
      mention: ['content:url-structure', 'warn'],
    });

    cli.findings[1].severity = 'pass';
    expect(rowFor(prefill(cli).rows, 'url-structure')).toMatchObject({
      result: 'not observed',
      reasonCode: 'url-structure.not-flagged',
      facts: { finding: { id: 'content:url-structure', level: 'pass' } },
    });
  });
});

describe('prefill-checks command line', () => {
  test('a missing --cli exits 1 with usage', () => {
    const result = spawnSync('node', [SCRIPT], { encoding: 'utf8', timeout: 10_000 });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Usage: prefill-checks.mjs --cli');
    expect(result.stderr).not.toContain('--lang');
  });

  test('--out writes the rows to the given path, and context-facts.json next to it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'su-prefill-out-'));
    const outDir = mkdtempSync(join(tmpdir(), 'su-prefill-out-dir-'));
    const cliPath = join(dir, 'cli-audit.json');
    const outPath = join(outDir, 'custom.json');

    writeFileSync(cliPath, JSON.stringify(payload()));

    const result = spawnSync('node', [SCRIPT, '--cli', cliPath, '--out', outPath], {
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(existsSync(outPath)).toBe(true);
    expect(existsSync(join(outDir, 'context-facts.json'))).toBe(true);
    expect(existsSync(join(dir, 'checks-prefill.json'))).toBe(false);
  });

  test('a failed read exits 1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'su-prefill-bad-'));
    const cliPath = join(dir, 'cli-audit.json');

    writeFileSync(cliPath, '{');

    const result = spawnSync('node', [SCRIPT, '--cli', cliPath], { encoding: 'utf8' });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('cannot prefill checks');
  });
});

describe('prefillChecks Search Console rows', () => {
  test('a site-only collision lists its queries as facts, never as mention', () => {
    const gsc = {
      performance: {
        queryPages: {
          rows: [
            { keys: ['widgets', 'https://www.example.com/a'], impressions: 10 },
            { keys: ['widgets', 'https://www.example.com/b'], impressions: 4 },
          ],
        },
      },
    };

    expect(rowFor(prefillChecks(payload(), { gsc }), 'cannibalization')).toMatchObject({
      result: 'not observed',
      reasonCode: 'cannibalization.site-only',
      facts: { pairs: 2, siteCollisions: 1, queries: ['widgets'] },
      mention: [],
    });
  });

  test('the site note lists at most five queries', () => {
    const rows = Array.from({ length: 7 }, (_, index) => [
      { keys: [`q${index}`, 'https://www.example.com/a'], impressions: 1 },
      { keys: [`q${index}`, 'https://www.example.com/b'], impressions: 1 },
    ]).flat();
    const row = rowFor(
      prefillChecks(payload(), { gsc: { performance: { queryPages: { rows } } } }),
      'cannibalization',
    );

    expect(row?.facts.siteCollisions).toBe(7);
    expect(row?.facts.queries).toEqual(['q0', 'q1', 'q2', 'q3', 'q4']);
  });

  test('no rows for the audited URL make measurement insufficient', () => {
    const cli = payload();
    const noRows = {
      performance: {
        pageQueries: { pages: [{ url: cli.url, rows: [] }] },
        sampledPages: { rows: [] },
      },
    };

    expect(rowFor(prefillChecks(cli, { gsc: noRows }), 'measurement')).toMatchObject({
      result: 'insufficient',
      evidence: 'insufficient',
      basis: 'rule',
      reasonCode: 'measurement.no-rows',
      facts: { gscUsed: true, pageQueriesRows: 0, sampledPagesRow: false },
      mention: ['pageQueries', 'sampledPages'],
    });
  });

  test('measurement rows for the audited URL go to the worker', () => {
    const cli = payload();
    const withRows = {
      performance: {
        pageQueries: { pages: [{ url: cli.url, rows: [{ keys: ['widgets'], clicks: 3 }] }] },
      },
    };
    const sampled = {
      performance: {
        pageQueries: { pages: [{ url: cli.url, rows: [] }] },
        sampledPages: { rows: [{ keys: ['https://example.com/post/'] }] },
      },
    };
    const failed = {
      performance: { pageQueries: { pages: [{ url: cli.url, error: 'quota' }] } },
    };

    expect(rowFor(prefillChecks(cli, { gsc: withRows }), 'measurement')).toBeUndefined();
    expect(rowFor(prefillChecks(cli, { gsc: sampled }), 'measurement')).toBeUndefined();
    expect(rowFor(prefillChecks(cli, { gsc: failed }), 'measurement')).toBeUndefined();
    expect(rowFor(prefillChecks(cli), 'measurement')).toMatchObject({
      reasonCode: 'measurement.no-gsc',
      facts: { gscUsed: false },
    });
  });

  test('url-inspection without an inspection file names whether Search Console ran', () => {
    expect(rowFor(prefillChecks(payload()), 'url-inspection')).toMatchObject({
      reasonCode: 'url-inspection.no-gsc',
      facts: { gscUsed: false, inspectFile: false },
    });
    expect(
      rowFor(prefillChecks(payload(), { gsc: { performance: {} } }), 'url-inspection'),
    ).toMatchObject({
      result: 'insufficient',
      reasonCode: 'url-inspection.no-inspect-file',
      facts: { gscUsed: true, inspectFile: false },
    });
  });
});

const ALLOWED_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'Bingbot', 'Googlebot'].map((bot) => ({
  bot,
  status: 'allowed',
}));
const SECURITY_PASS = [
  'strict-transport-security',
  'content-security-policy',
  'x-frame-options',
  'x-content-type-options',
  'referrer-policy',
].map((id) => ({ id: `security:${id}`, severity: 'pass' }));
const FIVE_HEADERS = SECURITY_PASS.map((finding) => finding.id.replace('security:', ''));

/** A public https page that every new rule can decide, with one part changed. */
function runPayload(change: { page?: Payload; discovery?: Payload; root?: Payload } = {}): Payload {
  const base = withPage({
    url: 'https://www.example.com/post',
    title: 'Widgets for small teams that ship new product every week',
    metaDescription:
      'Widgets for small teams: pricing, setup, and support for the tools that ship every week, with guides, answers, and a free plan to try first.',
    contentSignals: { question_heading_count: 1, hasTopSummary: false },
    trustPages: { about: 'https://www.example.com/about' },
    structuredData: {
      types: ['Organization'],
      blocks: [{ type: 'Organization', sameAs: ['https://www.linkedin.com/company/test'] }],
    },
    ...change.page,
  });

  return {
    ...base,
    findings: [...SECURITY_PASS, { id: 'content:mixed-content', severity: 'pass' }],
    ...change.root,
    discovery: {
      ...base.discovery,
      crawlerAccess: { crawlers: ALLOWED_BOTS },
      platform_signals: { faq_pattern: false },
      ...change.discovery,
    },
  };
}

type RunCase = [string, Payload, Record<string, unknown>, string, Partial<Row>];

const CRUX_URL_PASS = {
  ...withDiscovery({
    crux: {
      status: 'completed',
      results: [
        {
          url: 'https://www.example.com/post',
          origin: 'https://www.example.com',
          url_data: {
            metrics: {
              largest_contentful_paint: { p75: 1454 },
              interaction_to_next_paint: { p75: 150 },
              cumulative_layout_shift: { p75: '0.01' },
            },
          },
          origin_data: null,
        },
      ],
    },
  }),
  cruxApiKeyAvailable: true,
};

const RUN_CASES: RunCase[] = [
  [
    'every catalog crawler allowed',
    runPayload(),
    {},
    'crawler-access',
    {
      result: 'not observed',
      reasonCode: 'crawler-access.all-allowed',
      facts: { crawlers: 4, notAllowed: [] },
    },
  ],
  [
    'a restricted crawler',
    runPayload({
      discovery: {
        crawlerAccess: { crawlers: [...ALLOWED_BOTS, { bot: 'GPTBot', status: 'restricted' }] },
      },
    }),
    {},
    'crawler-access',
    {
      result: 'observed',
      reasonCode: 'crawler-access.not-allowed',
      facts: { crawlers: 5, notAllowed: [{ bot: 'GPTBot', status: 'restricted' }] },
      mention: ['GPTBot'],
    },
  ],
  [
    'an https page with no mixed content',
    runPayload(),
    {},
    'https',
    {
      result: 'not observed',
      reasonCode: 'https.secure',
      facts: { loopback: false, finalUrl: 'https://www.example.com/post' },
      mention: ['content:mixed-content'],
    },
  ],
  [
    'an http final URL',
    runPayload({ page: { url: 'http://www.example.com/post' } }),
    {},
    'https',
    {
      result: 'observed',
      reasonCode: 'https.not-https',
      facts: { loopback: false, finalUrl: 'http://www.example.com/post' },
    },
  ],
  [
    'mixed content on the https page',
    runPayload({
      root: { findings: [...SECURITY_PASS, { id: 'content:mixed-content', severity: 'fail' }] },
    }),
    {},
    'https',
    { result: 'observed', reasonCode: 'https.mixed-content' },
  ],
  [
    'a loopback URL whose discovery:https warns',
    runPayload({
      page: { url: 'http://localhost:3000/' },
      root: { findings: [...SECURITY_PASS, { id: 'discovery:https', severity: 'warn' }] },
    }),
    {},
    'https',
    {
      result: 'observed',
      reasonCode: 'https.loopback-breaks',
      facts: { loopback: true, finding: { id: 'discovery:https', level: 'warn' } },
      mention: ['discovery:https'],
    },
  ],
  [
    'a loopback URL whose discovery:https passes',
    runPayload({
      page: { url: 'http://localhost:3000/' },
      root: { findings: [...SECURITY_PASS, { id: 'discovery:https', severity: 'pass' }] },
    }),
    {},
    'https',
    { result: 'not observed', reasonCode: 'https.loopback-ready' },
  ],
  [
    'five security headers pass',
    runPayload(),
    {},
    'iframe-header',
    {
      result: 'not observed',
      reasonCode: 'iframe-header.present',
      facts: { loopback: false, headers: FIVE_HEADERS, flagged: [], advisory: [] },
      mention: [],
    },
  ],
  [
    'a loopback URL leaves HSTS out of the headers',
    runPayload({ page: { url: 'http://localhost:3000/' } }),
    {},
    'iframe-header',
    {
      result: 'not observed',
      facts: { loopback: true, headers: FIVE_HEADERS.slice(1) },
    },
  ],
  [
    'a missing X-Frame-Options header',
    runPayload({
      root: {
        findings: [
          ...SECURITY_PASS.filter((item) => item.id !== 'security:x-frame-options'),
          { id: 'security:x-frame-options', severity: 'fail' },
        ],
      },
    }),
    {},
    'iframe-header',
    {
      result: 'observed',
      reasonCode: 'iframe-header.missing-or-weak',
      facts: { flagged: ['x-frame-options'], advisory: [] },
      mention: ['x-frame-options'],
    },
  ],
  [
    'an advisory security warn outside the five headers names its id',
    runPayload({
      root: {
        findings: [...SECURITY_PASS, { id: 'security:permissions-policy', severity: 'warn' }],
      },
    }),
    {},
    'iframe-header',
    {
      result: 'not observed',
      reasonCode: 'iframe-header.present',
      facts: { flagged: [], advisory: ['security:permissions-policy'] },
      mention: ['security:permissions-policy'],
    },
  ],
  [
    'a missing header plus advisory warns names them all',
    runPayload({
      root: {
        findings: [
          ...SECURITY_PASS.filter((item) => item.id !== 'security:x-frame-options'),
          { id: 'security:x-frame-options', severity: 'fail' },
          { id: 'security:permissions-policy', severity: 'warn' },
          { id: 'security:cross-origin-opener-policy', severity: 'warn' },
        ],
      },
    }),
    {},
    'iframe-header',
    {
      result: 'observed',
      facts: {
        flagged: ['x-frame-options'],
        advisory: ['security:permissions-policy', 'security:cross-origin-opener-policy'],
      },
      mention: [
        'x-frame-options',
        'security:permissions-policy',
        'security:cross-origin-opener-policy',
      ],
    },
  ],
  [
    'a title inside the band',
    runPayload(),
    {},
    'title-length-uniqueness',
    {
      result: 'not observed',
      reasonCode: 'title-length-uniqueness.unique-in-band',
      facts: { length: 56, band: [50, 60], repeatedOn: [] },
      mention: ['56'],
    },
  ],
  [
    'a short title',
    runPayload({ page: { title: 'Widgets' } }),
    {},
    'title-length-uniqueness',
    {
      result: 'observed',
      reasonCode: 'title-length-uniqueness.out-of-band',
      facts: { length: 7, band: [50, 60] },
      mention: ['7', '50-60'],
    },
  ],
  [
    'a title a context URL repeats',
    runPayload(),
    {
      'cli-seo-1.json': {
        discovery: {
          auditedPage: {
            url: 'https://www.example.com/other',
            title: 'Widgets for small teams that ship new product every week',
          },
        },
      },
    },
    'title-length-uniqueness',
    {
      result: 'observed',
      reasonCode: 'title-length-uniqueness.repeated',
      facts: { repeatedOn: ['https://www.example.com/other'] },
      mention: ['https://www.example.com/other'],
    },
  ],
  [
    'an empty meta description',
    runPayload({ page: { metaDescription: '' } }),
    {},
    'meta-length-uniqueness',
    { result: 'observed', reasonCode: 'meta-length-uniqueness.empty', facts: { length: 0 } },
  ],
  [
    'an empty meta description with a CLI fail',
    {
      ...runPayload({ page: { metaDescription: '' } }),
      findings: [{ id: 'meta:description', severity: 'fail' }],
    },
    {},
    'meta-length-uniqueness',
    { result: 'observed', reasonCode: 'meta-length-uniqueness.empty' },
  ],
  [
    'a 119 character meta description with a CLI warn',
    {
      ...runPayload({ page: { metaDescription: 'A'.repeat(119) } }),
      findings: [{ id: 'meta:description', severity: 'warn' }],
    },
    {},
    'meta-length-uniqueness',
    {
      result: 'observed',
      reasonCode: 'meta-length-uniqueness.out-of-band',
      facts: { length: 119, band: [120, 160] },
      mention: ['119', '120-160'],
    },
  ],
  [
    'a 161 character meta description with a CLI warn',
    {
      ...runPayload({ page: { metaDescription: 'A'.repeat(161) } }),
      findings: [{ id: 'meta:description', severity: 'warn' }],
    },
    {},
    'meta-length-uniqueness',
    {
      result: 'observed',
      reasonCode: 'meta-length-uniqueness.out-of-band',
      facts: { length: 161 },
    },
  ],
  [
    'a meta description a context URL repeats',
    runPayload(),
    {
      'cli-seo-1.json': {
        discovery: {
          auditedPage: {
            url: 'https://www.example.com/other',
            metaDescription:
              'Widgets for small teams: pricing, setup, and support for the tools that ship every week, with guides, answers, and a free plan to try first.',
          },
        },
      },
    },
    'meta-length-uniqueness',
    { result: 'observed', reasonCode: 'meta-length-uniqueness.repeated' },
  ],
  [
    'a meta description inside the band',
    runPayload(),
    {},
    'meta-length-uniqueness',
    {
      result: 'not observed',
      reasonCode: 'meta-length-uniqueness.unique-in-band',
      facts: { length: 140, band: [120, 160], repeatedOn: [] },
    },
  ],
  [
    'a description inside the band with a CLI warn names its level',
    {
      ...runPayload(),
      findings: [...SECURITY_PASS, { id: 'meta:description', severity: 'warn' }],
    },
    {},
    'meta-length-uniqueness',
    {
      result: 'not observed',
      reasonCode: 'meta-length-uniqueness.in-band-cli-flag',
      facts: {
        length: 140,
        band: [120, 160],
        ideal: [150, 155],
        finding: { id: 'meta:description', level: 'warn' },
      },
      mention: ['140', 'meta:description', '150-155'],
    },
  ],
  [
    'no answer format at all',
    runPayload({ page: { contentSignals: { question_heading_count: 0, hasTopSummary: false } } }),
    {},
    'platform-aio',
    {
      result: 'observed',
      reasonCode: 'platform-aio.no-answer-format',
      facts: { questionHeadingCount: 0, hasTopSummary: false, faqPattern: false },
    },
  ],
  [
    'a question heading',
    runPayload(),
    {},
    'platform-aio',
    { result: 'not observed', reasonCode: 'platform-aio.answer-format', mention: ['1'] },
  ],
  [
    'only a top summary names that format',
    runPayload({ page: { contentSignals: { question_heading_count: 0, hasTopSummary: true } } }),
    {},
    'platform-aio',
    {
      result: 'not observed',
      reasonCode: 'platform-aio.answer-format',
      mention: ['hasTopSummary'],
    },
  ],
  [
    'an FAQ pattern names that format',
    runPayload({
      page: { contentSignals: { question_heading_count: 0, hasTopSummary: false } },
      discovery: { platform_signals: { faq_pattern: true } },
    }),
    {},
    'platform-aio',
    { result: 'not observed', mention: ['faq_pattern'] },
  ],
  [
    'allowed bots and a named entity',
    runPayload(),
    {},
    'platform-chatgpt',
    {
      result: 'not observed',
      reasonCode: 'platform-chatgpt.ready',
      facts: {
        bots: [
          { bot: 'OAI-SearchBot', status: 'allowed' },
          { bot: 'ChatGPT-User', status: 'allowed' },
        ],
        entityType: true,
        aboutPage: true,
      },
    },
  ],
  [
    'a blocked ChatGPT bot',
    runPayload({
      discovery: {
        crawlerAccess: {
          crawlers: [
            { bot: 'OAI-SearchBot', status: 'blocked' },
            { bot: 'ChatGPT-User', status: 'allowed' },
          ],
        },
      },
    }),
    {},
    'platform-chatgpt',
    {
      result: 'observed',
      reasonCode: 'platform-chatgpt.bot-not-allowed',
      mention: ['OAI-SearchBot'],
    },
  ],
  [
    'no entity type and no about page',
    runPayload({
      page: { structuredData: { types: [], blocks: [] }, trustPages: { about: null } },
    }),
    {},
    'platform-chatgpt',
    {
      result: 'observed',
      reasonCode: 'platform-chatgpt.no-entity',
      facts: { entityType: false, aboutPage: false },
      mention: ['Organization', 'Person'],
    },
  ],
  [
    'an entity with a LinkedIn sameAs',
    runPayload(),
    {},
    'platform-copilot',
    {
      result: 'not observed',
      reasonCode: 'platform-copilot.profile-linked',
      facts: { bingbot: 'allowed', entityType: true, linkedinOrGithubSameAs: true },
    },
  ],
  [
    'an entity with no LinkedIn or GitHub sameAs',
    runPayload({
      page: {
        structuredData: { types: ['Organization'], blocks: [{ type: 'Organization', sameAs: [] }] },
      },
    }),
    {},
    'platform-copilot',
    {
      result: 'observed',
      reasonCode: 'platform-copilot.no-profile',
      facts: { linkedinOrGithubSameAs: false },
    },
  ],
  [
    'Bingbot allowed and no entity type',
    runPayload({ page: { structuredData: { types: [], blocks: [] } } }),
    {},
    'platform-copilot',
    { result: 'not observed', reasonCode: 'platform-copilot.no-entity', mention: ['Bingbot'] },
  ],
  [
    'a blocked Bingbot',
    runPayload({
      discovery: { crawlerAccess: { crawlers: [{ bot: 'Bingbot', status: 'blocked' }] } },
    }),
    {},
    'platform-copilot',
    {
      result: 'observed',
      reasonCode: 'platform-copilot.bingbot-not-allowed',
      facts: { bingbot: 'blocked' },
      mention: ['Bingbot', 'blocked'],
    },
  ],
  [
    'a public https sameAs',
    runPayload(),
    {},
    'same-as',
    {
      result: 'not observed',
      evidence: 'proxy',
      reasonCode: 'same-as.unflagged',
      facts: { flagged: [], sameAsCount: 1 },
      mention: ['sameAs', '1'],
    },
  ],
  [
    'no sameAs value',
    runPayload({ page: { structuredData: { types: ['Organization'], blocks: [] } } }),
    {},
    'same-as',
    { result: 'not observed', evidence: 'direct', reasonCode: 'same-as.none' },
  ],
  [
    'a private sameAs with no CLI check',
    runPayload({
      page: {
        structuredData: {
          types: ['Organization'],
          blocks: [{ type: 'Organization', sameAs: ['https://[2002:a00:1::]/'] }],
        },
      },
    }),
    {},
    'same-as',
    { result: 'not observed', evidence: 'proxy', reasonCode: 'same-as.unflagged' },
  ],
  [
    'a CLI sameAs warning',
    runPayload({
      page: {
        structuredData: {
          types: ['Organization'],
          blocks: [{ type: 'Organization', sameAs: ['https://[2002:a00:1::]/'] }],
        },
      },
      root: {
        findings: [
          ...SECURITY_PASS,
          { id: 'content:mixed-content', severity: 'pass' },
          { id: 'schema:0:sameas_0', severity: 'warn' },
        ],
      },
    }),
    {},
    'same-as',
    {
      result: 'observed',
      evidence: 'direct',
      reasonCode: 'same-as.cli-warn',
      facts: { flagged: ['schema:0:sameas_0'] },
      mention: ['schema:0:sameas_0'],
    },
  ],
  [
    'no Search Console file',
    runPayload(),
    {},
    'cannibalization',
    {
      result: 'insufficient',
      evidence: 'insufficient',
      reasonCode: 'cannibalization.no-gsc',
      facts: { gscUsed: false, queryPages: null },
    },
  ],
  [
    'a query with impressions on the audited URL and another page',
    runPayload(),
    {
      'gsc-performance.json': {
        queryPages: {
          rows: [
            { keys: ['widgets', 'https://www.example.com/post'], impressions: 10 },
            { keys: ['widgets', 'https://www.example.com/b'], impressions: 4 },
          ],
        },
      },
    },
    'cannibalization',
    {
      result: 'observed',
      evidence: 'direct',
      reasonCode: 'cannibalization.audited-url',
      facts: {
        pairs: 2,
        collisions: [{ query: 'widgets', otherPages: ['https://www.example.com/b'] }],
      },
      mention: [],
    },
  ],
  [
    'a www, trailing-slash, and utm variant of the audited URL still matches',
    runPayload(),
    {
      'gsc-performance.json': {
        queryPages: {
          rows: [
            { keys: ['widgets', 'https://EXAMPLE.com/post/?utm_source=x'], impressions: 10 },
            { keys: ['widgets', 'https://www.example.com/b'], impressions: 4 },
          ],
        },
      },
    },
    'cannibalization',
    { result: 'observed', evidence: 'direct', reasonCode: 'cannibalization.audited-url' },
  ],
  [
    'two variants of one page are not a collision',
    runPayload(),
    {
      'gsc-performance.json': {
        queryPages: {
          rows: [
            { keys: ['widgets', 'https://www.example.com/post'], impressions: 10 },
            { keys: ['widgets', 'https://example.com/post/'], impressions: 4 },
          ],
        },
      },
    },
    'cannibalization',
    { result: 'not observed', reasonCode: 'cannibalization.none', facts: { pairs: 2 } },
  ],
  [
    'a collision on other pages only is a site note',
    runPayload(),
    {
      'gsc-performance.json': {
        queryPages: {
          rows: [
            { keys: ['widgets', 'https://www.example.com/a'], impressions: 10 },
            { keys: ['widgets', 'https://www.example.com/b'], impressions: 4 },
          ],
        },
      },
    },
    'cannibalization',
    {
      result: 'not observed',
      evidence: 'direct',
      reasonCode: 'cannibalization.site-only',
      facts: { queries: ['widgets'] },
    },
  ],
  [
    'url-level CrUX data that meets every target',
    CRUX_URL_PASS,
    {},
    'crux',
    {
      result: 'not observed',
      evidence: 'direct',
      reasonCode: 'crux.field-pass',
      facts: {
        scope: 'audited-url',
        scopeUrl: null,
        metrics: [
          { metric: 'LCP', p75: 1454, target: 2500, unit: 'ms' },
          { metric: 'INP', p75: 150, target: 200, unit: 'ms' },
          { metric: 'CLS', p75: 0.01, target: 0.1, unit: null },
        ],
        misses: [],
      },
      mention: ['LCP', 'INP', 'CLS'],
    },
  ],
  [
    'origin-level CrUX data that misses a target',
    {
      ...withDiscovery({
        crux: {
          status: 'completed',
          results: [
            {
              url: 'https://www.example.com/post',
              origin: 'https://www.example.com',
              status: 'partial',
              url_data: null,
              origin_data: {
                metrics: {
                  largest_contentful_paint: { p75: 3100 },
                  interaction_to_next_paint: { p75: 150 },
                  cumulative_layout_shift: { p75: 0.01 },
                },
              },
            },
          ],
        },
      }),
      cruxApiKeyAvailable: true,
    },
    {},
    'crux',
    {
      result: 'observed',
      evidence: 'proxy',
      reasonCode: 'crux.field-miss',
      facts: { scope: 'origin', scopeUrl: 'https://www.example.com', misses: ['LCP'] },
      mention: ['LCP', '3100'],
    },
  ],
  [
    'CrUX with no metrics',
    {
      ...withDiscovery({
        crux: {
          status: 'completed',
          results: [{ url: 'https://www.example.com/post', url_data: null, origin_data: null }],
        },
      }),
      cruxApiKeyAvailable: true,
    },
    {},
    'crux',
    {
      result: 'insufficient',
      evidence: 'insufficient',
      reasonCode: 'crux.no-metrics',
      facts: { status: 'completed' },
      mention: ['discovery.crux'],
    },
  ],
  [
    'no inspection file',
    runPayload(),
    {},
    'url-inspection',
    { result: 'insufficient', evidence: 'insufficient', reasonCode: 'url-inspection.no-gsc' },
  ],
];

describe('prefill-checks decides the anchored slugs from the run files', () => {
  test.each(RUN_CASES)('%s', (_name, cli, files, slug, expected) => {
    expect(rowFor(prefill(cli, [], files).rows, slug)).toMatchObject(expected);
  });

  test.each([
    [
      'iframe-header with no security finding',
      withPage({ url: 'https://www.example.com/' }),
      'iframe-header',
    ],
    [
      'https on a loopback URL with an info discovery:https',
      runPayload({
        page: { url: 'http://localhost:3000/' },
        root: { findings: [...SECURITY_PASS, { id: 'discovery:https', severity: 'info' }] },
      }),
      'https',
    ],
    ['url-inspection with an inspection file', runPayload(), 'url-inspection'],
    ['crawler-access with no crawler list', payload(), 'crawler-access'],
    [
      'platform-chatgpt with a bot missing from the catalog',
      runPayload({ discovery: { crawlerAccess: { crawlers: [] } } }),
      'platform-chatgpt',
    ],
    ['platform-aio with no FAQ signal', payload(), 'platform-aio'],
  ])('%s stays with the worker', (_name, cli, slug) => {
    const files = slug === 'url-inspection' ? { 'gsc-inspect.json': { inspections: [] } } : {};

    expect(rowFor(prefill(cli, [], files).rows, slug)).toBeUndefined();
  });
});

describe('prefill-checks citability answer block band', () => {
  const OPENING = 'Widgets ship in two days. Teams order them online.';
  const withOpening = (score: number, pageKind = 'article') =>
    withPage({
      pageKind,
      citability: {
        opening: OPENING,
        blocks: [{ text: `${OPENING} More text.`, dimensions: { answer_block: score } }],
        weakBlocks: [],
      },
    });

  test('a score of 70 or more is not observed, and under 50 is observed, with basis band', () => {
    expect(rowFor(prefillChecks(withOpening(72)), 'citability-answer-block')).toMatchObject({
      result: 'not observed',
      evidence: 'direct',
      basis: 'band',
      reasonCode: 'citability-answer-block.high',
      facts: { answerBlock: 72, threshold: 70, pageKind: 'article' },
      mention: ['72'],
    });
    expect(rowFor(prefillChecks(withOpening(49)), 'citability-answer-block')).toMatchObject({
      result: 'observed',
      basis: 'band',
      reasonCode: 'citability-answer-block.low',
      facts: { answerBlock: 49, threshold: 50 },
    });
  });

  test('the band row hashes its facts like a rule row', () => {
    const row = rowFor(prefillChecks(withOpening(72)), 'citability-answer-block') as Row;
    const { slug, result, evidence, reasonCode, facts } = row;

    expect(row.factsHash).toBe(factsHash({ slug, result, evidence, reasonCode, facts }));
  });

  test('a score from 50 to 69, a home page, or an unscored opening gets no row', () => {
    expect(rowFor(prefillChecks(withOpening(60)), 'citability-answer-block')).toBeUndefined();
    expect(
      rowFor(prefillChecks(withOpening(80, 'home')), 'citability-answer-block'),
    ).toBeUndefined();
    expect(rowFor(prefillChecks(payload()), 'citability-answer-block')).toBeUndefined();
  });
});

describe('prefill-checks starts judgment slugs from the previous run', () => {
  const hashed = (hash: string) => withPage({ visibleTextSha256: hash });
  const NOTE = 'No credential on the author page. See P11.';
  const previousChecks = {
    rulesVersion: '3',
    lang: 'pt-BR',
    checks: [
      {
        slug: 'expertise',
        result: 'observed',
        evidence: 'direct',
        basis: 'judgment',
        note: NOTE,
        factsHash: 'sha256:0123456789abcdef',
      },
      { slug: 'viewport', result: 'not observed', evidence: 'direct', note: 'old viewport' },
    ],
  };

  test('the same text hash gives a previous row for each judgment slug with no rule row', () => {
    const rows = prefillChecks(hashed('abc'), { previous: hashed('abc'), previousChecks });
    const row = rowFor(rows, 'expertise') as Row;

    expect(row).toEqual({
      slug: 'expertise',
      result: 'observed',
      evidence: 'direct',
      basis: 'previous',
      reasonCode: 'previous.same-text',
      facts: { visibleTextSha256: 'abc' },
      mention: [],
      factsHash: factsHash({
        slug: 'expertise',
        result: 'observed',
        evidence: 'direct',
        reasonCode: 'previous.same-text',
        facts: { visibleTextSha256: 'abc' },
      }),
      previous: { note: NOTE, factsHash: 'sha256:0123456789abcdef', lang: 'pt-BR' },
    });
    // A mechanical slug keeps its rule row.
    expect(rowFor(rows, 'viewport')).toMatchObject({ result: 'observed', basis: 'rule' });
  });

  test('a previous row never holds the previous note outside previous.note', () => {
    const rows = prefillChecks(hashed('abc'), { previous: hashed('abc'), previousChecks });

    for (const row of rows) {
      const { previous, ...rest } = row as Row;

      expect(JSON.stringify(rest)).not.toContain('No credential');
      expect(JSON.stringify(rest)).not.toContain('old viewport');
      expect(row).not.toHaveProperty('note');
      if (previous) expect(Object.keys(previous).sort()).toEqual(['factsHash', 'lang', 'note']);
    }
  });

  test('the same inputs give the same factsHash for previous rows', () => {
    const run = () =>
      prefillChecks(hashed('abc'), { previous: hashed('abc'), previousChecks }).map(
        (row) => row.factsHash,
      );

    expect(run()).toEqual(run());
  });

  test('a legacy bare array still yields previous rows, with null factsHash and lang', () => {
    const rows = prefillChecks(hashed('abc'), {
      previous: hashed('abc'),
      previousChecks: [{ slug: 'expertise', result: 'observed', evidence: 'direct', note: 'x' }],
    });

    expect(rowFor(rows, 'expertise')).toMatchObject({
      basis: 'previous',
      result: 'observed',
      previous: { note: 'x', factsHash: null, lang: null },
    });
  });

  test('an unknown result token gives no row', () => {
    const rows = prefillChecks(hashed('abc'), {
      previous: hashed('abc'),
      previousChecks: {
        rulesVersion: null,
        checks: [{ slug: 'intent', result: 'maybe' }],
      },
    });

    expect(rowFor(rows, 'intent')).toBeUndefined();
  });

  test('a changed text hash gives no previous row', () => {
    const rows = prefillChecks(hashed('abc'), { previous: hashed('old'), previousChecks });

    expect(rowFor(rows, 'expertise')).toBeUndefined();
  });

  test('the command reads the previous files next to --cli', () => {
    const { rows } = prefill(hashed('abc'), [], {
      'previous-cli-audit.json': hashed('abc'),
      'previous-checks.json': previousChecks,
    });

    expect(rowFor(rows, 'expertise')).toMatchObject({
      basis: 'previous',
      previous: { note: NOTE, lang: 'pt-BR' },
    });
  });
});

describe('prefill-checks CrUX scope', () => {
  const crux = (url: string) =>
    withDiscovery({
      crux: {
        status: 'completed',
        results: [
          {
            url,
            origin: 'https://www.example.com',
            url_data: { metrics: { largest_contentful_paint: { p75: 1454 } } },
            origin_data: null,
          },
        ],
      },
    });

  test('the audited URL has no scope URL', () => {
    const cli = { ...crux('https://www.example.com/post'), cruxApiKeyAvailable: true };

    expect(rowFor(prefillChecks(cli), 'crux')).toMatchObject({
      reasonCode: 'crux.field-pass',
      facts: { scope: 'audited-url', scopeUrl: null },
      mention: ['LCP'],
    });
  });

  test('another URL keeps its address', () => {
    const cli = { ...crux('https://www.example.com/other'), cruxApiKeyAvailable: true };

    expect(rowFor(prefillChecks(cli), 'crux')?.facts).toMatchObject({
      scope: 'url',
      scopeUrl: 'https://www.example.com/other',
    });
  });

  test('a www or tracking-query CrUX URL still matches the audited page', () => {
    const cli = {
      ...crux('https://example.com/post/?utm_source=x'),
      cruxApiKeyAvailable: true,
    };

    expect(rowFor(prefillChecks(cli), 'crux')).toMatchObject({
      reasonCode: 'crux.field-pass',
      facts: { scope: 'audited-url', scopeUrl: null },
    });
  });

  test('a pageKey match wins over the first result', () => {
    const cli = {
      ...withDiscovery({
        crux: {
          status: 'completed',
          results: [
            {
              url: 'https://www.example.com/other',
              origin: 'https://www.example.com',
              url_data: { metrics: { largest_contentful_paint: { p75: 4000 } } },
              origin_data: null,
            },
            {
              url: 'https://example.com/post/',
              origin: 'https://www.example.com',
              url_data: { metrics: { largest_contentful_paint: { p75: 1454 } } },
              origin_data: null,
            },
          ],
        },
      }),
      cruxApiKeyAvailable: true,
    };

    expect(rowFor(prefillChecks(cli), 'crux')).toMatchObject({
      reasonCode: 'crux.field-pass',
      facts: { scope: 'audited-url', scopeUrl: null },
    });
  });
});

describe('prefill-checks context facts', () => {
  const INSPECTION = {
    url: 'https://www.example.com/post',
    verdict: 'PASS',
    coverageState: 'Submitted and indexed',
    indexingState: 'INDEXING_ALLOWED',
    crawledAs: 'MOBILE',
    lastCrawlTime: '2026-11-13T19:32:54Z',
    googleCanonical: 'https://www.example.com/post',
    userCanonical: 'https://www.example.com/post',
    richResultsVerdict: 'PASS',
  };
  const page = withPage({
    headings: { h1: ['Widgets For Teams'] },
    statusCode: 200,
    effectiveRobotsDirective: 'index, follow',
    canonicalUrl: 'https://www.example.com/post',
  });

  test('an inspection row of the audited URL gives the raw Google values', () => {
    expect(contextFacts(page, { gsc: { inspect: { inspections: [INSPECTION] } } })).toEqual({
      query: { value: 'widgets for teams', source: 'h1', assumed: true },
      indexation: {
        source: 'gsc-inspect',
        verdict: 'PASS',
        coverageState: 'Submitted and indexed',
        indexingState: 'INDEXING_ALLOWED',
        crawledAs: 'MOBILE',
        lastCrawlTime: '2026-11-13T19:32:54Z',
        googleCanonical: 'https://www.example.com/post',
        userCanonical: 'https://www.example.com/post',
        canonicalMatch: true,
        richResultsVerdict: 'PASS',
      },
    });
  });

  test('missing inspection values are null, and a differing canonical does not match', () => {
    const { indexation } = contextFacts(page, {
      gsc: {
        inspect: {
          inspections: [
            {
              url: 'https://example.com/post/',
              verdict: 'NEUTRAL',
              googleCanonical: 'https://searchunit.io/',
            },
          ],
        },
      },
    });

    expect(indexation).toEqual({
      source: 'gsc-inspect',
      verdict: 'NEUTRAL',
      coverageState: null,
      indexingState: null,
      crawledAs: null,
      lastCrawlTime: null,
      googleCanonical: 'https://searchunit.io/',
      userCanonical: null,
      canonicalMatch: null,
      richResultsVerdict: null,
    });
    expect(
      contextFacts(page, {
        gsc: {
          inspect: {
            inspections: [{ ...INSPECTION, googleCanonical: 'https://www.example.com/other' }],
          },
        },
      }).indexation.canonicalMatch,
    ).toBe(false);
  });

  test('without an inspection row, or with an error row, indexation reads the payload', () => {
    const fromPayload = {
      source: 'payload',
      statusCode: 200,
      robots: 'index, follow',
      canonical: 'https://www.example.com/post',
    };

    expect(contextFacts(page).indexation).toEqual(fromPayload);
    expect(
      contextFacts(page, {
        gsc: { inspect: { inspections: [{ url: INSPECTION.url, error: 403 }] } },
      }).indexation,
    ).toEqual(fromPayload);
    expect(contextFacts(payload()).indexation).toEqual({
      source: 'payload',
      statusCode: null,
      robots: null,
      canonical: null,
    });
    expect(contextFacts(withPage({ robotsDirective: 'noindex' })).indexation.robots).toBe(
      'noindex',
    );
  });

  test('the query is the user query, else the top-clicks query, else the assumed H1', () => {
    const performance = {
      pageQueries: {
        pages: [
          {
            url: 'https://example.com/post/',
            rows: [
              { keys: ['widgets'], clicks: 2 },
              { keys: ['team widgets'], clicks: 9 },
            ],
          },
        ],
      },
    };

    expect(contextFacts(page, { query: ' buy widgets ', gsc: { performance } }).query).toEqual({
      value: 'buy widgets',
      source: 'user',
      assumed: false,
    });
    expect(contextFacts(page, { gsc: { performance } }).query).toEqual({
      value: 'team widgets',
      source: 'gsc',
      assumed: false,
    });
    expect(contextFacts(page, { query: '  ' }).query).toEqual({
      value: 'widgets for teams',
      source: 'h1',
      assumed: true,
    });
  });

  test('shortens a long H1 with subtitle quotes into a concise assumed query', () => {
    const article = withPage({
      headings: {
        h1: [
          'Equipe planeja revisar o sistema e simplificar três etapas do fluxo: ‘Manter o ritmo da segunda fase’',
        ],
      },
    });
    const { query } = contextFacts(article);

    expect(query).toEqual({
      value: 'equipe planeja revisar o sistema e simplificar três',
      source: 'h1',
      assumed: true,
    });
    expect(query.value).not.toContain('‘');
    expect(query.value.split(' ').length).toBeLessThanOrEqual(8);
  });

  test('a publisher article skips a top query that is only the site name', () => {
    const article = withPage({
      pageKind: 'article',
      siteType: 'publisher',
      title: 'Análise da temporada | Example News',
    });

    article.url = 'https://www.example.com/noticias/x';

    const performance = {
      pageQueries: {
        pages: [
          {
            url: 'https://www.example.com/noticias/x',
            rows: [
              { keys: ['examplenews'], clicks: 100 },
              { keys: ['example news'], clicks: 40 },
              { keys: ['noticias da equipe'], clicks: 11 },
            ],
          },
        ],
      },
    };

    expect(contextFacts(article, { gsc: { performance } }).query).toEqual({
      value: 'noticias da equipe',
      source: 'gsc',
      assumed: false,
    });
  });

  test('a headline title follows the CLI warn', () => {
    const cli = runPayload({
      page: { title: 'Widgets for teams that ship | Test' },
      root: {
        findings: [
          ...SECURITY_PASS,
          { id: 'content:mixed-content', severity: 'pass' },
          { id: 'meta:title', severity: 'warn', data: { matchesHeadline: true } },
        ],
      },
    });
    const row = prefillChecks(cli).find((item) => item.slug === 'title-length-uniqueness');

    expect(row?.result).toBe('not observed');
    expect(row?.reasonCode).toBe('title-length-uniqueness.headline');
    expect(row?.mention).toContain('H1');
    expect(row?.mention).not.toContain('50-60');
  });

  test('prompt-injection copies the CLI passage count', () => {
    const cli = runPayload({
      root: {
        findings: [
          {
            id: 'content:prompt-injection',
            severity: 'warn',
            data: { passageCount: 1, invisibleFieldCount: 0 },
          },
        ],
      },
    });
    const row = prefillChecks(cli).find((item) => item.slug === 'prompt-injection');

    expect(row).toMatchObject({
      result: 'observed',
      reasonCode: 'prompt-injection.passages',
      mention: ['content:prompt-injection', '1'],
    });
  });

  test('stdout prints the row count and the facts, and context-facts.json holds the facts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'su-prefill-lines-'));
    const cliPath = join(dir, 'cli-audit.json');

    writeFileSync(cliPath, JSON.stringify(page));

    const result = spawnSync('node', [SCRIPT, '--cli', cliPath, '--query', 'buy widgets'], {
      encoding: 'utf8',
    });
    const summary = JSON.parse(result.stdout);
    const facts = JSON.parse(readFileSync(join(dir, 'context-facts.json'), 'utf8'));

    expect(result.status).toBe(0);
    expect(Object.keys(summary)).toEqual(['rows', 'query', 'indexation']);
    expect(summary.rows).toBe(
      JSON.parse(readFileSync(join(dir, 'checks-prefill.json'), 'utf8')).length,
    );
    expect(summary.query).toEqual({ value: 'buy widgets', source: 'user', assumed: false });
    expect(summary.indexation).toMatchObject({ source: 'payload', statusCode: 200 });
    expect(facts).toEqual({ query: summary.query, indexation: summary.indexation });
  });
});

describe('prefill-checks expanded partial rules', () => {
  test('decides unambiguous http-status-robots, canonical, js-rendering, html-lang, schema-deprecated, ecommerce-product, local-readiness', () => {
    const cli = runPayload({
      page: {
        statusCode: 200,
        wordCount: 450,
        canonicalUrl: 'https://www.example.com/post',
        lang: 'en-US',
        pageKind: 'article',
        siteType: 'publisher',
        structuredData: { types: ['Article'], blocks: [] },
        jsRenderingRisk: { isLikelyCsr: false },
      },
      discovery: { pageKind: 'article', siteType: 'publisher' },
    });
    const rows = prefillChecks(cli, { labels: { lang: 'en' } });

    expect(rowFor(rows, 'http-status-robots')).toMatchObject({
      result: 'not observed',
      reasonCode: 'http-status-robots.clean',
    });
    expect(rowFor(rows, 'canonical')).toMatchObject({
      result: 'not observed',
      reasonCode: 'canonical.self-canonical',
    });
    expect(rowFor(rows, 'js-rendering')).toMatchObject({
      result: 'not observed',
      reasonCode: 'js-rendering.static-ok',
    });
    expect(rowFor(rows, 'html-lang')).toMatchObject({
      result: 'not observed',
      reasonCode: 'html-lang.matches',
    });
    expect(rowFor(rows, 'schema-deprecated')).toMatchObject({
      result: 'not observed',
      reasonCode: 'schema-deprecated.none',
    });
    expect(rowFor(rows, 'ecommerce-product')).toMatchObject({
      result: 'not observed',
      reasonCode: 'ecommerce-product.not-product-page',
    });
    expect(rowFor(rows, 'local-readiness')).toMatchObject({
      result: 'not observed',
      reasonCode: 'local-readiness.not-local-business',
    });
  });

  test('leaves ambiguous cases to the auditor (returns no row)', () => {
    const cli = runPayload({
      page: {
        statusCode: 200,
        wordCount: 150,
        canonicalUrl: 'https://www.example.com/other',
        lang: 'pt-BR',
        pageKind: 'product',
        siteType: 'local-business',
        structuredData: { types: ['HowTo', 'Product', 'LocalBusiness'], blocks: [] },
        jsRenderingRisk: { isLikelyCsr: true },
      },
      discovery: { pageKind: 'product', siteType: 'local-business' },
    });
    const rows = prefillChecks(cli, { labels: { lang: 'en' } });

    for (const slug of [
      'http-status-robots',
      'canonical',
      'js-rendering',
      'html-lang',
      'schema-deprecated',
      'ecommerce-product',
      'local-readiness',
    ]) {
      expect(rowFor(rows, slug)).toBeUndefined();
    }
  });
});
