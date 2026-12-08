import { describe, expect, test } from 'bun:test';
import { BLOCKERS_BY_KIND } from '../src/engine/findings.ts';
import { computeAuditScores, type CriticalBlocker } from '../src/engine/scoring.ts';
import { bundleFromHtml, cruxGoodFixture } from './engine-fixtures.ts';

const URL = 'https://example.com/app';

const SHELL_HTML = `<html><body><div id="root"></div>${'<script src="/a.js"></script>'.repeat(5)}</body></html>`;

function shellBundle() {
  const bundle = bundleFromHtml(SHELL_HTML);

  bundle.auditedUrl = URL;
  bundle.auditedPage.url = URL;
  bundle.crux = cruxGoodFixture(URL);

  return bundle;
}

function citabilityScore(bundle: ReturnType<typeof shellBundle>): number | null | undefined {
  return computeAuditScores(bundle).breakdown.find(
    (row) => row.component === 'ai_citability_visibility',
  )?.score;
}

describe('csr_only_rendering', () => {
  test('caps technical foundations at 40 and is reported as a critical blocker', () => {
    const bundle = shellBundle();
    const blockers: CriticalBlocker[] = [];
    const scores = computeAuditScores(bundle, blockers);
    const technical = scores.breakdown.find((row) => row.component === 'technical_foundations');

    expect(blockers).toContainEqual({
      id: 'csr_only_rendering',
      component: 'technical_foundations',
      cap: 40,
    });
    expect(technical?.score).toBeLessThanOrEqual(40);
  });
  test('belongs to the SEO blockers, not the GEO blockers', () => {
    expect(BLOCKERS_BY_KIND.seo.has('csr_only_rendering')).toBe(true);
    expect(BLOCKERS_BY_KIND.geo.has('csr_only_rendering')).toBe(false);
  });
  test('does not cap AI citability', () => {
    const shell = shellBundle();
    const notShell = shellBundle();

    notShell.auditedPage.jsRenderingRisk = { isLikelyCsr: false, reason: null };

    expect(citabilityScore(shell)).toBe(citabilityScore(notShell));
  });
});
