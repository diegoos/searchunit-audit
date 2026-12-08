import { describe, expect, test } from 'bun:test';
import { parseHtmlPage } from '../src/engine/htmlParser.ts';
import { extractStructuredData } from '../src/engine/parsers/structuredData.ts';
import { analyzeSchema } from '../src/tools/schema/analyzeSchema.ts';
import { parseSchema } from '../src/tools/schema/parseSchema.ts';
import { getRulesForType, isKnownType } from '../src/tools/schema/schemaRules.ts';

const ORG_HTML = `

<html>

  <script type="application/ld+json">

  {

    "@context": "https://schema.org",

    "@type": "Organization",

    "name": "Example Org",

    "url": "https://example.com",

    "logo": "https://example.com/logo.svg",

    "sameAs": ["https://twitter.com/example"]
  }

  </script>
</html>
`;

/** `idReferences` of a page whose JSON-LD graph is `graph`, served from `pageUrl`. */
function idReferencesOf(graph: unknown[], pageUrl: string) {
  const html = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': graph,
  })}</script></head><body><p>Hi</p></body></html>`;

  return parseHtmlPage(html, pageUrl).structuredData.idReferences;
}

describe('parseSchema', () => {
  test('extracts JSON-LD blocks with types and no parse error', () => {
    const blocks = parseSchema(ORG_HTML);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.index).toBe(0);
    expect(blocks[0]?.types).toContain('Organization');
    expect(blocks[0]?.parseError).toBeUndefined();
    expect(blocks[0]?.json).toMatchObject({ name: 'Example Org' });
    expect(blocks[0]?.raw).toContain('Organization');
  });
  test('reports parse error for invalid JSON', () => {
    const html = `<html><script type="application/ld+json">{invalid}</script></html>`;
    const blocks = parseSchema(html);

    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.parseError).toBeDefined();
    expect(blocks[0]?.json).toBeNull();
    expect(blocks[0]?.types).toEqual([]);
  });
  test('splits @graph into one block per entity', () => {
    const html = `<html><script type="application/ld+json">{
      "@context":"https://schema.org",
      "@graph":[
        {"@type":"NewsArticle","headline":"News","author":{"@type":"Person","name":"Desk"},"datePublished":"2026-09-10"},
        {"@type":"Organization","name":"Example News","url":"https://example.com"}
      ]
    }</script></html>`;

    const blocks = parseSchema(html);

    expect(blocks.map((block) => block.types[0])).toEqual(['NewsArticle', 'Organization']);
  });
});

describe('schemaRules', () => {
  test('getRulesForType returns required and recommended props', () => {
    expect(getRulesForType('Organization')).toEqual({
      required: ['name', 'url'],
      recommended: ['logo', 'sameAs', 'contactPoint', 'description'],
    });
    expect(getRulesForType('NewsArticle')?.required).toEqual([
      'headline',
      'datePublished',
      'author',
    ]);
    expect(getRulesForType('ReportageNewsArticle')).toEqual(getRulesForType('NewsArticle'));
    expect(getRulesForType('UnknownType')).toBeNull();
  });
  test('isKnownType is true for aliases and false for unknown types', () => {
    expect(isKnownType('ReportageNewsArticle')).toBe(true);
    expect(isKnownType('NotAType')).toBe(false);
  });
});

describe('analyzeSchema prototype keys', () => {
  test.each(['constructor', 'toString', '__proto__'])(
    '@type %s is an unknown type without throwing',
    (type) => {
      const analysis = analyzeSchema(
        parseSchema(
          `<html><script type="application/ld+json">{"@type":"${type}","name":"x"}</script></html>`,
        ),
      );

      expect(analysis.blocks[0]?.checks.map((check) => check.id)).not.toContain('required_props');
      expect(isKnownType(type)).toBe(false);
      expect(getRulesForType(type)).toBeNull();
    },
  );
});

describe('analyzeSchema', () => {
  test('returns score overallStatus and block checks for valid Organization', () => {
    const analysis = analyzeSchema(parseSchema(ORG_HTML));

    expect(analysis.score).toBeGreaterThanOrEqual(70);
    expect(['pass', 'warn', 'fail']).toContain(analysis.overallStatus);
    expect(analysis.blocks).toHaveLength(1);
    const block = analysis.blocks[0]!;

    expect(block.types).toContain('Organization');
    expect(block.score).toBeGreaterThanOrEqual(0);
    expect(['pass', 'warn']).toContain(block.status);
    expect(block.checks.map((check) => check.id)).toEqual(
      expect.arrayContaining(['valid_json', 'required_props']),
    );
    expect(block.checks.find((check) => check.id === 'valid_json')?.status).toBe('pass');
    expect(block.checks.find((check) => check.id === 'required_props')?.status).toBe('pass');
  });
  test.each([
    ['a JSON null literal', 'null', 'JSON-LD node is not an object'],
    ['invalid JSON', '{invalid}', expect.any(String)],
  ])('scores %s as a failed block with score 0 without throwing', (_name, body, parseError) => {
    const block = analyzeSchema(
      parseSchema(`<html><script type="application/ld+json">${body}</script></html>`),
    ).blocks[0];

    expect(block).toMatchObject({ score: 0, status: 'fail', parseError });
    expect(block?.checks[0]).toMatchObject({ id: 'valid_json', status: 'fail' });
  });
  test.each([
    ['Article missing author and date', '"headline":"My Article"'],
    ['Article with an empty author', '"headline":"My Article","author":""'],
  ])('required_props fails for %s', (_name, props) => {
    const html = `<html><script type="application/ld+json">{"@context":"https://schema.org","@type":"Article",${props}}</script></html>`;
    const analysis = analyzeSchema(parseSchema(html));

    expect(analysis.blocks[0]?.checks.find((check) => check.id === 'required_props')?.status).toBe(
      'fail',
    );
  });
  test('accepts array and object @context with schema.org', () => {
    const html = `<html><script type="application/ld+json">{
      "@context": ["https://schema.org", {"@language":"en"}],
      "@type":"Organization","name":"Example Org","url":"https://example.com"
    }</script></html>`;
    const analysis = analyzeSchema(parseSchema(html));

    expect(analysis.blocks[0]?.checks.find((check) => check.id === 'context')?.status).toBe('pass');
  });
  test('returns fail when no blocks are found', () => {
    const analysis = analyzeSchema([]);

    expect(analysis).toEqual({ score: 0, overallStatus: 'fail', blocks: [] });
  });
  test('treats schema.org IRI @type as a known type', () => {
    expect(isKnownType('https://schema.org/Article')).toBe(true);
    expect(getRulesForType('https://schema.org/Article')?.required).toContain('headline');

    const html = `<html><script type="application/ld+json">{"@context":"https://schema.org","@type":"https://schema.org/Article","headline":"T","datePublished":"2026-01-01","author":"Ada"}</script></html>`;
    const blocks = parseSchema(html);

    expect(blocks[0]?.types).toContain('Article');
    expect(analyzeSchema(blocks).blocks[0]?.checks.find((c) => c.id === 'type')?.status).toBe(
      'pass',
    );
  });
  test('reads price and availability from offers and keeps the root name', () => {
    const summary = extractStructuredData(
      [
        {
          index: 0,
          raw: '{}',
          json: {
            name: 'Root Name',
            '@graph': [
              {
                '@type': 'Product',
                '@id': 'https://example.com/#product',
                offers: {
                  '@id': 'https://example.com/#offer',
                  price: 19.5,
                  availability: 'https://schema.org/InStock',
                },
              },
            ],
          },
          types: ['Product'],
        },
      ],
      1,
      'https://example.com/',
    );
    const block = summary.blocks[0];

    expect(block?.name).toBe('Root Name');
    expect(block?.id).toBe('https://example.com/#product');
    expect(block?.headline).toBeNull();
    expect(block?.price).toBe('19.5');
    expect(block?.availability).toBe('https://schema.org/InStock');
    expect(block?.referencedIds).toEqual(['https://example.com/#offer']);

    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: 'Widget',
      '@id': 'https://example.com/#widget',
      price: 5,
      offers: [
        {
          '@type': 'Offer',
          price: 12,
          availability: 'InStock',
          '@id': 'https://example.com/#offer',
        },
        { '@type': 'Offer', price: 99 },
      ],
    })}</script></head><body><p>Hi</p></body></html>`;
    const product = parseHtmlPage(html, 'https://example.com/').structuredData.blocks.find(
      (item) => item.type === 'Product',
    );

    expect(product?.name).toBe('Widget');
    expect(product?.price).toBe('5');
    expect(product?.availability).toBe('InStock');
    expect(product?.id).toBe('https://example.com/#widget');
    expect(product?.referencedIds).toEqual(['https://example.com/#offer']);
  });
  test('www and the bare host are the same host for ids', () => {
    const refs = idReferencesOf(
      [
        { '@type': 'Organization', '@id': 'https://www.example.com/#org' },
        { '@type': 'WebPage', publisher: { '@id': 'https://example.com/#org' } },
      ],
      'https://example.com/',
    );

    expect(refs).toEqual({ total: 1, resolved: 1, unresolvedIds: [] });
  });
  test('an http reference resolves to an https definition of the same id', () => {
    const refs = idReferencesOf(
      [
        { '@type': 'Organization', '@id': 'https://example.com/#org' },
        { '@type': 'WebPage', publisher: { '@id': 'http://example.com/#org' } },
      ],
      'https://example.com/',
    );

    expect(refs).toEqual({ total: 1, resolved: 1, unresolvedIds: [] });
  });
  test('ids that differ only by query do not match', () => {
    const refs = idReferencesOf(
      [
        { '@type': 'Product', '@id': 'https://example.com/item?id=1' },
        { '@type': 'WebPage', about: { '@id': 'https://example.com/item?id=2' } },
      ],
      'https://example.com/',
    );

    expect(refs).toEqual({
      total: 1,
      resolved: 0,
      unresolvedIds: ['https://example.com/item?id=2'],
    });
  });
  test('a blank node definition and its reference resolve as plain text', () => {
    const refs = idReferencesOf(
      [
        { '@type': 'Organization', '@id': '_:b0', name: 'Blank' },
        { '@type': 'WebPage', publisher: { '@id': '_:b0' } },
        { '@type': 'WebPage', author: { '@id': '_:b1' } },
      ],
      'https://example.com/',
    );

    expect(refs).toEqual({ total: 2, resolved: 1, unresolvedIds: ['_:b1'] });
  });
  test('resolves relative @id against the page and leaves other hosts out of the count', () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'Organization', '@id': '/#org' },
        { '@type': 'WebPage', publisher: { '@id': 'https://example.com/#org' } },
        { '@type': 'Article', about: { '@id': 'https://www.wikidata.org/wiki/Q42' } },
        { '@type': 'Thing', about: { '@id': '/#missing' } },
      ],
    })}</script></head><body><p>Hi</p></body></html>`;

    expect(parseHtmlPage(html, 'https://example.com/').structuredData.idReferences).toEqual({
      total: 2,
      resolved: 1,
      unresolvedIds: ['/#missing'],
    });
  });
  test('counts @id references and how many resolve to a defined node', () => {
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        { '@type': 'Organization', '@id': 'https://example.com/#org' },
        {
          '@type': 'WebPage',
          '@id': 'https://example.com/#page',
          publisher: { '@id': 'https://example.com/#org' },
        },
        { '@type': 'Article', about: { '@id': 'https://example.com/#missing' } },
        { '@type': 'Article', mainEntity: { '@id': 'https://example.com/#missing' } },
      ],
    })}</script></head><body><p>Hi</p></body></html>`;

    expect(parseHtmlPage(html, 'https://example.com/').structuredData.idReferences).toEqual({
      total: 3,
      resolved: 1,
      unresolvedIds: ['https://example.com/#missing'],
    });
  });
});

const jsonLd = (node: Record<string, unknown>) =>
  analyzeSchema(
    parseSchema(
      `<html><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...node })}</script></html>`,
    ),
  ).blocks[0]!;
const checkById = (node: Record<string, unknown>, id: string) =>
  jsonLd(node).checks.find((check) => check.id === id);

const AUTHOR = { '@type': 'Person', name: 'Ana' };
const PRODUCT_OFFER = { '@type': 'Offer', price: '10', priceCurrency: 'BRL' };
const BREADCRUMB_ITEM = {
  '@type': 'ListItem',
  position: 1,
  name: 'Home',
  item: 'https://example.com/',
};

describe('Schema required properties', () => {
  test('a Product in @graph counts offers that sit on the script root', () => {
    const block = {
      index: 0,
      raw: '{}',
      json: {
        '@context': 'https://schema.org',
        offers: PRODUCT_OFFER,
        '@graph': [{ '@type': 'Product', name: 'P', image: 'https://example.com/p.jpg' }],
      },
      types: ['Product'],
    };
    const check = analyzeSchema([block]).blocks[0]?.checks.find(
      (item) => item.id === 'required_props',
    );

    expect(check?.status).toBe('pass');
    expect(
      extractStructuredData([block], 1, 'https://example.com/').blocks[0]?.hasRequiredProps,
    ).toBe(true);
  });
  test('a Product parsed from HTML counts offers that sit beside @graph', () => {
    const html = `<html><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      offers: PRODUCT_OFFER,
      sameAs: ['https://example.com/brand'],
      '@graph': [
        { '@type': 'Product', name: 'P', image: 'https://example.com/p.jpg' },
        { '@type': 'Organization', name: 'Org', url: 'https://example.com' },
      ],
    })}</script></html>`;
    const blocks = parseSchema(html);
    const product = blocks.find((block) => block.types[0] === 'Product');
    const productCheck = analyzeSchema(blocks)
      .blocks.find((block) => block.types[0] === 'Product')
      ?.checks.find((item) => item.id === 'required_props');
    const summary = extractStructuredData(blocks, 1, 'https://example.com/');
    const productBlock = summary.blocks.find((block) => block.type === 'Product');
    const orgBlock = summary.blocks.find((block) => block.type === 'Organization');

    expect(product?.json).not.toHaveProperty('offers');
    expect(productCheck?.status).toBe('pass');
    expect(productBlock?.hasRequiredProps).toBe(true);
    expect(productBlock?.price).toBeNull();
    expect(productBlock?.sameAs).toEqual([]);
    expect(orgBlock?.price).toBeNull();
    expect(orgBlock?.hasRequiredProps).toBe(true);
  });
  test('two Products do not share offers that sit beside @graph', () => {
    const blocks = parseSchema(
      `<html><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        offers: PRODUCT_OFFER,
        '@graph': [
          { '@type': 'Product', name: 'A', image: 'https://example.com/a.jpg' },
          { '@type': 'Product', name: 'B', image: 'https://example.com/b.jpg' },
        ],
      })}</script></html>`,
    );
    const summary = extractStructuredData(blocks, 1, 'https://example.com/');
    const checks = analyzeSchema(blocks).blocks.map(
      (block) => block.checks.find((item) => item.id === 'required_props')?.status,
    );

    expect(checks).toEqual(['fail', 'fail']);
    expect(summary.blocks.map((block) => block.hasRequiredProps)).toEqual([false, false]);
    expect(summary.blocks.map((block) => block.price)).toEqual([null, null]);
  });
  test('a parent name counts only when one entity in the graph requires it', () => {
    const shared = parseSchema(
      `<html><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        name: 'Shared',
        offers: PRODUCT_OFFER,
        '@graph': [
          { '@type': 'Product', image: 'https://example.com/p.jpg' },
          { '@type': 'Organization', url: 'https://example.com' },
        ],
      })}</script></html>`,
    );
    const alone = parseSchema(
      `<html><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        name: 'P',
        offers: PRODUCT_OFFER,
        '@graph': [{ '@type': 'Product', image: 'https://example.com/p.jpg' }],
      })}</script></html>`,
    );

    expect(
      extractStructuredData(shared, 1, 'https://example.com/').blocks.map(
        (block) => block.hasRequiredProps,
      ),
    ).toEqual([false, false]);
    expect(
      extractStructuredData(alone, 1, 'https://example.com/').blocks[0]?.hasRequiredProps,
    ).toBe(true);
    expect(extractStructuredData(alone, 1, 'https://example.com/').blocks[0]?.price).toBeNull();
  });
  test('a WebPage name does not fill a Product in @graph', () => {
    const blocks = parseSchema(
      `<html><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: 'Page',
        '@graph': [
          {
            '@type': 'Product',
            image: 'https://example.com/p.jpg',
            offers: PRODUCT_OFFER,
          },
          { '@type': 'BreadcrumbList', itemListElement: [] },
        ],
      })}</script></html>`,
    );
    const product = extractStructuredData(blocks, 1, 'https://example.com/').blocks.find(
      (block) => block.type === 'Product',
    );

    expect(product?.hasRequiredProps).toBe(false);
    expect(product?.missingProps).toContain('name');
    expect(blocks.find((block) => block.types.includes('Product'))?.json).not.toHaveProperty(
      'name',
    );
  });
  test('two Products do not share offers when one sits in a nested @graph', () => {
    const blocks = parseSchema(
      `<html><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        offers: PRODUCT_OFFER,
        '@graph': [
          { '@type': 'Product', name: 'A', image: 'https://example.com/a.jpg' },
          {
            '@graph': [{ '@type': 'Product', name: 'B', image: 'https://example.com/b.jpg' }],
          },
        ],
      })}</script></html>`,
    );
    const summary = extractStructuredData(blocks, 1, 'https://example.com/');

    expect(summary.blocks.map((block) => block.hasRequiredProps)).toEqual([false, false]);
    expect(summary.blocks.map((block) => block.price)).toEqual([null, null]);
    expect(blocks.map((block) => block.json)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ offers: PRODUCT_OFFER })]),
    );
  });
  test('a lone Product in a nested @graph counts ancestor offers', () => {
    const blocks = parseSchema(
      `<html><script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        offers: PRODUCT_OFFER,
        '@graph': [
          {
            '@graph': [{ '@type': 'Product', name: 'P', image: 'https://example.com/p.jpg' }],
          },
        ],
      })}</script></html>`,
    );
    const product = extractStructuredData(blocks, 1, 'https://example.com/').blocks[0];

    expect(product?.hasRequiredProps).toBe(true);
    expect(product?.price).toBeNull();
    expect(blocks[0]?.json).not.toHaveProperty('offers');
  });
  test.each([
    [
      'Article',
      {
        '@type': 'Article',
        headline: 'H',
        datePublished: '2026-01-01',
        author: AUTHOR,
        image: 'https://example.com/a.jpg',
      },
      undefined,
    ],
    [
      'Article without image',
      { '@type': 'Article', headline: 'H', datePublished: '2026-01-01', author: AUTHOR },
      'image',
    ],
    [
      'Product',
      { '@type': 'Product', name: 'P', image: 'https://example.com/p.jpg', offers: PRODUCT_OFFER },
      undefined,
    ],
    [
      'Product AggregateOffer with a price range',
      {
        '@type': 'Product',
        name: 'P',
        image: 'https://example.com/p.jpg',
        offers: {
          '@type': 'AggregateOffer',
          lowPrice: '10',
          highPrice: '20',
          priceCurrency: 'BRL',
        },
      },
      undefined,
    ],
    [
      'Product offer without a price or lowPrice',
      {
        '@type': 'Product',
        name: 'P',
        image: 'https://example.com/p.jpg',
        offers: { '@type': 'Offer', priceCurrency: 'BRL' },
      },
      'offers.price|offers.lowPrice',
    ],
    [
      'Product offer without priceCurrency',
      {
        '@type': 'Product',
        name: 'P',
        image: 'https://example.com/p.jpg',
        offers: { '@type': 'Offer', price: '10' },
      },
      'offers.priceCurrency',
    ],
    [
      'LocalBusiness',
      { '@type': 'LocalBusiness', name: 'L', address: 'Rua 1', '@id': 'https://example.com/#l' },
      undefined,
    ],
    ['LocalBusiness without @id', { '@type': 'LocalBusiness', name: 'L', address: 'Rua 1' }, '@id'],
    [
      'Review',
      {
        '@type': 'Review',
        itemReviewed: { '@type': 'Product', name: 'P' },
        author: AUTHOR,
        reviewBody: 'Good.',
        reviewRating: { '@type': 'Rating', ratingValue: 5 },
      },
      undefined,
    ],
    [
      'Review without reviewRating',
      {
        '@type': 'Review',
        itemReviewed: { '@type': 'Product', name: 'P' },
        author: AUTHOR,
        reviewBody: 'Good.',
      },
      'reviewRating',
    ],
    [
      'Review without reviewBody',
      {
        '@type': 'Review',
        itemReviewed: { '@type': 'Product', name: 'P' },
        author: AUTHOR,
        reviewRating: { '@type': 'Rating', ratingValue: 5 },
      },
      'reviewBody',
    ],
    [
      'Event',
      { '@type': 'Event', name: 'E', startDate: '2026-01-01', location: 'Sao Paulo' },
      undefined,
    ],
    [
      'Event without location',
      { '@type': 'Event', name: 'E', startDate: '2026-01-01' },
      'location',
    ],
    [
      'BreadcrumbList',
      { '@type': 'BreadcrumbList', itemListElement: [BREADCRUMB_ITEM] },
      undefined,
    ],
    [
      'BreadcrumbList last is the highest position, not the last in the document',
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 3, name: 'Cart' },
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://example.com/' },
          { '@type': 'ListItem', position: 2, name: 'Shop', item: 'https://example.com/shop' },
        ],
      },
      undefined,
    ],
    [
      'BreadcrumbList last item without item',
      {
        '@type': 'BreadcrumbList',
        itemListElement: [BREADCRUMB_ITEM, { '@type': 'ListItem', position: 2, name: 'Shop' }],
      },
      undefined,
    ],
    [
      'BreadcrumbList first item without item',
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home' },
          { '@type': 'ListItem', position: 2, name: 'Shop', item: 'https://example.com/shop' },
          { '@type': 'ListItem', position: 3, name: 'Cart', item: 'https://example.com/cart' },
        ],
      },
      'itemListElement[:-1].item',
    ],
    [
      'BreadcrumbList item without name',
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          BREADCRUMB_ITEM,
          { '@type': 'ListItem', position: 2, item: 'https://example.com/shop' },
        ],
      },
      'itemListElement.name',
    ],
  ])('%s', (_name, node, missing) => {
    const check = checkById(node, 'required_props');

    expect(check?.status).toBe(missing ? 'fail' : 'pass');
    expect(check?.detail).toBe(missing ?? 'all present');
  });
});

describe('deprecated rich result types', () => {
  test.each([
    'Course',
    'ClaimReview',
    'EstimatedSalary',
    'LearningVideo',
    'SpecialAnnouncement',
    'VehicleListing',
    'PracticeProblem',
  ])('%s gets one remove warning, not the unknown-type warning', (type) => {
    const check = checkById({ '@type': type, name: 'x' }, 'type');

    expect(check?.status).toBe('warn');
    expect(check?.detail).toBe(`${type} — remove: no longer produces a useful rich result`);
  });
});

describe('sameAs safety', () => {
  test('each sameAs value is one warn check when it is not a safe public https URL', () => {
    const block = jsonLd({
      '@type': 'Organization',
      name: 'O',
      sameAs: [
        'http://example.com/a',
        'https://user:pw@example.com/b',
        'https://localhost/c',
        'https://192.168.0.5/d',
        'https://example.com/ok',
      ],
    });
    const statuses = block.checks
      .filter((check) => check.id.startsWith('sameas_'))
      .map((check) => check.status);

    expect(statuses).toEqual(['warn', 'warn', 'warn', 'warn']);
    expect(
      block.checks.filter((check) => check.id.startsWith('sameas_')).map((check) => check.id),
    ).toEqual(['sameas_0', 'sameas_1', 'sameas_2', 'sameas_3']);
  });
  test('valid sameAs URLs do not turn a block that fails required props into a pass', () => {
    const block = jsonLd({
      '@type': 'Organization',
      name: 'O',
      sameAs: [
        'https://example.com/a',
        'https://example.com/b',
        'https://example.com/c',
        'https://example.com/d',
        'https://example.com/e',
      ],
    });

    expect(block.checks.find((check) => check.id === 'required_props')?.status).toBe('fail');
    expect(block.checks.some((check) => check.id.startsWith('sameas_'))).toBe(false);
    expect(block.status).not.toBe('pass');
  });
});

const reviewOfLength = (length: number) => ({
  '@type': 'Review',
  author: { '@type': 'Person', name: 'x'.repeat(length) },
});

describe('VideoObject creator or author', () => {
  test('a VideoObject without creator or author lists the missing property', () => {
    const video = {
      '@type': 'VideoObject',
      name: 'V',
      description: 'D',
      thumbnailUrl: 'https://example.com/t.jpg',
      uploadDate: '2026-01-01',
    };

    expect(checkById(video, 'required_props')?.detail).toBe('creator|author');
    expect(checkById({ ...video, author: AUTHOR }, 'required_props')?.status).toBe('pass');
    expect(checkById({ ...video, creator: AUTHOR }, 'required_props')?.status).toBe('pass');
  });
});

describe('Rich-result rules', () => {
  test('a Review author.name over 100 characters warns, and a short one passes', () => {
    expect(
      checkById(
        { '@type': 'Review', author: { '@type': 'Person', name: 'x'.repeat(101) } },
        'review_author_name',
      )?.status,
    ).toBe('warn');
    expect(
      checkById(
        { '@type': 'Review', author: { '@type': 'Person', name: 'Ana' } },
        'review_author_name',
      )?.status,
    ).toBe('pass');
  });
  test('a 100-character author.name or priceRange warns: the limit is under 100', () => {
    expect(checkById(reviewOfLength(99), 'review_author_name')?.status).toBe('pass');
    expect(checkById(reviewOfLength(100), 'review_author_name')?.status).toBe('warn');
    expect(
      checkById({ '@type': 'LocalBusiness', priceRange: '$'.repeat(99) }, 'price_range')?.status,
    ).toBe('pass');
    expect(
      checkById({ '@type': 'LocalBusiness', priceRange: '$'.repeat(100) }, 'price_range')?.status,
    ).toBe('warn');
  });
  test('a Review without an author name warns', () => {
    expect(
      checkById({ '@type': 'Review', author: { '@type': 'Person' } }, 'review_author_name')?.status,
    ).toBe('warn');
  });
  test('a Restaurant priceRange uses the LocalBusiness limit', () => {
    expect(
      checkById({ '@type': 'Restaurant', priceRange: '$'.repeat(100) }, 'price_range')?.status,
    ).toBe('warn');
    expect(checkById({ '@type': 'Restaurant', priceRange: '$$' }, 'price_range')?.status).toBe(
      'pass',
    );
  });
  test('a LocalBusiness priceRange over 100 characters warns', () => {
    expect(
      checkById({ '@type': 'LocalBusiness', priceRange: '$'.repeat(101) }, 'price_range')?.status,
    ).toBe('warn');
    expect(checkById({ '@type': 'LocalBusiness', priceRange: '$$' }, 'price_range')?.status).toBe(
      'pass',
    );
  });
  test('a Recipe duration must be one ISO 8601 duration, not a range', () => {
    expect(checkById({ '@type': 'Recipe', cookTime: 'PT10M/PT20M' }, 'iso_durations')?.status).toBe(
      'warn',
    );
    expect(
      checkById(
        { '@type': 'Recipe', cookTime: 'PT10M', prepTime: 'P0DT1H', totalTime: 'PT1H30M' },
        'iso_durations',
      )?.status,
    ).toBe('pass');
  });
});
