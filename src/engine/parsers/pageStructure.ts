import type * as cheerio from 'cheerio';

export interface PageStructure {
  /** Head scripts without defer/async/module, and stylesheets not limited to print (alternate ones excluded). */
  renderBlocking: { scripts: number; stylesheets: number };
  landmarks: { nav: boolean; main: boolean; article: boolean; aside: boolean; footer: boolean };
  /** A link to `#main` or `#content` among the first `SKIP_LINK_SCAN` links. */
  skipLink: boolean;
  /** Elements that navigate through `onclick`, `data-href`, or `role="link"` but have no `href`. */
  jsOnlyLinks: number;
  /** Tables with `td` cells and no `th` or `caption`. */
  tablesWithoutHeaders: number;
}

const SKIP_LINK_SCAN = 10;
/** No href, and not a native control that handles its own click. */
const NO_HREF = ':not([href]):not(button, input, select, summary)';
const SKIP_LINK_TARGETS = new Set(['#main', '#content']);

export function extractPageStructure($: cheerio.CheerioAPI): PageStructure {
  const blockingScripts = $('head script[src]')
    .toArray()
    .filter((el) => {
      const script = $(el);

      return (
        script.attr('defer') === undefined &&
        script.attr('async') === undefined &&
        script.attr('type')?.trim().toLowerCase() !== 'module'
      );
    });
  const blockingStylesheets = $('head link[rel~="stylesheet"]')
    .toArray()
    .filter((el) => {
      const link = $(el);
      const queries = (link.attr('media') ?? '')
        .split(',')
        .map((query) => query.trim().toLowerCase());
      const printOnly = queries.every((query) => /^(?:only\s+)?print\b/.test(query));

      return !/\balternate\b/i.test(link.attr('rel') ?? '') && !printOnly;
    });
  const landmark = (tag: string, role: string): boolean => $(`${tag}, [role="${role}"]`).length > 0;
  const earlyHrefs = $('a[href]')
    .slice(0, SKIP_LINK_SCAN)
    .toArray()
    .map((el) => $(el).attr('href')?.trim() ?? '');

  return {
    renderBlocking: { scripts: blockingScripts.length, stylesheets: blockingStylesheets.length },
    landmarks: {
      nav: landmark('nav', 'navigation'),
      main: landmark('main', 'main'),
      article: $('article').length > 0,
      aside: landmark('aside', 'complementary'),
      footer: landmark('footer', 'contentinfo'),
    },
    skipLink: earlyHrefs.some((href) => SKIP_LINK_TARGETS.has(href)),
    jsOnlyLinks: $(
      [`[onclick]${NO_HREF}`, `[data-href]${NO_HREF}`, `[role="link"]${NO_HREF}`].join(', '),
    ).length,
    tablesWithoutHeaders: $('table')
      .toArray()
      .filter((el) => {
        const table = $(el);

        return (
          table.find('td').length > 0 &&
          table.find('th').length === 0 &&
          table.find('caption').length === 0
        );
      }).length,
  };
}
