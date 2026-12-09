import { pageKey } from '../lib/url.ts';
import type { DiscoveryBundle } from './discovery.ts';
import { directiveIsNoindex } from './robotsDirective.ts';
import {
  differenceData,
  differenceTexts,
  makeFinding,
  type Difference,
  type Differences,
} from './pageFindings.ts';
import type { AuditedPageSnapshot, Finding, RenderedPage } from './types.ts';

const TITLE = 'Rendered vs raw HTML';
const LINKS_ONLY_SHARE_CAP = 0.2;
const LINK_KEYS_SHOWN = 5;

function fieldDiffs(raw: AuditedPageSnapshot, rendered: RenderedPage): Differences {
  const fail: Difference[] = [];
  const warn: Difference[] = [];
  const rawNoindex = directiveIsNoindex(raw.effectiveRobotsDirective);
  const renderedNoindex = directiveIsNoindex(rendered.effectiveRobotsDirective);

  if (rawNoindex && !renderedNoindex) {
    fail.push({
      code: 'noindex_raw_only',
      text: 'noindex in raw HTML, indexable after render (Google may skip the render)',
    });
  }

  if (!rawNoindex && renderedNoindex) {
    fail.push({
      code: 'noindex_rendered_only',
      text: 'indexable in raw HTML, noindex after render',
    });
  }

  if (
    raw.canonicalUrl &&
    rendered.canonicalUrl &&
    pageKey(raw.canonicalUrl) !== pageKey(rendered.canonicalUrl)
  ) {
    fail.push({
      code: 'canonical',
      text: `canonical ${raw.canonicalUrl} vs rendered ${rendered.canonicalUrl}`,
    });
  } else if (!raw.canonicalUrl && rendered.canonicalUrl) {
    warn.push({ code: 'canonical_rendered_only', text: 'canonical only after render' });
  }

  if (raw.title !== rendered.title) {
    warn.push({ code: 'title', text: 'title differs' });
  }

  if (raw.headings.h1.join(' ') !== (rendered.h1 ?? []).join(' ')) {
    warn.push({ code: 'h1', text: 'H1 differs' });
  }

  if (raw.metaDescription !== rendered.metaDescription) {
    warn.push({ code: 'meta_description', text: 'meta description differs' });
  }

  return { fail, warn };
}

function schemaOnlyAfterRender(raw: AuditedPageSnapshot, rendered: RenderedPage): string[] {
  const rawTypes = new Set(raw.structuredData.types.map((type) => type.toLowerCase()));

  return (rendered.structuredDataTypes ?? []).filter((type) => !rawTypes.has(type.toLowerCase()));
}

function renderedDiffs(raw: AuditedPageSnapshot, rendered: RenderedPage): Differences {
  const diffs = fieldDiffs(raw, rendered);
  const schemaOnly = schemaOnlyAfterRender(raw, rendered);
  const renderedWords = rendered.wordCount ?? 0;
  const renderedLinks = rendered.internalLinkCount ?? 0;
  const linksOnly = rendered.linksOnlyAfterRenderCount ?? 0;

  if (schemaOnly.length > 0) {
    diffs.warn.push({
      code: 'schema_rendered_only',
      text: `schema only after render (AI crawlers do not see it): ${schemaOnly.join(', ')}`,
    });
  }

  if (raw.wordCount * 2 < renderedWords) {
    diffs.warn.push({
      code: 'text_depends_on_js',
      text: `raw ${raw.wordCount} words vs ${renderedWords} rendered (text depends on JS)`,
    });
  }

  if (renderedLinks > 0 && linksOnly / renderedLinks > LINKS_ONLY_SHARE_CAP) {
    const keys = (rendered.linksOnlyAfterRender ?? []).slice(0, LINK_KEYS_SHOWN);

    diffs.warn.push({
      code: 'links_rendered_only',
      text: `${linksOnly} of ${renderedLinks} internal links only after render: ${keys.join(', ')}`,
    });
  }

  return diffs;
}

/**
 * Raw HTML against the Chrome render. Not rendered (skipped or error) is info
 * with the reason. Feeds `--fail-on` of `seo-check` and `audit` (it is a discovery finding).
 */
export function renderFinding(bundle: DiscoveryBundle): Finding {
  const rendered = bundle.renderedPage;

  if (rendered.status !== 'ok') {
    return makeFinding(
      'discovery',
      'render',
      'info',
      TITLE,
      `render ${rendered.status}: ${rendered.reason ?? 'unknown'}`,
      'render.not_run',
      { status: rendered.status, reason: rendered.reason },
    );
  }

  const raw = bundle.auditedPage;
  const diffs = renderedDiffs(raw, rendered);
  const { fail, warn } = diffs;
  const data = {
    ...differenceData(diffs),
    rawCanonical: raw.canonicalUrl,
    renderedCanonical: rendered.canonicalUrl,
    rawWordCount: raw.wordCount,
    renderedWordCount: rendered.wordCount,
    schemaOnlyAfterRender: schemaOnlyAfterRender(raw, rendered),
    renderedInternalLinkCount: rendered.internalLinkCount,
    linksOnlyAfterRenderCount: rendered.linksOnlyAfterRenderCount,
    linksOnlyShareCap: LINKS_ONLY_SHARE_CAP,
  };

  if (fail.length > 0) {
    return makeFinding(
      'discovery',
      'render',
      'fail',
      TITLE,
      differenceTexts([...fail, ...warn]).join('; '),
      'render.parity',
      data,
    );
  }

  if (warn.length > 0) {
    return makeFinding(
      'discovery',
      'render',
      'warn',
      TITLE,
      differenceTexts(warn).join('; '),
      'render.parity',
      data,
    );
  }

  return makeFinding(
    'discovery',
    'render',
    'pass',
    TITLE,
    'raw and rendered HTML agree',
    'render.parity',
    data,
  );
}
