import type * as cheerio from 'cheerio';

export interface MainContent {
  /** Collapsed text of the main content root, with a space between block elements and cells. */
  text: string;
  /** Non-empty paragraph texts inside the root, in document order. */
  paragraphs: string[];
  /** Non-empty list item texts inside the root, in document order. */
  listItems: string[];
  /** Tables inside the root as rows of cell texts, capped by `TABLE_CAP`, `ROW_CAP`, and `CELL_CAP`. */
  tables: string[][][];
  /** Lists (`ul`/`ol`) inside the main content root after chrome removal. */
  lists: number;
  /** Anchors (`a[href]`) inside the main content root after chrome removal. */
  linkCount: number;
}

const CONTENT_ROOT = 'main, [role="main"]';
const PAGE_CHROME =
  'header, nav, footer, aside, [role="navigation"], [role="banner"], [role="contentinfo"]';
const ARTICLE_CHROME =
  'h1, time, figcaption, nav, aside, footer, [role="navigation"], [role="complementary"], [role="contentinfo"], [aria-label="breadcrumb" i], [itemtype*="BreadcrumbList"], [rel~="tag"]';
const CHROME_TOKENS = new Set([
  'breadcrumb',
  'breadcrumbs',
  'byline',
  'author',
  'authors',
  'related',
  'comment',
  'comments',
  'sharing',
  'timestamp',
  'newsletter',
  'subscribe',
  'caption',
  'captions',
  'cta',
  'promo',
  'fonte',
]);
const EXACT_CHROME_NAMES = new Set([
  'meta',
  'tag',
  'tags',
  'share',
  'social',
  'date',
  'dates',
  'time',
  'published',
  'updated',
  'credit',
  'credits',
  'follow',
  'source',
  'sources',
  'discover',
]);
const CHROME_COMPOUND =
  /^(?:(?:post|entry|article|story|news|page)-(?:meta|tags?|dates?|time|published|updated|share|social|credits?|sources?)|(?:meta|tags?|dates?|published|updated|share|social|credits?|follow|sources?)-(?:info|bar|box|list|links|buttons|widget|note|line|discover|us)|(?:photo|image|img|media)-(?:credits?|sources?)|follow-(?:us|discover|social|links)|(?:last|date)-(?:updated|modified|published))$/;
const BLOCK_ELEMENTS =
  'p, li, dt, dd, td, th, tr, h1, h2, h3, h4, h5, h6, div, section, article, figcaption, blockquote, pre, br';

const TABLE_CAP = 5;
const ROW_CAP = 30;
const CELL_CAP = 10;
const CELL_TEXT_CAP = 200;

/** Characters of main content text kept on a snapshot (audited and rendered). */
export const MAIN_TEXT_CAP = 20_000;

/** Collapses every whitespace run to one space and trims both ends. */
export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function readTables($: cheerio.CheerioAPI, root: ReturnType<cheerio.CheerioAPI>): string[][][] {
  return root
    .find('table')
    .slice(0, TABLE_CAP)
    .toArray()
    .map((table) =>
      $(table)
        .find('tr')
        .slice(0, ROW_CAP)
        .toArray()
        .map((row) =>
          $(row)
            .children('th, td')
            .slice(0, CELL_CAP)
            .toArray()
            .map((cell) => collapseWhitespace($(cell).text()).slice(0, CELL_TEXT_CAP)),
        )
        .filter((cells) => cells.some(Boolean)),
    )
    .filter((rows) => rows.length > 0);
}

function isChromeName(name: string): boolean {
  if (EXACT_CHROME_NAMES.has(name) || CHROME_COMPOUND.test(name)) {
    return true;
  }

  return name.split(/[^a-z0-9]+/).some((token) => CHROME_TOKENS.has(token));
}

function hasChromeToken(value: string | undefined): boolean {
  return (value ?? '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .some((name) => name !== '' && isChromeName(name));
}

const DATE_LABEL_TEXT =
  /^[-–—•|:\s]*(?:(?:atualizado|atualizada|publicado|publicada|updated|published|posted|modified|edited|em|on|at|às|por|by)(?:\b|(?=[-–—•|:\s]))[-–—•|:\s]*)+$/iu;
const KEEP_DATE_PARENTS = new Set(['main', 'article', 'section', 'body', 'p']);
const FOLLOW_CTA_URL =
  /^https?:\/\/(?:profile\.google\.com\/cp\/|news\.google\.com\/publications\/)/i;
const FOLLOW_CTA_TEXT =
  /(?:adicione|siga|acompanhe|follow)\b.{0,60}\b(?:google discover|google news|fonte preferida|whatsapp|telegram)\b/i;

function unwrapOrphanedDateParents(
  $: cheerio.CheerioAPI,
  clone: ReturnType<cheerio.CheerioAPI>,
  holdsBody: (el: Parameters<typeof $>[0]) => boolean,
): void {
  clone
    .find('time')
    .toArray()
    .forEach((timeEl) => {
      const parent = $(timeEl).parent();

      if (parent.length === 0) {
        return;
      }

      const tag = (parent[0] as { tagName?: string }).tagName?.toLowerCase() ?? '';

      if (KEEP_DATE_PARENTS.has(tag) || holdsBody(parent[0]) || parent.find('h1, p').length > 0) {
        return;
      }

      const copy = parent.clone();

      copy.find('time').remove();
      const remainder = collapseWhitespace(copy.text());

      if (remainder.length <= 40 && DATE_LABEL_TEXT.test(remainder)) {
        parent.remove();
      }
    });
}

function removeFollowCtasAndSourceLines(
  $: cheerio.CheerioAPI,
  clone: ReturnType<cheerio.CheerioAPI>,
  holdsBody: (el: Parameters<typeof $>[0]) => boolean,
): void {
  clone
    .find('a')
    .toArray()
    .forEach((el) => {
      const anchor = $(el);
      const href = anchor.attr('href')?.trim() ?? '';
      const text = collapseWhitespace(anchor.text());

      if (!FOLLOW_CTA_URL.test(href) && !(text.length <= 100 && FOLLOW_CTA_TEXT.test(text))) {
        return;
      }

      const parent = anchor.parent();
      const parentTag =
        parent.length > 0 ? ((parent[0] as { tagName?: string }).tagName?.toLowerCase() ?? '') : '';

      if (
        parent.length > 0 &&
        (parentTag === 'p' || parentTag === 'div' || parentTag === 'span') &&
        !holdsBody(parent[0]) &&
        parent.find('h1').length === 0
      ) {
        const parentText = collapseWhitespace(parent.text());

        if (parentText.length <= 120 && !/[.!?]\s+\S/.test(parentText)) {
          parent.remove();

          return;
        }
      }

      anchor.remove();
    });

  clone
    .find('p, div, span')
    .toArray()
    .forEach((el) => {
      const node = $(el);

      if (holdsBody(el) || node.find('h1').length > 0) {
        return;
      }

      const text = collapseWhitespace(node.text());

      if (text.length <= 80 && /^fonte\s*:\s*\S/i.test(text) && !/[.!?]\s+\S/.test(text)) {
        node.remove();
      }
    });
}

/**
 * Removes the h1 (the title is not body text), breadcrumb, byline, date, photo credit, tag,
 * related, comment, share, follow/CTA, and source blocks around the article body.
 * A match that holds the h1 or most of the root text is the body itself and stays.
 */
function removeArticleChrome($: cheerio.CheerioAPI, clone: ReturnType<cheerio.CheerioAPI>): void {
  const rootLength = collapseWhitespace(clone.text()).length;
  const isChrome = (el: Parameters<typeof $>[0]): boolean => {
    const node = $(el);

    return (
      node.is(ARTICLE_CHROME) ||
      hasChromeToken(node.attr('class')) ||
      hasChromeToken(node.attr('id'))
    );
  };
  const holdsBody = (el: Parameters<typeof $>[0]): boolean =>
    $(el).find('h1').length > 0 || collapseWhitespace($(el).text()).length * 2 > rootLength;

  unwrapOrphanedDateParents($, clone, holdsBody);
  removeFollowCtasAndSourceLines($, clone, holdsBody);

  clone
    .find('*')
    .toArray()
    .filter((el) => isChrome(el) && !holdsBody(el))
    .forEach((el) => {
      $(el).remove();
    });
}

/**
 * Detached copy of the content root: the first `main` / `[role=main]`, else every
 * `article`, else `body` without page chrome.
 */
function contentRootClone($: cheerio.CheerioAPI): ReturnType<cheerio.CheerioAPI> {
  const main = $(CONTENT_ROOT).first();

  if (main.length > 0) {
    return main.clone();
  }

  const articles = $('article');

  if (articles.length > 0) {
    return articles.clone();
  }

  const body = $('body').clone();

  body.find(PAGE_CHROME).remove();

  return body;
}

/**
 * Main content of the page: the first `main` / `[role=main]`, else every
 * `article`, else `body` without header, nav, footer, and aside. Inside that root,
 * breadcrumbs, bylines, tags, related lists, comments, and share widgets are
 * dropped, as are the h1, `time`, `figcaption`, and date, credit, CTA, and source blocks (semantic markup or class/id tokens). Word count,
 * citability blocks, the opening paragraph, and `mainText` read this root,
 * so page chrome does not count as content.
 */
export function extractMainContent($: cheerio.CheerioAPI): MainContent {
  const clone = contentRootClone($);

  clone.find('script, style, noscript, template').remove();
  removeArticleChrome($, clone);

  const texts = (selector: string): string[] =>
    clone
      .find(selector)
      .toArray()
      .map((el) => collapseWhitespace($(el).text()))
      .filter(Boolean);
  const paragraphs = texts('p');
  const listItems = texts('li');
  const tables = readTables($, clone);
  const lists = clone.find('ul, ol').length;
  const linkCount = clone.find('a[href]').length;

  // Keep "2 kg" and "Material" in adjacent cells as two words.

  clone.find(BLOCK_ELEMENTS).after(' ');

  return {
    text: collapseWhitespace(clone.text()),
    paragraphs,
    listItems,
    tables,
    lists,
    linkCount,
  };
}
