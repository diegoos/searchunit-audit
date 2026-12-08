import { describe, expect, spyOn, test } from 'bun:test';
import { hreflangIssues } from '../src/engine/hreflang.ts';
import { collectFindings, kindExtras, kindThresholdStatus } from '../src/engine/findings.ts';
import { parseHtmlPage } from '../src/engine/htmlParser.ts';
import { checkPageLinks } from '../src/engine/linkStatus.ts';
import { parseRobotsTxt } from '../src/engine/robotsTxtParser.ts';
import { computeAuditScores, type CriticalBlocker } from '../src/engine/scoring.ts';
import type { DiscoveryBundle } from '../src/engine/discovery.ts';
import type { Finding } from '../src/engine/types.ts';
import * as fetchModule from '../src/lib/fetch.ts';
import type { FetchOutcome } from '../src/lib/fetch.ts';
import { PAGE_HTML, bundleFromHtml } from './engine-fixtures.ts';

const selfHreflang = (lang: string) => ({
  url: 'https://example.com/',
  hreflangLinks: [{ lang, href: 'https://example.com/' }],
  headerHreflang: [],
});

function allFindings(bundle: DiscoveryBundle): Finding[] {
  const blockers: CriticalBlocker[] = [];

  computeAuditScores(bundle, blockers);

  return [...collectFindings(bundle, blockers), ...kindExtras('seo', bundle)];
}

function findingById(bundle: DiscoveryBundle, id: string): Finding | undefined {
  return allFindings(bundle).find((item) => item.id === id);
}

function page(head: string, body: string): string {
  return `<html lang="en"><head><meta charset="utf-8"/>${head}</head><body>${body}</body></html>`;
}

const link = (href: string, text: string) => ({ href, text, ariaLabel: null, imgAlt: null });

const jsonLdScript = (node: object) =>
  `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...node })}</script>`;
const VIDEO_OBJECT = {
  '@type': 'VideoObject',
  name: 'Demo',
  description: 'Demo',
  uploadDate: '2026-01-01',
};
const CRUMBS = {
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://example.com/' },
  ],
};

/** Bundle of `html` as if it were served from `url`. */
function bundleAt(html: string, url: string): DiscoveryBundle {
  const bundle = bundleFromHtml(html);

  bundle.auditedPage = { ...bundle.auditedPage, url };

  return bundle;
}

describe('video markup and breadcrumb content checks', () => {
  test('a video with no VideoObject warns, and the detail says the transcript is not checked', () => {
    const finding = findingById(
      bundleFromHtml(page('', '<h1>T</h1><video src="/clip.mp4" poster="/p.jpg"></video>')),
      'content:video-markup',
    );

    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('no VideoObject');
    expect(finding?.detail).toContain('transcript not checked');
  });
  test('a VideoObject without thumbnailUrl warns even when every video has a poster', () => {
    const html = page(
      jsonLdScript(VIDEO_OBJECT),
      '<h1>T</h1><video src="/clip.mp4" poster="/p.jpg"></video>',
    );
    const finding = findingById(bundleFromHtml(html), 'content:video-markup');

    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('thumbnailUrl');
    expect(finding?.detail).not.toContain('with VideoObject and thumbnail');
    expect(finding?.detail).toContain('transcript not checked');
  });
  test('a VideoObject with a thumbnail covers the video, so it passes', () => {
    const html = page(
      jsonLdScript({ ...VIDEO_OBJECT, thumbnailUrl: 'https://example.com/t.jpg' }),
      '<h1>T</h1><video src="/clip.mp4"></video>',
    );

    expect(findingById(bundleFromHtml(html), 'content:video-markup')?.severity).toBe('pass');
  });
  test('a video with no poster and a VideoObject without thumbnailUrl warns', () => {
    const html = page(jsonLdScript(VIDEO_OBJECT), '<h1>T</h1><video src="/clip.mp4"></video>');
    const finding = findingById(bundleFromHtml(html), 'content:video-markup');

    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('without poster or thumbnailUrl');
  });
  test('a page without a video has no video finding', () => {
    expect(
      findingById(bundleFromHtml(page('', '<h1>T</h1>')), 'content:video-markup'),
    ).toBeUndefined();
  });
  test('every VideoObject needs a thumbnail, not only the first one', () => {
    const html = page(
      jsonLdScript({
        '@graph': [
          { ...VIDEO_OBJECT, thumbnailUrl: 'https://example.com/t.jpg' },
          { ...VIDEO_OBJECT, name: 'Second' },
        ],
      }),
      '<h1>T</h1><video src="/a.mp4"></video><video src="/b.mp4"></video>',
    );
    const finding = findingById(bundleFromHtml(html), 'content:video-markup');

    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('2 of 2 video(s) without poster or thumbnailUrl');
  });
  test('a page with no breadcrumb is info', () => {
    const bundle = bundleAt(page('', '<h1>T</h1>'), 'https://example.com/shop/item');

    expect(findingById(bundle, 'content:breadcrumb')?.severity).toBe('info');
  });
  test('an HTML breadcrumb passes', () => {
    const html = page(
      '',
      '<nav aria-label="Breadcrumb"><a href="/">Home</a> <a href="/shop">Shop</a></nav><h1>T</h1>',
    );

    expect(
      findingById(bundleAt(html, 'https://example.com/shop/item'), 'content:breadcrumb')?.severity,
    ).toBe('pass');
  });
  test('a one-crumb BreadcrumbList in JSON-LD passes, although it has no parent', () => {
    const bundle = bundleAt(
      page(jsonLdScript(CRUMBS), '<h1>T</h1>'),
      'https://example.com/shop/item',
    );

    expect(bundle.auditedPage.breadcrumbParent).toBeNull();
    expect(findingById(bundle, 'content:breadcrumb')?.severity).toBe('pass');
  });
  test('the home page has no breadcrumb finding', () => {
    expect(
      findingById(bundleAt(page('', '<h1>T</h1>'), 'https://example.com/'), 'content:breadcrumb'),
    ).toBeUndefined();
  });
});

describe('JSON-LD matches the visible text', () => {
  test('a name in JSON-LD that the page does not show warns, with the value', () => {
    const html = page(
      jsonLdScript({ '@type': 'Organization', name: 'Acme Corp' }),
      '<h1>Other Co</h1><p>Hello.</p>',
    );
    const finding = findingById(bundleFromHtml(html), 'content:schema-visible');

    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('name (Organization): Acme Corp');
  });
  test('a name the page shows passes', () => {
    const html = page(
      jsonLdScript({ '@type': 'Organization', name: 'Acme Corp' }),
      '<h1>Acme Corp</h1><p>Hello.</p>',
    );

    expect(findingById(bundleFromHtml(html), 'content:schema-visible')?.severity).toBe('pass');
  });
});

describe('crawler severity by category', () => {
  test('a blocked training crawler is a record (info); a blocked search crawler still fails', () => {
    const bundle = bundleFromHtml(page('', '<h1>T</h1>'));

    bundle.crawlerAccess = parseRobotsTxt(
      'User-agent: GPTBot\nDisallow: /\n\nUser-agent: Googlebot\nDisallow: /\n',
    );
    const severity = (id: string) => kindExtras('geo', bundle).find((f) => f.id === id)?.severity;

    expect(severity('crawlers:GPTBot')).toBe('info');
    expect(severity('crawlers:Googlebot')).toBe('fail');
  });
});

describe('hero image alt', () => {
  test('a hero image with empty alt warns, because it is the page image people see first', () => {
    const html = page(
      '',
      '<main><h1>T</h1><img src="/hero.jpg" alt="" fetchpriority="high" width="1200" height="600"/></main>',
    );
    const finding = findingById(bundleFromHtml(html), 'content:hero-image');

    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('alt=""');
  });
  test('a hero image with descriptive alt passes', () => {
    const html = page(
      '',
      '<main><h1>T</h1><img src="/hero.jpg" alt="A widget on a desk" fetchpriority="high" width="1200" height="600"/></main>',
    );

    expect(findingById(bundleFromHtml(html), 'content:hero-image')?.severity).toBe('pass');
  });
});

describe('canonical and og:url', () => {
  test('a canonical to another page on the same host is a warning', () => {
    const bundle = bundleFromHtml(page('<link rel="canonical" href="/other"/>', '<h1>T</h1>'));

    expect(findingById(bundle, 'meta:canonical')).toMatchObject({ severity: 'warn' });
  });
  test('og:url that names another page is a warning', () => {
    const html = page(
      '<link rel="canonical" href="https://example.com/"/><meta property="og:url" content="https://example.com/x"/>',
      '<h1>T</h1>',
    );

    expect(findingById(bundleFromHtml(html), 'meta:og_url')).toMatchObject({ severity: 'warn' });
  });
});

describe('page content checks', () => {
  test('heading outline keeps document order and flags a skipped level', () => {
    const bundle = bundleFromHtml(page('', '<h1>Top</h1><h3>Deep</h3><h2>Mid</h2>'));

    expect(bundle.auditedPage.headings.outline).toEqual([
      { level: 1, text: 'Top' },
      { level: 3, text: 'Deep' },
      { level: 2, text: 'Mid' },
    ]);
    expect(findingById(bundle, 'content:heading-order')).toMatchObject({
      severity: 'warn',
      detail: 'H1 then H3: "Deep"',
    });
  });
  test('a future datePublished fails; a future visible date alone is info', () => {
    const published = page(
      '<meta property="article:published_time" content="2999-01-01"/>',
      '<h1>T</h1>',
    );
    const event = page(
      '<meta property="article:published_time" content="2026-01-01"/>',
      '<h1>T</h1><p>Next match</p><time datetime="2999-01-01">soon</time>',
    );

    expect(findingById(bundleFromHtml(published), 'content:date-sanity')?.severity).toBe('fail');
    expect(findingById(bundleFromHtml(event), 'content:date-sanity')?.severity).toBe('info');
  });
  test('active mixed content fails and passive mixed content warns', () => {
    const active = bundleFromHtml(page('<script src="http://cdn.example.com/a.js"></script>', ''));
    const passive = bundleFromHtml(page('', '<img src="http://cdn.example.com/a.png" alt="a"/>'));

    expect(findingById(active, 'content:mixed-content')?.severity).toBe('fail');
    expect(findingById(passive, 'content:mixed-content')?.severity).toBe('warn');
  });
  test('hidden text outside nav is counted once, nav menus are not', () => {
    const text = 'A long hidden paragraph that should be visible to readers and crawlers.';
    const bundle = bundleFromHtml(
      page(
        '',
        `<nav><div style="display:none">${text}</div></nav><div hidden><p style="display: none">${text}</p></div>`,
      ),
    );

    expect(bundle.auditedPage.hiddenText.elementCount).toBe(1);
    expect(findingById(bundle, 'content:hidden-text')?.severity).toBe('warn');
  });
  test('trust pages are found past the 50-link display cap', () => {
    const filler = Array.from({ length: 60 }, (_, i) => `<a href="/p${i}">p${i}</a>`).join('');
    const bundle = bundleFromHtml(
      page(
        '',
        `${filler}<footer><a href="/sobre">Sobre</a><a href="/contato">Fale</a><a href="/privacy">P</a><a href="/termos-de-uso">T</a></footer>`,
      ),
    );

    expect(bundle.auditedPage.internalLinksTruncated).toBe(true);
    expect(bundle.auditedPage.trustPages).toEqual({
      about: 'https://example.com/sobre',
      contact: 'https://example.com/contato',
      privacy: 'https://example.com/privacy',
      terms: 'https://example.com/termos-de-uso',
    });
    expect(findingById(bundle, 'content:trust-pages')?.severity).toBe('pass');
  });
  test('word count reads main content, not nav and footer', () => {
    const nav = `<nav>${'menu '.repeat(200)}</nav>`;
    const parsed = parseHtmlPage(
      page(
        '',
        `${nav}<div><p>${'word '.repeat(30)}</p></div><footer>${'foot '.repeat(50)}</footer>`,
      ),
      'https://example.com/a',
    );

    expect(parsed.wordCount).toBe(30);
    expect(parsed.bodyWordCount).toBe(280);
    expect(parsed.citabilityTexts).toHaveLength(1);
  });
  test('word count skips breadcrumb, byline, tags, related, and comments around the article', () => {
    const html = `<main><article>
      <ol class="breadcrumb"><li>Home</li><li>News</li></ol>
      <h1>Title here</h1>
      <p class="post-byline">By Staff 12/11/26</p>
      <div class="share-widget">Add us as a preferred source</div>
      <div class="entry-content"><p>${'body '.repeat(40)}</p></div>
      <ul class="tags"><li>one</li><li>two</li></ul>
      <section id="related-news"><h2>Related news</h2><ul><li>Another story</li></ul></section>
      <section class="comments"><h2>Comments</h2><p>0 comments</p></section>
    </article></main>`;
    const parsed = parseHtmlPage(page('', html), 'https://example.com/a');

    expect(parsed.wordCount).toBe(40);
    expect(parsed.mainText).not.toContain('Title');
    expect(parsed.mainText).not.toContain('Related');
    expect(parsed.mainText).not.toContain('Home');
    expect(parsed.bodyWordCount).toBeGreaterThan(42);
  });
  test('a chrome-named wrapper that holds the h1 and the body stays', () => {
    const html = `<main><div class="article-meta"><h1>Title here</h1><p>${'body '.repeat(40)}</p></div><div class="author-page"><p>${'more '.repeat(80)}</p></div></main>`;
    const parsed = parseHtmlPage(page('', html), 'https://example.com/a');

    expect(parsed.wordCount).toBe(120);
  });
  test('word count of a news article keeps only the body paragraphs', () => {
    const html = `<main><article>
      <h1>Nova versão da plataforma entra em operação nesta terça</h1>
      <div class="post-date">12/11/26 às 13:01 - Atualizado em 12/11/26 às 14:00</div>
      <figure><img src="/a.jpg" alt="Tela"/><figcaption>Reprodução/Canal Exemplo</figcaption></figure>
      <div class="entry-content"><p>${'corpo '.repeat(70)}</p><p>${'texto '.repeat(80)}</p></div>
      <div class="cta-google">Adicione o Portal Exemplo como fonte preferida do Google</div>
      <p class="source-note">Fonte: Redação Portal Exemplo</p>
      <div class="follow-discover"><a href="/d">Siga o Portal Exemplo no Google Discover</a></div>
      <time datetime="2026-11-12">12/11/26</time>
    </article></main>`;
    const parsed = parseHtmlPage(page('', html), 'https://example.com/a');

    expect(parsed.wordCount).toBe(150);
    expect(parsed.mainText).not.toContain('Reprodução');
    expect(parsed.mainText).not.toContain('Discover');
  });
  test('a date or source named wrapper that holds most of the text stays', () => {
    const html = `<main><div class="source"><p>${'body '.repeat(60)}</p></div><p>intro</p></main>`;
    const parsed = parseHtmlPage(page('', html), 'https://example.com/a');

    expect(parsed.wordCount).toBe(61);
  });
  test('an aside or footer that wraps most of the main text stays', () => {
    const html = `<main><p>intro</p><aside><p>${'body '.repeat(60)}</p></aside></main>`;
    const parsed = parseHtmlPage(page('', html), 'https://example.com/a');
    const footer = parseHtmlPage(
      page('', `<main><p>intro</p><footer><p>${'body '.repeat(60)}</p></footer></main>`),
      'https://example.com/a',
    );

    expect(parsed.wordCount).toBe(61);
    expect(footer.wordCount).toBe(61);
  });
  test('content blocks with compound names like source-code, credit-card, or social-proof stay', () => {
    const html = `<main><article>
      <h1>Guide</h1>
      <div class="source-code"><p>${'code '.repeat(15)}</p></div>
      <div class="credit-card"><p>${'card '.repeat(15)}</p></div>
      <div class="social-proof"><p>${'proof '.repeat(15)}</p></div>
      <div class="time-savings"><p>${'time '.repeat(15)}</p></div>
      <div id="date-range"><p>${'range '.repeat(15)}</p></div>
    </article></main>`;
    const parsed = parseHtmlPage(page('', html), 'https://example.com/a');

    expect(parsed.wordCount).toBe(75);
  });
  test('main text keeps table cells apart and tables come back as rows', () => {
    const parsed = parseHtmlPage(
      page(
        '',
        '<nav>Menu</nav><main><h1>W</h1><table><tr><th>Weight</th><td>2 kg</td></tr><tr><th>Material</th><td>Steel</td></tr></table></main>',
      ),
      'https://example.com/a',
    );

    expect(parsed.mainText).toBe('Weight 2 kg Material Steel');
    expect(parsed.tables).toEqual([
      [
        ['Weight', '2 kg'],
        ['Material', 'Steel'],
      ],
    ]);
  });
  test('a header logo is not the hero and a lazy data-src image counts', () => {
    const parsed = parseHtmlPage(
      page(
        '',
        '<header><img src="/logo.svg" alt="Brand"/></header><main><img data-src="/hero.jpg" src="data:image/gif;base64,R0" alt="Hero"/></main>',
      ),
      'https://example.com/a',
    );

    expect(parsed.images.total).toBe(2);
    expect(parsed.images.items.map((item) => [item.src, item.hero])).toEqual([
      ['/logo.svg', false],
      ['/hero.jpg', true],
    ]);
  });
});

describe('meta extras', () => {
  test('nosnippet in meta or X-Robots-Tag limits the snippet', () => {
    const meta = bundleFromHtml(page('<meta name="robots" content="nosnippet"/>', ''));
    const header = bundleFromHtml(page('', ''));

    header.securityHeaders = { ...header.securityHeaders, x_robots_tag: 'max-snippet:0' };
    expect(findingById(meta, 'meta:snippet-limits')?.severity).toBe('warn');
    expect(findingById(header, 'meta:snippet-limits')?.severity).toBe('warn');
  });
  test('hreflang without self reference or x-default is a warning and earns no bonus', () => {
    const html = page(
      '<link rel="alternate" hreflang="pt-BR" href="https://example.com/pt"/><link rel="alternate" hreflang="es" href="https://example.com/es"/>',
      '',
    );
    const finding = findingById(bundleFromHtml(html), 'meta:hreflang');

    expect(finding?.severity).toBe('warn');
    expect(finding?.detail).toContain('no self reference');
    expect(finding?.detail).toContain('no x-default');
  });
  test('en-UK is an invalid hreflang code, en-GB is valid', () => {
    expect(hreflangIssues(selfHreflang('en-UK'))).toEqual([
      { code: 'invalid_code', values: ['en-UK'] },
    ]);
    expect(hreflangIssues(selfHreflang('EN-uk'))).toEqual([
      { code: 'invalid_code', values: ['EN-uk'] },
    ]);
    expect(hreflangIssues(selfHreflang('en-GB'))).toEqual([]);
  });
  test('missing charset is a warning', () => {
    const bundle = bundleFromHtml('<html><body><h1>T</h1></body></html>');

    bundle.pageHeaders = { 'content-type': 'text/html' };
    expect(findingById(bundle, 'meta:charset')?.severity).toBe('warn');
  });
});

describe('CrUX finding', () => {
  test('without URL-level field data, Core Web Vitals is a risk estimate', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    expect(findingById(bundle, 'discovery:crux')?.detail).toContain(
      'risk estimate, not a measurement',
    );
  });
});

function paywallPage(hasPart: string): string {
  return wrap(
    `<p>Hi</p><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Article',
      isAccessibleForFree: false,
      ...(hasPart ? { hasPart: { '@type': 'WebPageElement', cssSelector: '.paid' } } : {}),
    })}</script>`,
  );
}

/** Finding `id` for a page built from `html` (the default URL). */
function findingFor(html: string, id: string): Finding | undefined {
  return findingById(bundleFromHtml(html), id);
}

function wrap(body: string, head = ''): string {
  return `<html><head>${head}<title>T</title></head><body>${body}</body></html>`;
}

function heroDimensions(attrs: string): Finding | undefined {
  return findingFor(
    wrap(`<main><img src="/hero.jpg" ${attrs} alt="x"><p>Hi</p></main>`),
    'content:hero-dimensions',
  );
}

describe('Page checks', () => {
  test('mobile parity warns on a different title', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.mobilePage = {
      statusCode: 200,
      title: 'Another title',
      metaDescription: bundle.auditedPage.metaDescription,
      byteLength: 10,
      wordCount: bundle.auditedPage.wordCount,
      h1: bundle.auditedPage.headings.h1,
      jsRenderingRisk: { isLikelyCsr: false, reason: null },
      canonicalUrl: bundle.auditedPage.canonicalUrl,
      effectiveRobotsDirective: null,
      viewport: true,
      structuredDataTypes: bundle.auditedPage.structuredData.types,
      internalLinkCount: 0,
      visibleTextSha256: bundle.auditedPage.visibleTextSha256,
      visibleTextExcerpt: '',
    };

    expect(findingById(bundle, 'discovery:mobile')).toMatchObject({
      severity: 'warn',
      detail: expect.stringContaining('title differs'),
    });
  });
  test('a listed URL with noindex warns in the sitemap, and an indexable one passes', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    expect(findingById(bundle, 'discovery:sitemap-indexable')?.severity).toBe('pass');
    bundle.auditedPage.effectiveRobotsDirective = 'noindex';
    expect(findingById(bundle, 'discovery:sitemap-indexable')?.severity).toBe('warn');
    bundle.auditedPage.effectiveRobotsDirective = null;
    bundle.auditedPage.robotsDirective = null;
    bundle.auditedPage.metaRobotsByBot = { googlebot: 'noindex' };
    expect(findingById(bundle, 'discovery:sitemap-indexable')?.severity).toBe('warn');
  });
  test('a hero width or height that is not an integer pixel value warns as missing', () => {
    expect(heroDimensions('width="100%" height="100%"')).toMatchObject({
      severity: 'warn',
      detail: expect.stringContaining('missing width or height'),
    });
    expect(heroDimensions('width="1200px" height="600"')?.severity).toBe('warn');
    expect(heroDimensions('width="auto" height=""')?.detail).toContain('missing width or height');
    expect(heroDimensions('width="0" height="600" srcset="/hero-1600.jpg 1600w"')).toMatchObject({
      severity: 'warn',
      detail: expect.stringContaining('missing width or height'),
    });
    expect(heroDimensions('width="800" height="400"')?.severity).toBe('info');
  });
  test('a hero without width and height warns, and a small hero is info', () => {
    expect(
      findingFor(
        wrap('<main><img src="/hero.jpg" alt="x"><p>Hi</p></main>'),
        'content:hero-dimensions',
      )?.severity,
    ).toBe('warn');
    expect(
      findingFor(
        wrap('<main><img src="/hero.jpg" width="800" height="400" alt="x"><p>Hi</p></main>'),
        'content:hero-dimensions',
      )?.severity,
    ).toBe('info');
    expect(
      findingFor(
        wrap(
          '<main><img src="/hero.jpg" width="795" height="448" srcset="/hero-800.jpg 795w, /hero-1600.jpg 1600w" alt="x"><p>Hi</p></main>',
        ),
        'content:hero-dimensions',
      ),
    ).toMatchObject({
      severity: 'pass',
      detail: expect.stringContaining('srcset 1600w'),
    });
  });
  test('head scripts and stylesheets that block rendering are counted', () => {
    expect(
      findingFor(
        wrap(
          '<p>Hi</p>',
          '<script src="/a.js"></script><script src="/b.js" defer></script><link rel="stylesheet" href="/s.css"><link rel="stylesheet" href="/p.css" media="print">',
        ),
        'discovery:render-blocking',
      )?.detail,
    ).toBe(
      '1 head script(s) without defer, async, or module; 1 stylesheet(s) not limited to print',
    );
  });
  test('a response without content-encoding or cache-control is info', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    expect(findingById(bundle, 'discovery:response-headers')?.severity).toBe('pass');
    bundle.auditedPage.contentEncoding = null;
    expect(findingById(bundle, 'discovery:response-headers')?.detail).toBe(
      'missing content-encoding',
    );
  });
  test('an onclick link without href is counted', () => {
    expect(
      findingFor(wrap('<a onclick="go()">Go</a><a href="/x">x</a>'), 'links:js-only')?.detail,
    ).toBe('1 element(s) navigate without href');
  });
  test('missing landmarks are listed, and all five present pass', () => {
    expect(findingFor(wrap('<p>Hi</p>'), 'content:landmarks')?.detail).toBe(
      'missing nav, main, article, aside, footer',
    );
    expect(
      findingFor(
        wrap('<nav>n</nav><main><article>a</article></main><aside>s</aside><footer>f</footer>'),
        'content:landmarks',
      )?.severity,
    ).toBe('pass');
  });
  test('a skip link to #main passes, and a data table without th is info', () => {
    expect(
      findingFor(wrap('<a href="#main">Skip</a><main>m</main>'), 'content:skip-link')?.severity,
    ).toBe('pass');
    expect(
      findingFor(wrap('<table><tr><td>1</td></tr></table>'), 'content:table-headers')?.severity,
    ).toBe('info');
  });
  test('generic file names and raster images without a modern source are info', () => {
    expect(
      findingFor(wrap('<img src="/IMG_1234.jpg" alt="x">'), 'content:image-filenames')?.severity,
    ).toBe('info');
    expect(
      findingFor(wrap('<img src="/photo.jpg" alt="x">'), 'content:image-formats')?.severity,
    ).toBe('info');
    expect(
      findingFor(
        wrap(
          '<picture><source type="image/webp" srcset="/a.webp"><img src="/photo.jpg" alt="x"></picture>',
        ),
        'content:image-formats',
      )?.severity,
    ).toBe('pass');
  });
  test('a paywall without a cssSelector is info, and one with it passes', () => {
    expect(findingFor(paywallPage(''), 'content:paywall')?.severity).toBe('info');
    expect(findingFor(paywallPage('yes'), 'content:paywall')?.severity).toBe('pass');
  });
});

describe('gate findings', () => {
  test('robots.txt that blocks Googlebot on the path fails search-crawlers and the SEO gate', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.crawlerAccess = parseRobotsTxt('User-agent: Googlebot\nDisallow: /\n', '/');
    const findings = allFindings(bundle);

    expect(findings.find((item) => item.id === 'discovery:search-crawlers')?.severity).toBe('fail');
    expect(kindThresholdStatus('seo', [], findings)).toBe('fail');
  });
  test('a restricted Bingbot on the audited path fails search-crawlers', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.crawlerAccess = parseRobotsTxt(
      'User-agent: Bingbot\nDisallow: /private/\n',
      '/private/x',
    );
    expect(findingById(bundle, 'discovery:search-crawlers')?.severity).toBe('fail');
  });
  test('a mobile noindex fails parity, and a failed mobile GET names the error', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.mobileFetchError = 'timeout';
    expect(findingById(bundle, 'discovery:mobile')).toMatchObject({
      severity: 'info',
      detail: 'mobile GET failed: timeout',
    });
    bundle.mobilePage = {
      statusCode: 200,
      title: bundle.auditedPage.title,
      metaDescription: bundle.auditedPage.metaDescription,
      byteLength: 10,
      wordCount: bundle.auditedPage.wordCount,
      h1: bundle.auditedPage.headings.h1,
      jsRenderingRisk: { isLikelyCsr: false, reason: null },
      canonicalUrl: bundle.auditedPage.canonicalUrl,
      effectiveRobotsDirective: 'noindex',
      viewport: true,
      structuredDataTypes: bundle.auditedPage.structuredData.types,
      internalLinkCount: 0,
      visibleTextSha256: bundle.auditedPage.visibleTextSha256,
      visibleTextExcerpt: '',
    };
    expect(findingById(bundle, 'discovery:mobile')).toMatchObject({
      severity: 'fail',
      detail: 'mobile noindex',
    });
  });
  test('a redirect chain longer than one hop is a warning', () => {
    const bundle = bundleFromHtml(PAGE_HTML);

    bundle.redirects = { ...bundle.redirects, chain_length: 2 };
    expect(findingById(bundle, 'discovery:redirects')?.severity).toBe('warn');
  });
});

describe('link findings', () => {
  test('a broken internal link fails and a generic anchor warns', () => {
    const bundle = bundleFromHtml(page('', '<a href="/gone">click here</a>'));

    bundle.linkStatus = {
      status: 'completed',
      checked: 1,
      candidates: 1,
      results: [
        {
          href: 'https://example.com/gone',
          scope: 'internal',
          status: 404,
          finalUrl: 'https://example.com/gone',
          redirects: 0,
          error: null,
        },
      ],
    };
    expect(findingById(bundle, 'links:status')?.severity).toBe('fail');
    expect(findingById(bundle, 'links:anchor-text')?.severity).toBe('warn');
  });
  test('link status rows are absent when the probe was skipped', () => {
    expect(findingById(bundleFromHtml(PAGE_HTML), 'links:status')).toBeUndefined();
  });
  test('checkPageLinks probes at most 25 internal links in page order and skips the page itself', async () => {
    const calls: string[] = [];
    const spy = spyOn(fetchModule, 'fetchPublicUrl').mockImplementation(
      async (url: string): Promise<FetchOutcome> => {
        calls.push(url);

        return {
          ok: true,
          requestedUrl: url,
          finalUrl: url,
          status: url.endsWith('/b') ? 404 : 200,
          contentType: 'text/html',
          body: '',
          fetchedAt: '2026-01-01T00:00:00.000Z',
          headers: {},
          redirectChain: [url],
          responseTimeMs: 1,
        };
      },
    );

    try {
      const internal = [
        link('https://example.com/', 'home'),
        ...Array.from({ length: 30 }, (_, i) => link(`https://example.com/${i}`, '')),
      ];
      internal.splice(2, 0, link('https://example.com/b', 'b'));
      const report = await checkPageLinks('https://example.com/', internal);

      expect(report.checked).toBe(25);
      expect(report.results[0]?.href).toBe('https://example.com/0');
      expect(report.results[1]).toMatchObject({ href: 'https://example.com/b', status: 404 });
      expect(report.results.every((r) => r.scope === 'internal')).toBe(true);
      expect(calls).not.toContain('https://example.com/');
    } finally {
      spy.mockRestore();
    }
  });
});

function contentScore(bundle: DiscoveryBundle): number | null | undefined {
  return computeAuditScores(bundle).breakdown.find((row) => row.component === 'content_quality')
    ?.score;
}

describe('scoring determinism and focus', () => {
  test('freshness reads fetchedAt, not the clock', () => {
    const html = page(
      '<meta property="article:modified_time" content="2026-09-20"/>',
      '<h1>T</h1>',
    );
    const recent = bundleFromHtml(html);
    const later = bundleFromHtml(html);

    later.fetchedAt = '2028-09-20T00:00:00.000Z';

    expect(contentScore(recent)).toBe(contentScore(bundleFromHtml(html)));
    expect(contentScore(later)).toBeLessThan(contentScore(recent) ?? 0);
  });
  test('a bare year is not a statistic, and PT-BR measurement units count', () => {
    const parsed = parseHtmlPage(
      page(
        '',
        '<main><p>Founded in 1999 and still here.</p><p>Revenue grew 40% in a year.</p><p>Jogou 30 minutos em 9 jogos com 2 milhões de público.</p></main>',
      ),
      'https://example.com/a',
    );

    expect(parsed.contentSignals.statistic_snippet_count).toBe(2);
  });
  test('mainContent strips Tailwind/Astro orphaned date labels, Google Discover CTAs, and Fonte lines', () => {
    const parsed = parseHtmlPage(
      page(
        '',
        `<main><article>
          <h1>Manchete</h1>
          <div><span>- Atualizado em <time datetime="2026-11-24">24/11/2026</time></span></div>
          <div><a href="https://profile.google.com/cp/abc">Adicione o Site como fonte preferida do Google</a></div>
          <p>O time jogou bem no segundo tempo no Google Discover e na entrevista.</p>
          <p>Fonte: Redação</p>
          <p><a href="https://news.google.com/publications/xyz">Siga o Site no Google Discover</a></p>
        </article></main>`,
      ),
      'https://example.com/a',
    );

    expect(parsed.mainText).toBe(
      'O time jogou bem no segundo tempo no Google Discover e na entrevista.',
    );
  });
});

describe('Page check false positives', () => {
  test('a native button with onclick is not a link without href', () => {
    expect(findingFor(wrap('<button onclick="go()">Go</button>'), 'links:js-only')?.severity).toBe(
      'pass',
    );
    expect(findingFor(wrap('<div onclick="go()">Go</div>'), 'links:js-only')?.severity).toBe(
      'info',
    );
  });
  test('image names match the whole stem, so image-hero and screenshot-of-dashboard do not', () => {
    expect(
      findingFor(
        wrap('<img src="/image-hero.jpg" alt="x"><img src="/screenshot-of-dashboard.png" alt="x">'),
        'content:image-filenames',
      )?.severity,
    ).toBe('pass');
    expect(
      findingFor(wrap('<img src="/image-2.jpg" alt="x">'), 'content:image-filenames')?.severity,
    ).toBe('info');
  });
  test('an alternate stylesheet is not render-blocking', () => {
    expect(
      findingFor(
        wrap('<p>Hi</p>', '<link rel="alternate stylesheet" href="/alt.css">'),
        'discovery:render-blocking',
      )?.detail,
    ).toBe(
      '0 head script(s) without defer, async, or module; 0 stylesheet(s) not limited to print',
    );
  });
  test('a screen stylesheet blocks rendering, and a print one does not', () => {
    expect(
      findingFor(
        wrap('<p>Hi</p>', '<link rel="stylesheet" href="/s.css" media="screen">'),
        'discovery:render-blocking',
      )?.detail,
    ).toBe(
      '0 head script(s) without defer, async, or module; 1 stylesheet(s) not limited to print',
    );
  });
  test('a print-only stylesheet does not block, but print with another media does', () => {
    expect(
      findingFor(
        wrap(
          '<p>Hi</p>',
          '<link rel="stylesheet" href="/p.css" media="print and (orientation: landscape)">',
        ),
        'discovery:render-blocking',
      )?.detail,
    ).toBe(
      '0 head script(s) without defer, async, or module; 0 stylesheet(s) not limited to print',
    );
    expect(
      findingFor(
        wrap('<p>Hi</p>', '<link rel="stylesheet" href="/p.css" media="only print">'),
        'discovery:render-blocking',
      )?.detail,
    ).toBe(
      '0 head script(s) without defer, async, or module; 0 stylesheet(s) not limited to print',
    );
    expect(
      findingFor(
        wrap('<p>Hi</p>', '<link rel="stylesheet" href="/p.css" media="print, screen">'),
        'discovery:render-blocking',
      )?.detail,
    ).toBe(
      '0 head script(s) without defer, async, or module; 1 stylesheet(s) not limited to print',
    );
  });
  test('a button with data-href is not a link without href', () => {
    expect(findingFor(wrap('<button data-href="/x">Go</button>'), 'links:js-only')?.severity).toBe(
      'pass',
    );
  });
  test('a picture source with only a webp srcset candidate is a modern source', () => {
    expect(
      findingFor(
        wrap('<picture><source srcset="/a.webp"><img src="/p.jpg" alt="x"></picture>'),
        'content:image-formats',
      )?.severity,
    ).toBe('pass');
  });
  test('a webp candidate in the image srcset counts as a modern source', () => {
    expect(
      findingFor(
        wrap('<img src="/photo.jpg" srcset="/photo.webp 1x" alt="x">'),
        'content:image-formats',
      )?.severity,
    ).toBe('pass');
  });
  test('CDN and image-proxy WebP/AVIF URLs pass image-formats', () => {
    for (const src of [
      'https://i.example.com/sig/rs:fill:800:0/f:webp/q:75/plain/static/photo.jpg',
      'https://cdn.example.com/demo/image/upload/f_auto/sample.jpg',
      'https://images.example.com/photo.jpg?w=800&fm=webp',
    ]) {
      expect(
        findingFor(wrap(`<img src="${src}" alt="x">`), 'content:image-formats')?.severity,
      ).toBe('pass');
    }
  });
  test('an article title that repeats the H1 is a warn', () => {
    const headline =
      'Diretor sinaliza interesse em assumir cargo estratégico na equipe principal nesta temporada, diz canal';
    const bundle = bundleFromHtml(
      page(
        `<title>${headline} | Example News</title>`,
        `<article><h1>${headline}</h1><p>News copy.</p></article>`,
      ),
    );

    bundle.auditedPage.pageKind = 'article';

    expect(findingById(bundle, 'meta:title')).toMatchObject({
      severity: 'warn',
      data: { matchesHeadline: true },
    });
  });
  test('an unresolved local @id warns', () => {
    const bundle = bundleFromHtml(
      page(
        jsonLdScript({
          '@graph': [
            {
              '@type': 'NewsArticle',
              publisher: { '@id': 'https://example.com/#website' },
            },
          ],
        }),
        '<p>News copy.</p>',
      ),
    );

    expect(findingById(bundle, 'schema:unresolved-id')).toMatchObject({
      severity: 'warn',
      data: { unresolvedIds: ['https://example.com/#website'] },
    });
  });
});
