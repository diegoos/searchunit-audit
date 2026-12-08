import { pageKey } from '../lib/url.ts';
import type { AuditedPageSnapshot } from './types.ts';

type HreflangPage = Pick<AuditedPageSnapshot, 'url' | 'hreflangLinks' | 'headerHreflang'>;

export interface HreflangIssue {
  code:
    | 'invalid_code'
    | 'conflicting_code'
    | 'no_self_reference'
    | 'no_x_default'
    | 'header_set_differs';
  /** The hreflang codes the issue names. Empty for the other issues. */
  values: string[];
}

const HREFLANG_ISSUE_TEXT: Record<HreflangIssue['code'], string> = {
  invalid_code: 'invalid code',
  conflicting_code: 'code points to more than one URL',
  no_self_reference: 'no self reference',
  no_x_default: 'no x-default',
  header_set_differs: 'HTML and Link header sets differ',
};

/** English display text of one issue, as the finding detail prints it. */
export function hreflangIssueText(issue: HreflangIssue): string {
  const text = HREFLANG_ISSUE_TEXT[issue.code];

  return issue.values.length > 0 ? `${text}: ${issue.values.join(', ')}` : text;
}

/**
 * Language, optional script, optional region (ISO 3166-1 alpha-2 or UN M.49), or `x-default`.
 * `UK` is not an ISO region (`GB` is), so it is rejected.
 */
const HREFLANG_CODE = /^(?:x-default|[a-z]{2,3}(?:-[a-z]{4})?(?:-(?!uk$)(?:[a-z]{2}|\d{3}))?)$/i;

function hrefKey(href: string): string {
  return pageKey(href) ?? href;
}

function pairKey(link: { lang: string; href: string }): string {
  return `${link.lang.toLowerCase()} ${hrefKey(link.href)}`;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);

  return left.size === new Set(b).size && b.every((key) => left.has(key));
}

/**
 * hreflang problems visible on the audited page alone: bad codes, a code
 * mapped to two URLs, no self reference, no `x-default` in a multi-language
 * set, and HTML vs `Link` header sets that differ. Return links on the
 * alternate URLs are not checked (that needs other fetches).
 */
export function hreflangIssues(page: HreflangPage): HreflangIssue[] {
  const links = page.hreflangLinks.length > 0 ? page.hreflangLinks : page.headerHreflang;

  if (links.length === 0) {
    return [];
  }

  const issues: HreflangIssue[] = [];
  const invalid = links.filter((link) => !HREFLANG_CODE.test(link.lang)).map((link) => link.lang);

  if (invalid.length > 0) {
    issues.push({ code: 'invalid_code', values: [...new Set(invalid)] });
  }

  const targets = new Map<string, Set<string>>();

  for (const link of links) {
    const lang = link.lang.toLowerCase();
    const set = targets.get(lang) ?? new Set<string>();

    set.add(hrefKey(link.href));
    targets.set(lang, set);
  }

  const conflicting = [...targets].filter(([, set]) => set.size > 1).map(([lang]) => lang);

  if (conflicting.length > 0) {
    issues.push({ code: 'conflicting_code', values: conflicting });
  }

  const self = pageKey(page.url);

  if (!links.some((link) => pageKey(link.href) === self)) {
    issues.push({ code: 'no_self_reference', values: [] });
  }

  const languages = [...targets.keys()].filter((lang) => lang !== 'x-default');

  if (languages.length > 1 && !targets.has('x-default')) {
    issues.push({ code: 'no_x_default', values: [] });
  }

  if (
    page.hreflangLinks.length > 0 &&
    page.headerHreflang.length > 0 &&
    !sameSet(page.hreflangLinks.map(pairKey), page.headerHreflang.map(pairKey))
  ) {
    issues.push({ code: 'header_set_differs', values: [] });
  }

  return issues;
}
