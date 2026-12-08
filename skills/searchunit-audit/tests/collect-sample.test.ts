import { describe, expect, test } from 'bun:test';
import {
  buildBriefMarkdown,
  detectMissingTools,
  extractBrandTarget,
  isBlockedByWildcard,
  isSafeUrl,
  selectContextCandidates,
  templateClassOf,
} from '../scripts/collect-sample.mjs';

describe('isSafeUrl', () => {
  const allowed = new Set(['example.com']);

  test('allows http and https on the allowed host (ignoring www)', () => {
    expect(isSafeUrl('https://www.example.com/blog/post', allowed)).toBe(true);
    expect(isSafeUrl('http://example.com/a?b=1', allowed)).toBe(true);
  });

  test('rejects off-host, non-http schemes, and shell metacharacters', () => {
    expect(isSafeUrl('https://searchunit.io/post', allowed)).toBe(false);
    expect(isSafeUrl('javascript:alert(1)', allowed)).toBe(false);
    expect(isSafeUrl('https://example.com/a;rm -rf', allowed)).toBe(false);
    expect(isSafeUrl('https://example.com/a$HOME', allowed)).toBe(false);
    expect(isSafeUrl('https://example.com/a`id`', allowed)).toBe(false);
  });
});

describe('isBlockedByWildcard', () => {
  test('blocks only when raw_present is true and longest match is Disallow: /', () => {
    const crawlerAccess = {
      raw_present: true,
      wildcardRules: { allow: ['/blog/public'], disallow: ['/'] },
    };

    expect(isBlockedByWildcard('https://example.com/private', crawlerAccess)).toBe(true);
    expect(isBlockedByWildcard('https://example.com/blog/public', crawlerAccess)).toBe(false);
    expect(
      isBlockedByWildcard('https://example.com/private', {
        raw_present: false,
        wildcardRules: crawlerAccess.wildcardRules,
      }),
    ).toBe(false);
  });

  test('treats narrower Disallow paths as restricted, not blocked', () => {
    const crawlerAccess = {
      raw_present: true,
      wildcardRules: { allow: [], disallow: ['/admin'] },
    };

    expect(isBlockedByWildcard('https://example.com/admin/users', crawlerAccess)).toBe(false);
  });
});

describe('selectContextCandidates', () => {
  test('selects canonical, hreflang (max 3), homepage, sibling, author, pagination, breadcrumb, policy, contrast', () => {
    const cli = {
      url: 'https://example.com/blog/post-1?page=2',
      discovery: {
        pageKind: 'article',
        crawlerAccess: { raw_present: true, wildcardRules: { allow: [], disallow: ['/blocked'] } },
        sitemap: {
          urls: [
            { loc: 'https://example.com/blog/post-2' },
            { loc: 'https://example.com/privacidade' },
          ],
        },
        auditedPage: {
          url: 'https://example.com/blog/post-1?page=2',
          pageKind: 'article',
          canonicalUrl: 'https://example.com/blog/post-1',
          hreflangLinks: [
            { lang: 'en', href: 'https://example.com/en/post-1' },
            { lang: 'es', href: 'https://example.com/es/post-1' },
            { lang: 'fr', href: 'https://example.com/fr/post-1' },
            { lang: 'de', href: 'https://example.com/de/post-1' },
          ],
          author: { urls: ['https://searchunit.io/a', 'https://example.com/author/jane'] },
          pagination: {
            prev: 'https://example.com/blog/post-1?page=1',
            next: 'https://example.com/blog/post-1?page=3',
          },
          breadcrumbParent: 'https://example.com/blog/',
          internalLinks: [],
        },
      },
    };

    const { candidates } = selectContextCandidates(cli, {
      contrastUrl: 'https://searchunit.io/article',
    });
    const byRole = (role) => candidates.filter((c) => c.role === role).map((c) => c.url);

    expect(byRole('canonical')).toEqual(['https://example.com/blog/post-1']);
    expect(byRole('hreflang')).toHaveLength(3);
    expect(byRole('homepage')).toEqual(['https://example.com/']);
    expect(byRole('sibling')).toEqual(['https://example.com/blog/post-2']);
    expect(byRole('author')).toEqual(['https://example.com/author/jane']);
    expect(byRole('pagination')).toEqual(['https://example.com/blog/post-1?page=1']);
    expect(byRole('breadcrumb')).toEqual(['https://example.com/blog/']);
    expect(byRole('policy')).toEqual(['https://example.com/privacidade']);
    expect(byRole('contrast')).toEqual(['https://searchunit.io/article']);
  });

  test('falls back to internalLinks for sibling when pageKind is Undefined', () => {
    const cli = {
      url: 'https://example.com/docs/intro',
      discovery: {
        pageKind: 'Undefined',
        sitemap: { urls: [] },
        auditedPage: {
          url: 'https://example.com/docs/intro',
          pageKind: 'Undefined',
          internalLinks: [
            { href: 'https://example.com/about' },
            { href: 'https://example.com/docs/setup' },
          ],
        },
      },
    };

    const { candidates, skipped } = selectContextCandidates(cli);

    expect(candidates.find((c) => c.role === 'sibling')?.url).toBe(
      'https://example.com/docs/setup',
    );
    expect(skipped).toContainEqual({
      role: 'sibling',
      note: 'chosen from internalLinks, pageKind Undefined.',
    });
  });

  test('skips homepage when primary is already root', () => {
    const cli = {
      url: 'https://example.com/',
      discovery: {
        pageKind: 'home',
        auditedPage: { url: 'https://example.com/', pageKind: 'home', internalLinks: [] },
      },
    };

    const { candidates } = selectContextCandidates(cli);

    expect(candidates.some((c) => c.role === 'homepage')).toBe(false);
    expect(templateClassOf('https://example.com/produtos/item')).toBe('commercial');

    const withBareContrast = selectContextCandidates(cli, { contrastUrl: 'searchunit.io' });

    expect(withBareContrast.candidates.find((c) => c.role === 'contrast')?.url).toBe(
      'https://searchunit.io',
    );
  });
});

describe('detectMissingTools & buildBriefMarkdown', () => {
  test('flags chrome when CSR or <120 words and lighthouse when CrUX absent', () => {
    const cli = {
      url: 'https://example.com/',
      cruxApiKeyAvailable: false,
      lighthouse: { reason: 'binary-missing', install: 'npm install -g lighthouse' },
      discovery: {
        renderedPage: { reason: 'chrome-missing', install: 'Install Chrome' },
        auditedPage: { wordCount: 50, jsRenderingRisk: { isLikelyCsr: true } },
      },
    };

    const missing = detectMissingTools(cli);

    expect(missing).toEqual([
      { tool: 'chrome', reason: 'chrome-missing', needed: true, install: 'Install Chrome' },
      {
        tool: 'lighthouse',
        reason: 'binary-missing',
        needed: true,
        install: 'npm install -g lighthouse',
      },
    ]);
  });

  test('formats brief markdown with manifest and previous diff', () => {
    const md = buildBriefMarkdown({
      work: '/tmp/work',
      runDir: 'docs/searchunit-audit/2026-12-01_10-00/',
      url: 'https://example.com/',
      binLabel: 'searchunit',
      cli: {
        url: 'https://example.com/',
        kindScores: { overview: { value: 70 }, geo: { value: 65 }, seo: { value: 75 } },
        discovery: {
          auditScope: { level: 'page', pagesScored: 1 },
          auditedPage: { url: 'https://example.com/', statusCode: 200, wordCount: 500 },
        },
      },
      manifest: {
        missingTools: [],
        contexts: [],
        skipped: [{ role: 'sibling', note: 'not sampled, no template peer.' }],
        gsc: { status: 'not used', reason: 'token-missing' },
      },
      contextFacts: {
        query: { value: 'example', source: 'h1', assumed: true },
        indexation: { source: 'payload' },
      },
      previousDiff: null,
    });

    expect(md).toContain('- Target URL: https://example.com/');
    expect(md).toContain('- gsc: not used (token-missing)');
    expect(md).toContain('- Query: assumption. example (source: h1)');
    expect(md).toContain('- Previous run: none.');
  });

  test('extractBrandTarget reads Organization name, host, and deduplicated sameAs', () => {
    const cli = {
      url: 'https://www.example.com/post',
      discovery: {
        auditedPage: {
          url: 'https://www.example.com/post',
          structuredData: {
            blocks: [
              {
                type: 'Organization',
                name: 'Acme Corp',
                sameAs: ['https://x.com/acme', 'https://github.com/acme'],
              },
              { type: 'Person', name: 'Jane', sameAs: ['https://x.com/acme'] },
            ],
          },
        },
      },
    };

    expect(extractBrandTarget(cli)).toEqual({
      entity: 'Acme Corp',
      host: 'example.com',
      sameAs: ['https://x.com/acme', 'https://github.com/acme'],
    });
  });
});
