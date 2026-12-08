import { describe, expect, spyOn, test } from 'bun:test';
import { fetchLlmsTxt } from '../src/engine/llms.ts';
import type { DiscoveryBundle } from '../src/engine/discovery.ts';
import { buildAuditReport } from '../src/engine/report.ts';
import { scoreBand } from '../src/engine/scoring.ts';
import type { Finding, ScoreBand } from '../src/engine/types.ts';
import { parseRobotsTxt } from '../src/engine/robotsTxtParser.ts';
import { parseLlmsTxt } from '../src/tools/llmstxt/parseLlmsTxt.ts';
import { parseRobots } from '../src/tools/robots/parseRobots.ts';
import * as fetchModule from '../src/lib/fetch.ts';
import type { FetchOutcome } from '../src/lib/fetch.ts';
import { PAGE_HTML, bundleFromHtml } from './engine-fixtures.ts';

const CODE = /^[a-z0-9_]+(\.[a-z0-9_]+)+$/;

const ROBOTS =
  'User-agent: *\nAllow: /\nFoo: /x\nno colon here\nSitemap: https://example.com/s.xml\n';

const LONG_LINE = `- ${'broken link text '.repeat(10)}`.trim();

const LLMS = `# Site\n\n> Summary\n\n## Docs\n${LONG_LINE}\n- [Guide](/guide.md)\n`;

const LLMS_FULL = 'intro before title\n# Full\n';

const MESSY_HTML = `<html><head><title>Hi</title>
<script src="https://cdn.searchunit.io/app.js"></script>
<script>window.x = 1;</script><style>p{}</style>
</head><body><img src="/IMG_0001.jpg"><p>Few words.</p></body></html>`;

/** A bundle whose robots.txt, llms.txt, llms-full.txt, and CrUX data all have findings. */
function richBundle(html: string): DiscoveryBundle {
  const bundle = bundleFromHtml(html);

  bundle.parsedRobots = parseRobots(ROBOTS);
  bundle.crawlerAccess = parseRobotsTxt(ROBOTS);
  bundle.llmsTxt = {
    ...bundle.llmsTxt,
    exists: true,
    fetchStatus: 'present',
    content: LLMS,
    full_content: LLMS_FULL,
    full_version: { url: 'https://example.com/llms-full.txt', exists: true, contentType: '' },
  };
  bundle.parsedLlms = parseLlmsTxt(LLMS);
  bundle.parsedLlmsFull = parseLlmsTxt(LLMS_FULL);
  bundle.crux = {
    status: 'completed',
    errors: [],
    errorCodes: [],
    results: [
      {
        url: bundle.auditedPage.url,
        origin: 'https://example.com',
        status: 'ok',
        url_data: {
          cwv_pass: false,
          metrics: {
            largest_contentful_paint: { p75: 2100, rating: 'good' },
            cumulative_layout_shift: { p75: 0.3, rating: 'poor' },
          },
        },
        origin_data: null,
        errors: [],
      },
    ],
  };

  return bundle;
}

function reportFindings(bundle: DiscoveryBundle): Finding[] {
  const report = buildAuditReport(bundle);

  return [...report.findings, ...report.seo.findings, ...report.geo.findings];
}

function byId(findings: readonly Finding[], id: string): Finding | undefined {
  return findings.find((finding) => finding.id === id);
}

describe('finding codes', () => {
  test.each([
    ['the fixture page', PAGE_HTML],
    ['a thin page with third-party scripts', MESSY_HTML],
    ['an empty page', '<html><body></body></html>'],
  ])('every finding of %s has a dotted lowercase code', (_name, html) => {
    for (const bundle of [bundleFromHtml(html), richBundle(html)]) {
      for (const finding of reportFindings(bundle)) {
        expect({ id: finding.id, code: finding.code }).toEqual({
          id: finding.id,
          code: expect.stringMatching(CODE),
        });
      }
    }
  });
});

describe('finding data', () => {
  const findings = reportFindings(richBundle(MESSY_HTML));

  test('meta title carries its length and limits', () => {
    expect(byId(findings, 'meta:title')).toMatchObject({
      code: 'meta.title.length',
      data: { value: 'Hi', length: 2, passMin: 50, passMax: 60, warnMin: 10, warnMax: 70 },
    });
  });
  test('robots syntax lists each error line with its code and raw text', () => {
    expect(byId(findings, 'robots:syntax')).toMatchObject({
      code: 'robots.syntax.mixed',
      data: {
        errorCount: 2,
        errors: [
          { line: 3, code: 'unknown_directive', directive: 'foo', lineText: 'Foo: /x' },
          { line: 4, code: 'missing_colon', directive: null, lineText: 'no colon here' },
        ],
      },
    });
  });
  test('a missing CSP lists the external origins and inline counts', () => {
    expect(byId(findings, 'security:content-security-policy')).toMatchObject({
      code: 'security.csp.missing',
      data: {
        origins: { scripts: ['https://cdn.searchunit.io'] },
        inlineScripts: 1,
        inlineStyles: 1,
      },
    });
  });
  test('sitemap carries its counts', () => {
    expect(byId(findings, 'discovery:sitemap')).toMatchObject({
      code: 'sitemap.listed',
      data: { urlCount: 1, filesRead: 1, coverage: 'complete', auditedUrlListed: true },
    });
  });
  test('CrUX carries the metric values and the error codes', () => {
    expect(byId(findings, 'discovery:crux')).toMatchObject({
      code: 'crux.cwv',
      data: {
        errorCodes: [],
        urlCwvPass: false,
        metrics: [
          { scope: 'url', metric: 'largest_contentful_paint', p75: 2100, rating: 'good' },
          { scope: 'url', metric: 'cumulative_layout_shift', p75: 0.3, rating: 'poor' },
        ],
      },
    });
  });
  test('a blocker names its component and cap', () => {
    expect(byId(findings, 'blocker:thin_content')).toMatchObject({
      code: 'blocker.thin_content',
      data: { blocker: 'thin_content', component: 'content_quality', cap: 35 },
    });
  });
  test('an llms.txt issue keeps the full line, and llms-full.txt issues reach the payload', () => {
    const bundle = richBundle(MESSY_HTML);
    const syntax = byId(reportFindings(bundle), 'llms:syntax');

    expect(syntax).toMatchObject({
      code: 'llms.syntax',
      data: { errorCount: 1, errors: [{ line: 6, code: 'invalid_list_link' }] },
    });
    expect(syntax?.data?.errors).toEqual([expect.objectContaining({ lineText: LONG_LINE })]);
    expect(byId(reportFindings(bundle), 'llms-full:full_syntax')).toMatchObject({
      code: 'llms_full.syntax',
      data: { errors: [{ line: 1, code: 'content_before_h1', lineText: 'intro before title' }] },
    });
  });
});

function textFile(url: string, body: string): FetchOutcome {
  return {
    ok: true,
    requestedUrl: url,
    finalUrl: url,
    status: 200,
    contentType: 'text/plain',
    body,
    fetchedAt: '2026-10-01T00:00:00.000Z',
    headers: {},
    redirectChain: [url],
    responseTimeMs: 1,
  };
}

describe('llms.txt issues', () => {
  test('discovery lists llms-full.txt issues and the whole line of each syntax issue', async () => {
    const spy = spyOn(fetchModule, 'fetchPublicUrl').mockImplementation(async (url: string) =>
      textFile(url, url.endsWith('/llms-full.txt') ? LLMS_FULL : LLMS),
    );

    try {
      const result = await fetchLlmsTxt('https://example.com/');

      expect(result.issues).toContainEqual({
        code: 'invalid_list_link',
        line: 6,
        text: LONG_LINE.slice(0, 50),
        lineText: LONG_LINE,
      });
      expect(result.full_issues).toContainEqual({
        code: 'content_before_h1',
        line: 1,
        text: 'intro before title',
        lineText: 'intro before title',
      });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('score bands', () => {
  test.each<[number | null, ScoreBand | null]>([
    [null, null],
    [85, 'excellent'],
    [84, 'good'],
    [70, 'good'],
    [69, 'moderate'],
    [55, 'moderate'],
    [54, 'below_average'],
    [40, 'below_average'],
    [39, 'needs_attention'],
  ])('maps %p to %p', (value, band) => {
    expect(scoreBand(value)).toBe(band);
  });
  test('the report prints a band next to each label', () => {
    const report = buildAuditReport(bundleFromHtml(PAGE_HTML));

    expect(report.scores.band).toBe('moderate');
    expect(report.kindScores.seo.band).toBe('moderate');
    expect(report.seo.scores.band).toBe('moderate');
  });
});
