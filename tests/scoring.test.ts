import { describe, expect, test } from 'bun:test';
import { DEFAULT_MAX_BODY_BYTES } from '../src/lib/maxBodyBytes.ts';
import type { EvidenceType, ScoreComponentId, ScoreLabel } from '../src/engine/types.ts';
import { citabilityWordCount, type CitabilityText } from '../src/engine/citabilityBlocks.ts';
import {
  citationFlags,
  computeAuditScores,
  confidenceValue,
  crawlabilityScore,
  LIVE_RETRIEVAL_BOTS,
  scoreCitabilityTexts,
  scoreConfidence,
  scoreForKind,
  scoreLabel,
  type CriticalBlocker,
} from '../src/engine/scoring.ts';
import { criticalPastIndexLimit } from '../src/engine/discovery.ts';
import { parseRobotsTxt } from '../src/engine/robotsTxtParser.ts';
import { parseHtmlPage } from '../src/engine/htmlParser.ts';
import type { DiscoveryBundle } from '../src/engine/discovery.ts';
import { PAGE_HTML, bundleFromHtml, cruxGoodFixture } from './engine-fixtures.ts';

const URL = 'https://example.com/';

describe('scoreLabel', () => {
  test.each<[number | null, ScoreLabel | null]>([
    [null, null],
    [85, 'Excellent'],
    [70, 'Good'],
    [55, 'Moderate'],
    [40, 'Below Average'],
    [39, 'Needs Attention'],
  ])('maps %p to %p', (value, label) => {
    expect(scoreLabel(value)).toBe(label);
  });
});

/** Blocker ids when robots.txt closes the given bots on the audited path. */
function blockerIdsWhenClosed(bots: ReadonlySet<string>): string[] {
  const bundle = bundleFromHtml(PAGE_HTML);
  const blockers: CriticalBlocker[] = [];

  bundle.crawlerAccess = {
    ...bundle.crawlerAccess,
    crawlers: bundle.crawlerAccess.crawlers.map((crawler) =>
      bots.has(crawler.bot) ? { ...crawler, status: 'blocked' as const } : crawler,
    ),
  };
  computeAuditScores(bundle, blockers);

  return blockers.map((blocker) => blocker.id);
}

/** Component score for `bundle`, or -1 when the component has none. */
function scoreWith(
  html: string,
  change: (bundle: DiscoveryBundle) => void,
  component: ScoreComponentId,
): number {
  const bundle = bundleFromHtml(html);

  change(bundle);

  return (
    computeAuditScores(bundle).breakdown.find((row) => row.component === component)?.score ?? -1
  );
}

function crawlabilityAtChain(chain_length: number): number {
  const bundle = bundleFromHtml(PAGE_HTML);

  bundle.redirects = { ...bundle.redirects, chain_length };

  return crawlabilityScore(bundle);
}

function citabilityWithCrawler(status: 'restricted' | 'blocked'): number {
  return scoreWith(
    PAGE_HTML,
    (bundle) => {
      bundle.crawlerAccess = {
        ...bundle.crawlerAccess,
        crawlers: bundle.crawlerAccess.crawlers.map((crawler) =>
          crawler.bot === 'GPTBot' ? { ...crawler, status } : crawler,
        ),
      };
    },
    'ai_citability_visibility',
  );
}

function platformWithSameAs(sameAs: string[]): number {
  return scoreWith(
    PAGE_HTML,
    (bundle) => {
      bundle.auditedPage.structuredData.blocks = bundle.auditedPage.structuredData.blocks.map(
        (block) => ({ ...block, sameAs }),
      );
    },
    'platform_optimization',
  );
}

function contentWith(change: (bundle: DiscoveryBundle) => void): number {
  return scoreWith(PAGE_HTML, change, 'content_quality');
}

function structuredWithReference(reference: string): number {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': 'https://example.com/#org', name: 'Example' },
      { '@type': 'WebPage', '@id': 'https://example.com/#page', publisher: { '@id': reference } },
    ],
  })}</script></head><body><main><h1>T</h1><p>${'word '.repeat(200)}</p></main></body></html>`;

  return scoreWith(html, () => undefined, 'structured_data');
}

describe('computeAuditScores', () => {
  test('scores the PAGE_HTML fixture with known values', () => {
    const scores = computeAuditScores(bundleFromHtml(PAGE_HTML));

    expect(scores.overall).toBe(59);
    expect(scores.label).toBe('Moderate');
    expect(scores.confidence).toBe('medium');
    expect(scores.breakdown.map((row) => row.component)).toEqual([
      'ai_citability_visibility',
      'content_quality',
      'technical_foundations',
      'structured_data',
      'platform_optimization',
    ]);
  });
  test('URL-level CrUX field data raises confidence to high', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.crux = cruxGoodFixture(bundle.auditedPage.url);
    expect(computeAuditScores(bundle).confidence).toBe('high');
  });
  test('CrUX rows for another URL do not label this page as direct', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.crux = cruxGoodFixture('https://searchunit.io/');
    expect(
      computeAuditScores(bundle).breakdown.find((row) => row.component === 'technical_foundations')
        ?.evidence_type,
    ).toBe('mixed');
  });
  test('no crawler rows leaves AI citability to the page citability score', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.crawlerAccess = { ...bundle.crawlerAccess, crawlers: [] };
    expect(
      computeAuditScores(bundle).breakdown.find(
        (row) => row.component === 'ai_citability_visibility',
      )?.score,
    ).toBe(bundle.auditedPage.citability.page_score);
  });
  test('confidence rounds to the nearest point before the label', () => {
    const bundle = bundleFromHtml(PAGE_HTML);
    const evidence: EvidenceType[] = ['direct', 'mixed', 'mixed', 'direct', 'proxy'];

    bundle.auditedPage.citability = {
      ...bundle.auditedPage.citability,
      blocks: Array.from({ length: 10 }, () => bundle.auditedPage.citability.blocks[0]!),
      weakBlocks: [],
    };
    // Sample 100 x 0.4, no CrUX freshness 50 x 0.3, evidence 82 x 0.3 = 79.6.
    const breakdown = computeAuditScores(bundle).breakdown.map((row, index) => ({
      ...row,
      score: 50,
      evidence_type: evidence[index]!,
    }));

    expect(scoreConfidence(breakdown, bundle)).toBe('high');
  });
  test('each redirect hop after the first costs 10 crawlability points, at most 20', () => {
    expect(crawlabilityAtChain(1) - crawlabilityAtChain(2)).toBe(10);
    expect(crawlabilityAtChain(0)).toBe(crawlabilityAtChain(1));
    expect(crawlabilityAtChain(0) - crawlabilityAtChain(3)).toBe(20);
    expect(crawlabilityAtChain(3)).toBe(crawlabilityAtChain(6));
  });
  test('a restricted crawler scores like a blocked one', () => {
    expect(citabilityWithCrawler('restricted')).toBe(citabilityWithCrawler('blocked'));
  });
  test('statistics on the page add to content depth', () => {
    expect(
      contentWith((bundle) => (bundle.auditedPage.contentSignals.statistic_snippet_count = 3)),
    ).toBeGreaterThan(contentWith(() => undefined));
  });
  test('a trust page (contact, privacy, or terms) adds to E-E-A-T', () => {
    const withContact = contentWith((bundle) => {
      bundle.auditedPage.trustPages = {
        ...bundle.auditedPage.trustPages,
        contact: 'https://example.com/contact',
      };
    });

    expect(withContact).toBeGreaterThan(contentWith(() => undefined));
  });
  test('image alt moves content quality through editorial', () => {
    const withAlt = contentWith((bundle) => {
      bundle.auditedPage.images = { ...bundle.auditedPage.images, total: 2, withAlt: 2 };
    });
    const noAlt = contentWith((bundle) => {
      bundle.auditedPage.images = { ...bundle.auditedPage.images, total: 2, withAlt: 0 };
    });

    expect(withAlt).toBeGreaterThan(noAlt);
  });
  test('sameAs does not change the platform score', () => {
    expect(platformWithSameAs(['https://searchunit.io/profile'])).toBe(platformWithSameAs([]));
  });
  test('a graph whose @id references all resolve scores higher than unresolved ones', () => {
    expect(structuredWithReference('https://example.com/#org')).toBeGreaterThan(
      structuredWithReference('https://example.com/#missing'),
    );
  });
  test('citation flags switch at the rubric edges: ready above 70, unlikely below 30', () => {
    expect(citationFlags(70).citation_ready).toBe(false);
    expect(citationFlags(71).citation_ready).toBe(true);
    expect(citationFlags(30).citation_unlikely).toBe(false);
    expect(citationFlags(29).citation_unlikely).toBe(true);
  });
  test('fewer than 10 useful citability blocks counts citability as half a sample', () => {
    const full = bundleFromHtml(PAGE_HTML);
    const small = bundleFromHtml(PAGE_HTML);

    full.auditedPage.citability = {
      ...full.auditedPage.citability,
      blocks: Array.from({ length: 10 }, () => full.auditedPage.citability.blocks[0]!),
      weakBlocks: [],
    };
    small.auditedPage.citability = { ...full.auditedPage.citability, blocks: [] };

    const value = (bundle: typeof full) =>
      confidenceValue(computeAuditScores(bundle).breakdown, bundle);

    // Half of one of five components is 10 coverage points, so 4 confidence points.
    expect(value(full) - value(small)).toBeCloseTo(4);
  });
  test('a CrUX result with no field data does not count as fresh data', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.crux = {
      status: 'completed',
      errors: [],
      errorCodes: [],
      results: [
        {
          url: bundle.auditedUrl,
          origin: 'https://example.com',
          status: 'no_data',
          url_data: null,
          origin_data: null,
          errors: [],
        },
      ],
    };
    expect(computeAuditScores(bundle).confidence).toBe(
      computeAuditScores(bundleFromHtml(PAGE_HTML)).confidence,
    );
  });
  test.each([
    // A body of exactly 2 MiB is over the limit once the response headers are counted, so
    // critical markup past the cut blocks it. Without headers the flag would be false.
    [DEFAULT_MAX_BODY_BYTES, true, true],
    [DEFAULT_MAX_BODY_BYTES + 1, false, false],
    [DEFAULT_MAX_BODY_BYTES + 1, true, true],
  ])(
    'HTML of %p bytes with critical markup past the cut %p gives oversized_html: %p',
    (byteLength, critical, blocked) => {
      const bundle = bundleFromHtml(PAGE_HTML);
      const blockers: CriticalBlocker[] = [];

      bundle.auditedPage.byteLength = byteLength;
      bundle.auditedPage.criticalPastIndexLimit = critical;
      computeAuditScores(bundle, blockers);

      const oversized = blockers.find((blocker) => blocker.id === 'oversized_html');

      expect(oversized !== undefined).toBe(blocked);

      if (blocked) {
        expect(oversized).toEqual({
          id: 'oversized_html',
          component: 'technical_foundations',
          cap: 60,
        });
      }
    },
  );
});

function citabilityWithBlocked(bot: string): number {
  const bundle = bundleFromHtml(PAGE_HTML);

  bundle.crawlerAccess = {
    ...bundle.crawlerAccess,
    crawlers: bundle.crawlerAccess.crawlers.map((crawler) =>
      crawler.bot === bot ? { ...crawler, status: 'blocked' as const } : crawler,
    ),
  };

  return (
    computeAuditScores(bundle).breakdown.find((row) => row.component === 'ai_citability_visibility')
      ?.score ?? -1
  );
}

describe('scoreForKind', () => {
  test('geo uses citability and platform components from PAGE_HTML', () => {
    const geo = scoreForKind('geo', computeAuditScores(bundleFromHtml(PAGE_HTML)));

    expect(geo.value).toBe(47);
    expect(geo.label).toBe('Below Average');
    expect(geo.breakdown.map((row) => row.component)).toEqual([
      'ai_citability_visibility',
      'platform_optimization',
    ]);
  });
  test('seo uses content, technical and structured components from PAGE_HTML', () => {
    const seo = scoreForKind('seo', computeAuditScores(bundleFromHtml(PAGE_HTML)));

    expect(seo.value).toBe(68);
    expect(seo.breakdown.map((row) => row.component)).toEqual([
      'content_quality',
      'technical_foundations',
      'structured_data',
    ]);
  });
  test('a blocked Claude-SearchBot (live retrieval) lowers AI citability more than a blocked ClaudeBot (training)', () => {
    expect(citabilityWithBlocked('Claude-SearchBot')!).toBeLessThan(
      citabilityWithBlocked('ClaudeBot')!,
    );
  });
  test('live_retrieval_blocked needs every live bot closed, and ignores a blocked ClaudeBot', () => {
    expect(blockerIdsWhenClosed(LIVE_RETRIEVAL_BOTS)).toContain('live_retrieval_blocked');
    expect(blockerIdsWhenClosed(new Set(['ClaudeBot']))).not.toContain('live_retrieval_blocked');
  });
});

const paragraph = (text: string): CitabilityText => ({ text, kind: 'paragraph' });
const structureOf = (words: number): number | undefined =>
  scoreCitabilityTexts([paragraph('word '.repeat(words))]).blocks[0]?.dimensions.structure;
const dimensionsOf = (text: string) =>
  scoreCitabilityTexts([paragraph(text)]).blocks[0]?.dimensions;

describe('scoreCitabilityTexts', () => {
  test('the answer block gets the sentence bonus for 1 to 3 sentences only', () => {
    const sentence =
      'Alpha is a tool that helps teams check every page for search engines and AI assistants, with clear fixes for each issue found on the page today during the audit run.';
    const answer = (count: number) =>
      dimensionsOf(Array(count).fill(sentence).join(' '))!.answer_block;

    expect(answer(3)).toBe(answer(1));
    expect(answer(3) - answer(4)).toBe(10);
  });
  test('etc. ends a sentence in the answer block', () => {
    const sentence =
      'Alpha is a tool that helps teams check every page for search engines and AI assistants, with clear fixes for each issue found on the page today during the audit run.';
    const tail = (text: string) => dimensionsOf(`${sentence} ${text}`)!.answer_block;

    expect(tail('Use tools, etc. Fast. Easy.')).toBe(tail('Use tools, and more. Fast. Easy.'));
  });
  test('an abbreviation adds no sentence to self-containment', () => {
    const rest =
      'checks every page for search engines and AI assistants with clear fixes for each issue found on the page today during the audit run.';
    const withAbbreviation = dimensionsOf(`Our team, e.g. the content group, ${rest}`)!;
    const spelledOut = dimensionsOf(`Our team, for example the content group, ${rest}`)!;

    expect(withAbbreviation.self_containment).toBe(spelledOut.self_containment);
  });
  test('an abbreviation does not end a sentence', () => {
    const sentence =
      'Alpha is a tool that helps teams check every page for search engines and AI assistants, with clear fixes for each issue found on the page today during the audit run.';
    const tail = (text: string) => dimensionsOf(`${sentence} ${text}`)!.answer_block;

    expect(tail('Use tools, e.g. Lighthouse. It works.')).toBe(
      tail('Use tools with Lighthouse. It works.'),
    );
    expect(tail('Ask Dr. Smith, vs. Mr. Lee. It works.')).toBe(
      tail('Ask the doctor with the lawyer. It works.'),
    );
  });
  test('caps block text at 1500 characters and keeps a 120 character preview', () => {
    const text = 'alpha '.repeat(400);
    const summary = scoreCitabilityTexts([paragraph(text)]);
    const block = summary.blocks[0];

    expect(text.length).toBeGreaterThan(1500);
    expect(block?.text).toBe(text.slice(0, 1500));
    expect(block?.text_preview).toBe(text.slice(0, 120));
    expect(block?.word_count).toBe(citabilityWordCount(text));
    expect(summary.blocksTruncated).toBe(false);
  });
  test('keeps the full block text when the cap is infinite', () => {
    const text = 'alpha '.repeat(400);

    expect(scoreCitabilityTexts([paragraph(text)], Number.POSITIVE_INFINITY).blocks[0]?.text).toBe(
      text,
    );
  });
  test('the 134-167 word range is a readiness flag, not a structure bonus', () => {
    expect(structureOf(150)).toBe(structureOf(100));
  });
  test('a list block gets the list structure bonus and a paragraph does not', () => {
    const text = 'word '.repeat(40);
    const structure = (kind: CitabilityText['kind']): number | undefined =>
      scoreCitabilityTexts([{ text, kind }]).blocks[0]?.dimensions.structure;

    expect(structure('list')! - structure('paragraph')!).toBe(25);
  });
  test('self containment counts the Portuguese copula "é" as a whole word', () => {
    const subject = 'palavra '.repeat(40);
    const selfContainment = (verb: string): number | undefined =>
      scoreCitabilityTexts([paragraph(`${subject}${verb} útil.`)]).blocks[0]?.dimensions
        .self_containment;

    expect(selfContainment('é')! - selfContainment('tem')!).toBe(15);
  });
  test('an NFD "é" scores the same as the composed form', () => {
    const sentence = `${'palavra '.repeat(40)}é útil.`;

    expect(dimensionsOf(sentence.normalize('NFD'))).toEqual(
      dimensionsOf(sentence.normalize('NFC')),
    );
  });
  test('ranks the highest scoring block first', () => {
    const weak = 'word '.repeat(30);
    const strong = `${'word '.repeat(40)} In 2024, according to our study, 12 percent stayed.`;
    const summary = scoreCitabilityTexts([paragraph(weak), paragraph(strong)]);

    expect(summary.blocks[0]?.text).toContain('2024');
    expect(summary.blocks[0]?.score).toBeGreaterThan(summary.blocks[1]?.score ?? 0);
  });
  test('keeps 12 high and 12 low blocks, and marks truncation only past both lists', () => {
    const uniform = Array.from({ length: 13 }, () => 'word '.repeat(25));
    const small = scoreCitabilityTexts(uniform.map(paragraph));

    expect(small.blocks).toHaveLength(12);
    expect(small.weakBlocks).toHaveLength(1);
    expect(small.blocksTruncated).toBe(false);

    const varied = Array.from({ length: 25 }, (_, index) => {
      const marker = index === 0 ? 'In 2024, according to our study, 12 percent stayed.' : 'note';

      return `${marker} ${'word '.repeat(30 + index)}`;
    });
    const large = scoreCitabilityTexts(varied.map(paragraph));

    expect(large.blocks).toHaveLength(12);
    expect(large.weakBlocks).toHaveLength(12);
    expect(large.blocksTruncated).toBe(true);
    expect(large.blocks[0]?.score).toBeGreaterThanOrEqual(large.weakBlocks[0]?.score ?? 0);
  });
});

describe('criticalPastIndexLimit', () => {
  const padding = ' '.repeat(DEFAULT_MAX_BODY_BYTES);

  test('response headers count toward the 2 MiB, so the body is cut earlier', () => {
    // The canonical starts 200 bytes before the body cap: inside it with no headers, past it with 300.
    const prefix = '<html><head></head><body><p>';
    const canonical = '<link rel="canonical" href="https://example.com/a"/></body></html>';
    const html = `${prefix}${'w'.repeat(DEFAULT_MAX_BODY_BYTES - 200 - prefix.length)}${canonical}`;
    const parsed = parseHtmlPage(html, URL);

    expect(criticalPastIndexLimit(html, parsed, URL, 0)).toBe(false);
    expect(criticalPastIndexLimit(html, parsed, URL, 300)).toBe(true);
  });

  test('is true when JSON-LD sits past the 2 MiB cut', () => {
    const html = PAGE_HTML.replace(
      '</body>',
      `${padding}<script type="application/ld+json">{"@type":"Thing"}</script></body>`,
    );

    expect(criticalPastIndexLimit(html, parseHtmlPage(html, URL), URL)).toBe(true);
  });
  test('is true when a googlebot meta robots tag sits past the cut', () => {
    const html = PAGE_HTML.replace(
      '</body>',
      `${padding}<meta name="googlebot" content="noindex"></body>`,
    );

    expect(criticalPastIndexLimit(html, parseHtmlPage(html, URL), URL)).toBe(true);
  });
  test('is false when only padding sits past the cut', () => {
    const html = `${PAGE_HTML}${padding}`;

    expect(criticalPastIndexLimit(html, parseHtmlPage(html, URL), URL)).toBe(false);
  });
});

test('robots.txt blocking Googlebot gives noindex_or_error', () => {
  const bundle = bundleFromHtml(PAGE_HTML);
  const blockers: CriticalBlocker[] = [];

  bundle.crawlerAccess = {
    ...bundle.crawlerAccess,
    crawlers: bundle.crawlerAccess.crawlers.map((crawler) =>
      crawler.bot === 'Googlebot' ? { ...crawler, status: 'blocked' as const } : crawler,
    ),
  };
  computeAuditScores(bundle, blockers);

  expect(blockers.some((blocker) => blocker.id === 'noindex_or_error')).toBe(true);
});

test('a Googlebot Disallow on the audited path gives noindex_or_error, another path does not', () => {
  const robots = 'User-agent: Googlebot\nDisallow: /private/\n';
  const blockerIdsFor = (path: string): string[] => {
    const bundle = bundleFromHtml(PAGE_HTML);
    const blockers: CriticalBlocker[] = [];

    bundle.crawlerAccess = parseRobotsTxt(robots, path);
    computeAuditScores(bundle, blockers);

    return blockers.map((blocker) => blocker.id);
  };

  expect(blockerIdsFor('/private/x')).toContain('noindex_or_error');
  expect(blockerIdsFor('/')).not.toContain('noindex_or_error');
});
