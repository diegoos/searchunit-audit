import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { judgmentSlugs, workstreamSections } from '../scripts/audit-sections.mjs';
import { builtInLabels } from '../scripts/labels.mjs';
import { parseAuditMarkdown } from '../scripts/parse-audit-md.mjs';
import { renderReportMarkdown } from '../scripts/render-report-md.mjs';

const CHECK_SCRIPT = new URL('../scripts/check-audit-report.mjs', import.meta.url).pathname;
const URL_ = 'https://www.example.com/';
const PAGE_TEXT = 'Acme sells widgets for small teams. Order today.';

function makeCli() {
  return {
    command: 'audit',
    url: URL_,
    cliVersion: '0.1.0',
    fetchedAt: '2026-12-01T10:00:00Z',
    cruxApiKeyAvailable: false,
    scores: {
      overall: 68,
      label: 'Moderate',
      band: 'moderate',
      confidence: 'medium',
      evidence_quality: 'mixed',
      breakdown: [
        {
          component: 'ai_citability_visibility',
          score: 70,
          weight: 0.25,
          evidence_type: 'inferred',
        },
        { component: 'content_quality', score: 65, weight: 0.2, evidence_type: 'direct' },
        { component: 'technical_foundations', score: 72, weight: 0.15, evidence_type: 'mixed' },
        { component: 'structured_data', score: 60, weight: 0.1, evidence_type: 'direct' },
        { component: 'platform_optimization', score: 70, weight: 0.1, evidence_type: 'inferred' },
      ],
    },
    kindScores: {
      overview: { value: 68, label: 'Moderate', band: 'moderate' },
      geo: { value: 70, label: 'Good', band: 'good' },
      seo: { value: 66, label: 'Moderate', band: 'moderate' },
    },
    blockers: [],
    findings: [{ id: 'meta:title', severity: 'warn', title: 'Title length', detail: '35 chars' }],
    discovery: {
      pageKind: 'home',
      siteType: 'saas',
      auditScope: {
        level: 'page',
        pagesScored: 1,
        contextFetches: {
          robots: true,
          sitemapFiles: 1,
          llmsTxt: false,
          crux: false,
          mobilePage: true,
          linksProbed: 3,
        },
      },
      sitemap: {
        present: true,
        fetchStatus: 'present',
        urlsTruncated: false,
        audited_url_listed: true,
        coverage: 'complete',
        filesRead: 1,
      },
      llmsTxt: { fetchStatus: 'missing', linksTruncated: false },
      renderedPage: { status: 'ok', reason: null },
      auditedPage: {
        url: URL_,
        statusCode: 200,
        title: 'Acme Widgets',
        metaDescription: 'Widgets for small teams.',
        canonicalUrl: URL_,
        lang: 'en',
        wordCount: 350,
        visibleTextSha256: 'hash-curr',
        mainText: PAGE_TEXT,
        mainTextTruncated: false,
        internalLinksTruncated: false,
        outboundLinksTruncated: false,
        headings: { h1: ['Acme Widgets'], h2: [], h3: [], h2NonEmpty: 0, h3NonEmpty: 0 },
        images: { total: 0, items: [] },
        citability: { blocksTruncated: false },
        pageKind: 'home',
        siteType: 'saas',
      },
    },
  };
}

function makeMerged() {
  const allSlugs = workstreamSections().flatMap((s) => s.slugs);
  const jCount = judgmentSlugs().length;

  return {
    checks: allSlugs.map((slug) => ({
      slug,
      result:
        slug === 'title-length-uniqueness'
          ? 'observed'
          : slug === 'gbp-nap'
            ? 'not applicable'
            : 'not observed',
      evidence: slug === 'gbp-nap' ? 'direct' : 'direct',
      basis: slug === 'title-length-uniqueness' ? 'rule' : 'judgment',
      reasonCode: slug,
      facts: {},
      mention: [],
      rationale: slug === 'title-length-uniqueness' ? 'Title is 35 chars.' : 'Checked ok.',
    })),
    dismissed: [],
    checkChanges: [],
    verification: { confirmed: jCount, corrected: 0, insufficient: 0, total: jCount },
  };
}

function makeEditorial(lang) {
  const isPt = lang.startsWith('pt');
  const isEs = lang.startsWith('es');
  const evDirect = isPt ? 'direta' : isEs ? 'directa' : 'direct';
  const auditedWord = isPt ? 'URL auditada' : isEs ? 'URL auditada' : 'audited URL';
  const verifyStr = isPt
    ? '`meta:title` é `pass`.'
    : isEs
      ? '`meta:title` es `pass`.'
      : '`meta:title` is `pass`.';

  return {
    market: 'Global / EN',
    businessType: 'saas',
    confidenceNote: isPt
      ? 'Amostra lida com HTML estático.'
      : isEs
        ? 'Muestra leída con HTML estático.'
        : 'Static HTML sample read.',
    whatWorks: [
      isPt
        ? `\`canonical\` (${evDirect}): Canônica aponta para si mesma.`
        : isEs
          ? `\`canonical\` (${evDirect}): Canónica apunta a sí misma.`
          : `\`canonical\` (${evDirect}): Self-referencing canonical.`,
    ],
    items: [
      {
        bucket: 'improve',
        title: isPt
          ? 'Ajustar tamanho do title'
          : isEs
            ? 'Ajustar tamaño del title'
            : 'Adjust title length',
        summary: isPt
          ? 'O `<title>` tem 35 caracteres (`Acme Widgets`).'
          : isEs
            ? 'El `<title>` tiene 35 caracteres (`Acme Widgets`).'
            : 'The `<title>` is 35 chars (`Acme Widgets`).',
        severity: 'medium',
        evidence: 'direct',
        cliIds: ['meta:title'],
        slugs: ['title-length-uniqueness'],
        affected: auditedWord,
        effort: 'S',
        impact: 'medium',
        impactScope: 'SEO',
        owner: 'SEO',
        horizon: 'medium term',
        stage: 'structure',
        fixKind: 'markup',
        location: `${auditedWord} head > title`,
        current: 'Acme Widgets',
        target: 'Acme Widgets — Small Team Widget Platform (50-60 chars)',
        why: isPt
          ? 'Títulos curtos perdem contexto na SERP.'
          : isEs
            ? 'Los títulos cortos pierden contexto en la SERP.'
            : 'Short titles miss SERP context.',
        fix: isPt
          ? 'Expandir o title para 50-60 caracteres.'
          : isEs
            ? 'Expandir el title a 50-60 caracteres.'
            : 'Expand the title to 50-60 characters.',
        decision: isPt ? 'nenhum.' : isEs ? 'ninguno.' : 'none.',
        example: '```html\n<title>Acme Widgets — Small Team Widget Platform</title>\n```',
        dependsOn: [],
        verify: [verifyStr],
        confidence: 'high',
      },
    ],
  };
}

describe('renderReportMarkdown', () => {
  for (const lang of ['en', 'pt-BR', 'es']) {
    test(`renders valid markdown in ${lang} that passes check-audit-report.mjs`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'su-render-'));
      const cli = makeCli();
      const labels = builtInLabels(lang);
      const merged = makeMerged();
      const editorial = makeEditorial(lang);
      const manifest = {
        contexts: [],
        skipped: [],
        missingTools: [],
        gsc: { status: 'not used', reason: 'token-missing' },
        bin: 'searchunit',
      };
      const contextFacts = {
        query: { value: 'acme widgets', source: 'h1', assumed: true },
        indexation: {
          source: 'payload',
          statusCode: 200,
          robots: 'index, follow',
          canonical: URL_,
        },
      };

      const rows = merged.checks.map((row) =>
        ['intent', 'query-answer', 'query-terms'].includes(row.slug)
          ? { ...row, evidence: 'insufficient' }
          : row,
      );
      const mergedForLang = { ...merged, checks: rows };

      const md = renderReportMarkdown({
        cli,
        merged: mergedForLang,
        labels,
        manifest,
        contextFacts,
        previousDiff: null,
        previousCli: null,
        gscPerformance: null,
        gscInspect: null,
        brand: null,
        editorial,
      });

      const mdPath = join(dir, 'audit-report.md');
      const cliPath = join(dir, 'cli-audit.json');

      writeFileSync(mdPath, md);
      writeFileSync(cliPath, JSON.stringify(cli));
      writeFileSync(join(dir, 'labels.json'), JSON.stringify(labels));
      writeFileSync(join(dir, 'merged.json'), JSON.stringify(mergedForLang));
      writeFileSync(join(dir, 'context-facts.json'), JSON.stringify(contextFacts));

      const parsed = parseAuditMarkdown(md, labels);

      expect(parsed.checks.length).toBe(merged.checks.length);

      const res = spawnSync('node', [CHECK_SCRIPT, '--md', mdPath, '--cli', cliPath], {
        encoding: 'utf8',
      });

      if (res.status !== 0) {
        console.error(lang, res.stderr);
      }

      expect(res.status).toBe(0);
    });
  }

  test('renders valid markdown with GSC, previous-run, and measured brand', () => {
    const dir = mkdtempSync(join(tmpdir(), 'su-render-full-'));
    const cli = makeCli();
    const labels = builtInLabels('en');
    const merged = {
      ...makeMerged(),
      checkChanges: [
        {
          slug: 'title-length-uniqueness',
          from: 'not observed',
          to: 'observed',
          kind: 'data',
          rationale: 'Title was shortened.',
        },
      ],
    };
    const rows = merged.checks.map((row) =>
      ['intent', 'query-answer', 'query-terms'].includes(row.slug)
        ? { ...row, evidence: 'direct' }
        : row,
    );
    const mergedFull = { ...merged, checks: rows };
    const editorial = makeEditorial('en');
    const manifest = {
      contexts: [],
      skipped: [],
      missingTools: [],
      gsc: { status: 'used', siteUrl: 'sc-domain:example.com' },
      bin: 'searchunit',
    };
    const contextFacts = {
      query: { value: 'acme widgets', source: 'gsc', assumed: false },
      indexation: {
        source: 'gsc-inspect',
        verdict: 'PASS',
        coverageState: 'Submitted and indexed',
        indexingState: 'INDEXING_ALLOWED',
      },
    };
    const previousCli = {
      ...cli,
      cliVersion: '0.0.9',
      kindScores: {
        overview: { value: 65, label: 'Moderate', band: 'moderate' },
        geo: { value: 68, label: 'Moderate', band: 'moderate' },
        seo: { value: 62, label: 'Moderate', band: 'moderate' },
      },
      findings: [{ id: 'meta:title', severity: 'warn', title: 'Title length', detail: '35 chars' }],
      discovery: {
        ...cli.discovery,
        auditedPage: {
          ...cli.discovery.auditedPage,
          wordCount: 300,
          visibleTextSha256: 'hash-prev',
        },
      },
    };
    const previousDiff = {
      dir: 'docs/searchunit-audit/2026-11-30_10-00/',
      hash: 'changed',
      readiness: {
        before: { overview: 65, geo: 68, seo: 62 },
        after: { overview: 68, geo: 70, seo: 66 },
      },
      delta: { overview: 3, geo: 2, seo: 4 },
      cause: 'page change',
      blockersBefore: [],
      fields: {
        title: { before: 'Acme Widgets', same: true },
        h1: { before: 'Acme Widgets', same: true },
        words: { before: 300, after: 350, same: false },
        canonical: { before: URL_, same: true },
      },
      cliVersion: { before: '0.0.9', after: '0.1.0', changed: true },
    };
    const gscPerformance = {
      status: 'ok',
      siteUrl: 'sc-domain:example.com',
      window: { startDate: '2026-11-01', endDate: '2026-11-28' },
      pageQueries: {
        pages: [
          {
            url: URL_,
            rows: [{ keys: ['acme widgets'], clicks: 120, impressions: 1400, position: 6.2 }],
          },
        ],
      },
      queryPages: {
        rows: [{ keys: ['acme widgets', URL_], clicks: 120, impressions: 1400, position: 6.2 }],
      },
    };
    const gscInspect = {
      inspections: [
        {
          url: URL_,
          verdict: 'PASS',
          coverageState: 'Submitted and indexed',
          indexingState: 'INDEXING_ALLOWED',
        },
      ],
    };
    const brand = {
      brand: '72 (presence 50, sameAs 100, reviews 80, mentions 40). Overall with brand: 69.',
    };

    const md = renderReportMarkdown({
      cli,
      merged: mergedFull,
      labels,
      manifest,
      contextFacts,
      previousDiff,
      previousCli,
      gscPerformance,
      gscInspect,
      brand,
      editorial,
    });

    const mdPath = join(dir, 'audit-report.md');
    const cliPath = join(dir, 'cli-audit.json');
    const prevPath = join(dir, 'previous-cli-audit.json');

    writeFileSync(mdPath, md);
    writeFileSync(cliPath, JSON.stringify(cli));
    writeFileSync(prevPath, JSON.stringify(previousCli));
    writeFileSync(join(dir, 'labels.json'), JSON.stringify(labels));
    writeFileSync(join(dir, 'merged.json'), JSON.stringify(mergedFull));
    writeFileSync(join(dir, 'context-facts.json'), JSON.stringify(contextFacts));
    writeFileSync(join(dir, 'gsc-performance.json'), JSON.stringify(gscPerformance));
    writeFileSync(join(dir, 'gsc-inspect.json'), JSON.stringify(gscInspect));

    const parsed = parseAuditMarkdown(md, labels);

    expect(parsed.brand).toMatchObject({ presence: 50, sameAs: 100, reviews: 80, mentions: 40 });
    expect(parsed.gsc.queryPages.length).toBeGreaterThan(0);

    const res = spawnSync(
      'node',
      [CHECK_SCRIPT, '--md', mdPath, '--cli', cliPath, '--previous', prevPath],
      {
        encoding: 'utf8',
      },
    );

    if (res.status !== 0) {
      console.error('full', res.stderr);
    }

    expect(res.status).toBe(0);
  });

  test('renders GSC slice errors, render/lighthouse errors, and prefill mentions cleanly in pt-BR', () => {
    const dir = mkdtempSync(join(tmpdir(), 'su-render-err-'));
    const cli = {
      ...makeCli(),
      lighthouse: { status: 'error', reason: 'timeout' },
      discovery: {
        ...makeCli().discovery,
        renderedPage: { status: 'error', reason: 'timeout' },
      },
    };
    const labels = builtInLabels('pt-BR');
    const merged = makeMerged();
    const rows = merged.checks.map((row) => {
      if (row.slug === 'viewport') {
        return {
          ...row,
          basis: 'rule',
          reasonCode: 'viewport.ok',
          mention: ['width=device-width'],
          rationale: null,
        };
      }

      if (row.slug === 'canonical') {
        return {
          ...row,
          basis: 'rule',
          reasonCode: 'canonical.self-canonical',
          rationale: null,
        };
      }

      if (['intent', 'query-answer', 'query-terms'].includes(row.slug)) {
        return { ...row, evidence: 'insufficient' };
      }

      return row;
    });
    const mergedErr = {
      ...merged,
      checks: rows,
      verification: { confirmed: 39, corrected: 1, insufficient: 0, total: 40 },
    };
    const gscPerformance = {
      status: 'ok',
      siteUrl: 'sc-domain:example.com',
      window: { startDate: '2026-11-01', endDate: '2026-11-28' },
      pageQueries: { pages: [] },
      queryPages: { rows: [] },
      discover: { error: 'http_403' },
    };
    const manifest = {
      contexts: [],
      skipped: [],
      missingTools: [],
      gsc: { status: 'used', siteUrl: 'sc-domain:example.com' },
      bin: 'searchunit',
    };
    const contextFacts = {
      query: { value: 'acme widgets', source: 'h1', assumed: true },
      indexation: { source: 'payload', statusCode: 200, robots: 'index, follow', canonical: URL_ },
    };

    const md = renderReportMarkdown({
      cli,
      merged: mergedErr,
      labels,
      manifest,
      contextFacts,
      previousDiff: null,
      previousCli: null,
      gscPerformance,
      gscInspect: { inspections: [] },
      brand: {
        brand: '58 (presença 50, sameAs 100, avaliações n/d, menções 40). Geral com marca: 64.',
      },
      editorial: {
        ...makeEditorial('pt-BR'),
        checkNotes: {
          'crawl-logs': 'Crawl logs: esta execução não tem logs de servidor.',
          backlinks: 'Backlinks: sem exportação recebida.',
        },
        items: [
          {
            ...makeEditorial('pt-BR').items[0],
            fixKind: 'content',
            example: 'not needed.',
            trust: 'schema contradicts page',
          },
        ],
      },
    });

    expect(md).toContain('- Exemplo: não necessário.');
    expect(md).not.toContain('- Exemplo: not needed.');
    expect(md).toContain('Verificação: 39 confirmadas, 1 corrigida, 0 sem dados.');

    expect(md).toContain('Escopo: página. pagesScored=1,');
    expect(md).toContain('| `discover` | `http_403` |');
    expect(md).toContain('`viewport.ok`');
    expect(md).toContain('(`timeout`)');
    expect(md).toContain('- Confiabilidade: schema contradiz a página');
    expect(md).toContain('Logs de rastreio: ok. Esta execução não tem logs de servidor.');
    expect(md).toContain('Backlinks: ok. Sem exportação recebida.');
    expect(md).not.toContain('Logs de rastreio: ok. Crawl logs:');
    expect(md).toContain('Canonical autorreferente presente e alinhado com `og:url`.');
    expect(md).toContain(
      'Autoridade de marca: 63 (presença 50, sameAs 100, avaliações n/d, menções 40).',
    );

    const mdPath = join(dir, 'audit-report.md');
    const cliPath = join(dir, 'cli-audit.json');

    writeFileSync(mdPath, md);
    writeFileSync(cliPath, JSON.stringify(cli));
    writeFileSync(join(dir, 'labels.json'), JSON.stringify(labels));
    writeFileSync(join(dir, 'merged.json'), JSON.stringify(mergedErr));
    writeFileSync(join(dir, 'context-facts.json'), JSON.stringify(contextFacts));
    writeFileSync(join(dir, 'gsc-performance.json'), JSON.stringify(gscPerformance));
    writeFileSync(join(dir, 'gsc-inspect.json'), JSON.stringify({ inspections: [] }));

    const res = spawnSync('node', [CHECK_SCRIPT, '--md', mdPath, '--cli', cliPath], {
      encoding: 'utf8',
    });

    if (res.status !== 0) console.error('err-pt', res.stderr);

    expect(res.status).toBe(0);
  });
});
