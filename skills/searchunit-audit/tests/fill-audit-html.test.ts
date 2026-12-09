import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { runPayload } from '../scripts/previous-run.mjs';

const SCRIPT = new URL('../scripts/fill-audit-html.mjs', import.meta.url).pathname;
const TEMPLATE = new URL('../template/index.html', import.meta.url).pathname;

const EN_LABELS = JSON.parse(
  readFileSync(new URL('../labels/en.json', import.meta.url).pathname, 'utf8'),
) as Record<string, unknown>;
const PT_LABELS = JSON.parse(
  readFileSync(new URL('../labels/pt.json', import.meta.url).pathname, 'utf8'),
) as Record<string, unknown>;
const ES_LABELS = JSON.parse(
  readFileSync(new URL('../labels/es.json', import.meta.url).pathname, 'utf8'),
) as Record<string, unknown>;

const CLI = {
  command: 'audit',
  url: 'https://www.example.com/',
  fetchedAt: '2026-09-30T22:14:00-03:00',
  scores: {
    overall: 60,
    label: 'Moderate',
    confidence: 'medium',
    evidence_quality: 'mixed',
    breakdown: [
      {
        component: 'ai_citability_visibility',
        display_name: 'AI citability',
        score: 55,
        weight: 0.3,
        evidence_type: 'direct',
      },
      {
        component: 'content_quality',
        display_name: 'Content quality',
        score: 70,
        weight: 0.25,
        evidence_type: 'direct',
      },
      {
        component: 'technical_foundations',
        display_name: 'Technical foundations',
        score: 65,
        weight: 0.2,
        evidence_type: 'mixed',
      },
      {
        component: 'structured_data',
        display_name: 'Structured data',
        score: 50,
        weight: 0.15,
        evidence_type: 'direct',
      },
      {
        component: 'platform_optimization',
        display_name: 'Platform optimization',
        score: 60,
        weight: 0.1,
        evidence_type: 'direct',
      },
    ],
  },
  kindScores: {
    overview: { value: 60, band: 'moderate', label: 'Moderate' },
    geo: { value: 58, band: 'moderate', label: 'Moderate' },
    seo: { value: 64, band: 'moderate', label: 'Moderate' },
  },
  findings: [
    {
      id: 'security:content-security-policy',
      source: 'security-headers',
      severity: 'fail',
      title: 'Content-Security-Policy',
      detail: 'Missing CSP header.',
    },
    {
      id: 'meta:description',
      source: 'meta',
      severity: 'warn',
      title: 'Meta description',
      detail: 'Meta description is short.',
    },
    {
      id: 'meta:title',
      source: 'meta',
      severity: 'pass',
      title: 'Title',
      detail: 'Title is 42 characters.',
    },
  ],
  discovery: {
    siteType: 'saas',
    pageKind: 'home',
    auditedPage: {
      statusCode: 200,
      finalUrl: 'https://www.example.com/',
      title: 'Test Home',
      metaDescription: 'Short desc',
      canonicalUrl: 'https://www.example.com/',
      lang: 'en',
      wordCount: 450,
      robotsStatus: 'present',
      mainTextSha256: 'abc123',
    },
    sitemap: { fetchStatus: 'present', urls: ['https://www.example.com/'] },
    llmsTxt: { fetchStatus: 'missing' },
    crawlerAccess: {
      crawlers: [
        { bot: 'Googlebot', status: 'allowed' },
        { bot: 'GPTBot', status: 'blocked' },
      ],
    },
    securityHeaders: {
      csp: null,
      x_frame: 'DENY',
    },
  },
};

const EN_MD = `# GEO + SEO Page Audit: https://www.example.com/

Audit date: 2026-09-30
Target: https://www.example.com/
Scope: page. 1 page scored. Context: sample=1.
Market: US / en
Sample: 1 URL (primary home).
Evidence used: SearchUnit CLI audit --agent
CLI readiness: 60 / 58 / 64 (Moderate / Moderate / Moderate).
Expected band: 60-85 for saas.
Brand authority: not measured.
This report states no ranking, traffic, revenue, or citation outcome.
Search Console: not used.
Confidence: medium. Direct static sample read.
Previous run: none.
Delta: none.
Query: test platform
Indexation: status 200, robots index,follow, canonical https://www.example.com/. This run did not read the indexed version.

## Sample Coverage

- \`primary\`: https://www.example.com/, home, HTTP 200, SEO score 64.

URLs outside this sample were not read.

## Recurrence

No previous run. Recurrence is not measured.

## What Works

- \`canonical\` (direct): Canonical matches the audited URL.

## What Is Wrong

### CSP header is missing

- Severity: high.
- Evidence: direct.
- Confidence: high.
- Plan: P1
- CLI ids: \`security:content-security-policy\`.
- Affected: audited URL.

The response omits \`Content-Security-Policy\`, leaving script origins unrestricted.

## What To Improve

### Meta description is too short

- Severity: low.
- Evidence: direct.
- Confidence: high.
- Plan: P2
- CLI ids: \`meta:description\`.
- Affected: audited URL.

The meta description "Short desc" has fewer than 120 characters.

## Priority

1. CSP header is missing. Severity: high. Confidence: high. Plan: P1. Add a strict Content-Security-Policy header.
2. Meta description is too short. Severity: low. Confidence: high. Plan: P2. Expand the meta description to 140-160 characters.

## Plan

### P1. Send Content-Security-Policy

- Severity: high. Phase: 1. Effort: S. Impact: low (security). Owner: dev.
- Evidence: direct.
- Horizon: quick win.
- Stage: structure.
- Source: \`security:content-security-policy\`.
- Fix kind: header.
- Location: Response headers of audited URL.
- Current → target: absent → Content-Security-Policy present.
- Why: Without a policy, browsers allow scripts from any origin.
- Fix: Send a \`Content-Security-Policy\` header listing allowed origins.
- Decision: none.
- Example:
\`\`\`http
Content-Security-Policy: default-src 'self'
\`\`\`
- Depends on: none.
- Verify: \`security:content-security-policy\` is \`pass\`.

### P2. Expand meta description

- Severity: low. Phase: 3. Effort: S. Impact: medium (SEO). Owner: SEO.
- Evidence: direct.
- Horizon: medium term.
- Stage: structure.
- Source: \`meta:description\`.
- Fix kind: markup.
- Location: \`<meta name="description">\` on audited URL.
- Current → target: Short desc → 140-160 character summary.
- Why: A fuller description improves search snippet clarity.
- Fix: Rewrite the meta description to summarize the page offer.
- Decision: none.
- Example:
\`\`\`html
<meta name="description" content="Complete test platform overview." />
\`\`\`
- Depends on: none.
- Verify: \`meta:description\` is \`pass\`.

## Re-audit

- \`searchunit audit "https://www.example.com/" --agent --silent\`
- P1: \`security:content-security-policy\` is \`pass\`.
- P2: \`meta:description\` is \`pass\`.

## Checks

| Slug | Result | Evidence | Plan | Basis | Note |
| --- | --- | --- | --- | --- | --- |
| \`canonical\` | ok | direct | none | rule | Canonical matches. |
| \`meta-length-uniqueness\` | problem | direct | P2 | rule | Meta description is short. |

## Search Console

Search Console was not used. Evidence limitation: insufficient.

## Evidence Limits

Backlinks: no data. Not fetched.
Cuts: main complete, sitemap complete.
`;

const PT_MD = `# Auditoria GEO + SEO da página: https://www.example.com/

Data da auditoria: 2026-09-30
Alvo: https://www.example.com/
Escopo: página. 1 página avaliada. Contexto: sample=1.
Mercado: BR / pt-BR
Amostra: 1 URL (home primária).
Evidência usada: SearchUnit CLI audit --agent
Prontidão no CLI: 60 / 58 / 64 (Moderado / Moderado / Moderado).
Faixa esperada: 60-85 para saas.
Autoridade de marca: 72 (presença 80, sameAs 70, avaliações n/d, menções 60). Geral com marca: 63.
Este relatório não afirma resultado de posição, tráfego, receita ou citação.
Search Console: não usado.
Confiança: média. Leitura direta da amostra estática.
Execução anterior: nenhum.
Variação: nenhum.
Consulta: plataforma de teste
Indexação: status 200, robots index,follow, canonical https://www.example.com/. Esta execução não leu a versão indexada.

## Cobertura da amostra

- \`primária\`: https://www.example.com/, home, HTTP 200, Nota SEO 64.

URLs fora desta amostra não foram lidas.

## Recorrência

Nenhuma execução anterior. A recorrência não foi medida.

## O que funciona

- \`canonical\` (direta): A canonical aponta para a URL auditada.

## O que está errado

### Cabeçalho CSP ausente

- Severidade: alta.
- Evidência: direta.
- Confiança: alta.
- Plano: P1
- IDs do CLI: \`security:content-security-policy\`.
- Afetado: URL auditada.

A resposta omite \`Content-Security-Policy\`.

## O que melhorar

### Meta description curta

- Severidade: baixa.
- Evidência: direta.
- Confiança: alta.
- Plano: P2
- IDs do CLI: \`meta:description\`.
- Afetado: URL auditada.

A meta description está curta.

## Prioridade

1. Cabeçalho CSP ausente. Severidade: alta. Confiança: alta. Plano: P1. Adicione o cabeçalho CSP.
2. Meta description curta. Severidade: baixa. Confiança: alta. Plano: P2. Expanda a meta description.

## Plano

### P1. Enviar Content-Security-Policy

- Severidade: alta. Fase: 1. Esforço: P. Impacto: baixo (segurança). Responsável: dev.
- Evidência: direta.
- Horizonte: ganho rápido.
- Etapa: estrutura.
- Fonte: \`security:content-security-policy\`.
- Tipo de correção: cabeçalho.
- Localização: Cabeçalhos de resposta da URL auditada.
- Atual → alvo: ausente → Content-Security-Policy presente.
- Por quê: Sem política, o navegador aceita scripts de qualquer origem.
- Correção: Envie o cabeçalho \`Content-Security-Policy\`.
- Decisão: nenhum.
- Exemplo:
\`\`\`http
Content-Security-Policy: default-src 'self'
\`\`\`
- Depende de: nenhum.
- Verificar: \`security:content-security-policy\` é \`pass\`.

### P2. Expandir meta description

- Severidade: baixa. Fase: 3. Esforço: P. Impacto: médio (SEO). Responsável: SEO.
- Evidência: direta.
- Horizonte: médio prazo.
- Etapa: estrutura.
- Fonte: \`meta:description\`.
- Tipo de correção: marcação.
- Localização: \`<meta name="description">\` na URL auditada.
- Atual → alvo: Short desc → resumo de 140-160 caracteres.
- Por quê: Melhora a clareza nos resultados de busca.
- Correção: Reescreva a meta description.
- Decisão: nenhum.
- Exemplo:
\`\`\`html
<meta name="description" content="Resumo completo." />
\`\`\`
- Depende de: nenhum.
- Verificar: \`meta:description\` é \`pass\`.

## Nova auditoria

- \`searchunit audit "https://www.example.com/" --agent --silent\`
- P1: \`security:content-security-policy\` é \`pass\`.
- P2: \`meta:description\` é \`pass\`.

## Verificações

| Slug | Resultado | Evidência | Plano | Base | Nota |
| --- | --- | --- | --- | --- | --- |
| \`canonical\` | ok | direta | nenhum | regra | Canonical correta. |
| \`meta-length-uniqueness\` | problema | direta | P2 | regra | Meta description curta. |

## Search Console

Search Console não foi usado. Limitação de evidência: sem dados.

## Limites de evidência

Backlinks: sem dados. Não coletado.
Cortes: main completo, sitemap completo.
`;

interface RunOptions {
  md?: string;
  cli?: unknown;
  labels?: unknown;
  merged?: unknown;
  extraArgs?: string[];
}

function runFill(options: RunOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'su-fill-md-'));
  const mdPath = join(dir, 'audit-report.md');
  const cliPath = join(dir, 'cli-audit.json');
  const outPath = join(dir, 'audit-report.html');
  const args = ['--template', TEMPLATE, '--md', mdPath, '--cli', cliPath, '--out', outPath];

  writeFileSync(mdPath, options.md ?? EN_MD);
  writeFileSync(cliPath, JSON.stringify(options.cli ?? CLI));

  if (options.labels !== undefined) {
    const labelsPath = join(dir, 'labels.json');

    writeFileSync(
      labelsPath,
      typeof options.labels === 'string' ? options.labels : JSON.stringify(options.labels),
    );
    args.push('--labels', labelsPath);
  }

  if (options.merged !== undefined) {
    const mergedPath = join(dir, 'merged.json');

    writeFileSync(mergedPath, JSON.stringify(options.merged));
    args.push('--merged', mergedPath);
  }

  if (options.extraArgs) args.push(...options.extraArgs);

  const result = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', timeout: 10_000 });

  if (result.error) throw result.error;

  return {
    dir,
    mdPath,
    outPath,
    status: result.status,
    stderr: result.stderr,
    out: result.status === 0 ? readFileSync(outPath, 'utf8') : '',
    mdAfter: readFileSync(mdPath, 'utf8'),
  };
}

async function renderedDocument(out: string): Promise<Document> {
  const window = new Window({
    url: 'http://localhost/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
    },
  });

  window.document.write(out);
  await window.happyDOM.waitUntilComplete();

  return window.document as unknown as Document;
}

function readAuditData(out: string): Record<string, unknown> {
  const match = out.match(/<script type="application\/json" id="audit-data">([\s\S]*?)<\/script>/);

  if (!match) throw new Error('missing #audit-data');

  return JSON.parse(match[1]) as Record<string, unknown>;
}

describe('fill-audit-html inputs and validation', () => {
  test('rejects missing markdown file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'su-fill-missing-'));
    const cliPath = join(dir, 'cli.json');

    writeFileSync(cliPath, JSON.stringify(CLI));
    const res = spawnSync(
      'node',
      [
        SCRIPT,
        '--template',
        TEMPLATE,
        '--md',
        join(dir, 'none.md'),
        '--cli',
        cliPath,
        '--out',
        join(dir, 'out.html'),
      ],
      { encoding: 'utf8' },
    );

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('Missing markdown report');
  });

  test('rejects CLI JSON without command or scores', () => {
    const res = runFill({ cli: { url: 'https://www.example.com/' } });

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('CLI JSON needs command and scores');
  });

  test('rejects invalid labels.json', () => {
    const broken = { ...EN_LABELS, sections: {} };
    const res = runFill({ labels: broken });

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('Label map is not valid');
  });
});

describe('fill-audit-html 7-block executive layout', () => {
  test('renders the 7 focused sections and TOC links without legacy clutter', async () => {
    const res = runFill({ labels: EN_LABELS });

    expect(res.status).toBe(0);
    const doc = await renderedDocument(res.out);
    const sectionIds = [...doc.querySelectorAll('.main > section')].map((el) => el.id);

    expect(sectionIds).toEqual([
      'readiness',
      'signals',
      'diagnosis',
      'actions',
      'works',
      'technical',
      'limits',
    ]);

    const tocHrefs = [...doc.querySelectorAll('.toc a')].map((a) => a.getAttribute('href'));

    expect(tocHrefs).toEqual([
      '#readiness',
      '#signals',
      '#diagnosis',
      '#actions',
      '#works',
      '#technical',
      '#limits',
    ]);

    expect(doc.querySelector('#checks')).toBeNull();
    expect(doc.querySelector('#validation')).toBeNull();
    expect(doc.querySelector('#example')).toBeNull();
  });

  test('renders unified Action plan cards with Why, Fix, and collapsible Details (no code examples)', async () => {
    const res = runFill({ labels: EN_LABELS });

    expect(res.status).toBe(0);
    const doc = await renderedDocument(res.out);
    const cards = [...doc.querySelectorAll('#actions .action-card')];

    expect(cards).toHaveLength(2);
    expect(cards[0].id).toBe('p1');
    expect(cards[0].textContent).toContain('P1');
    expect(cards[0].textContent).toContain('Send Content-Security-Policy');
    expect(cards[0].textContent).toContain(
      'Without a policy, browsers allow scripts from any origin.',
    );

    const details = cards[0].querySelector('details.action-details');

    expect(details).not.toBeNull();
    expect(details!.hasAttribute('open')).toBe(false);
    expect(details!.textContent).toContain('absent');
    expect(details!.textContent).toContain('Content-Security-Policy present');
    expect(details!.textContent).toContain('Response headers of audited URL');

    // Code snippets stay in Markdown, not in the HTML action cards
    expect(cards[0].querySelector('pre')).toBeNull();
    expect(cards[0].textContent).not.toContain("default-src 'self'");
  });

  test('technical fold starts closed and opens when clicking a severity count filter link', async () => {
    const res = runFill({ labels: EN_LABELS });

    expect(res.status).toBe(0);
    const doc = await renderedDocument(res.out);
    const fold = doc.querySelector('#technical details.fold') as HTMLDetailsElement | null;

    expect(fold).not.toBeNull();
    expect(fold!.open).toBe(false);
    expect(fold!.textContent).toContain('Googlebot');
    expect(fold!.textContent).toContain('GPTBot');
    expect(fold!.textContent).toContain('X-Frame-Options');

    const failLink = doc.querySelector('a[data-filter="fail"]') as HTMLAnchorElement | null;

    expect(failLink).not.toBeNull();
    failLink!.click();
    expect(fold!.open).toBe(true);

    const visibleFindings = [...doc.querySelectorAll('[data-finding]')].filter(
      (node) => !(node as HTMLElement).hidden,
    );

    expect(visibleFindings).toHaveLength(1);
    expect(visibleFindings[0].textContent).toContain('Content-Security-Policy');
  });
});

describe('fill-audit-html Technical Appendix and Markdown enrichment', () => {
  test('appends Technical Appendix to audit-report.md idempotently', () => {
    const res = runFill({ labels: EN_LABELS });

    expect(res.status).toBe(0);
    expect(res.mdAfter).toContain('<!-- searchunit:technical-appendix -->');
    expect(res.mdAfter).toContain('## Technical Appendix');
    expect(res.mdAfter).toContain('Googlebot');
    expect(res.mdAfter).toContain('security:content-security-policy');

    // Running again on the enriched markdown must not duplicate the appendix
    const res2 = runFill({ md: res.mdAfter, labels: EN_LABELS });

    expect(res2.status).toBe(0);
    const matches = res2.mdAfter.match(/<!-- searchunit:technical-appendix -->/g) ?? [];

    expect(matches).toHaveLength(1);
  });

  test('skips Technical Appendix when --no-appendix is passed', () => {
    const res = runFill({ labels: EN_LABELS, extraArgs: ['--no-appendix'] });

    expect(res.status).toBe(0);
    expect(res.mdAfter).not.toContain('<!-- searchunit:technical-appendix -->');
  });

  test('resolves boolean securityHeaders values from matching security findings in appendix', () => {
    const cli = structuredClone(CLI) as typeof CLI & {
      discovery: typeof CLI.discovery & { securityHeaders: Record<string, unknown> };
      findings: Array<{ id: string; severity: string; title: string; detail: string }>;
    };
    cli.discovery.securityHeaders = {
      ...cli.discovery.securityHeaders,
      hsts: true,
    };
    cli.findings = [
      ...cli.findings,
      {
        id: 'security:strict-transport-security',
        severity: 'pass',
        title: 'strict-transport-security',
        detail: 'max-age=31536000; includeSubDomains',
      },
    ];

    const res = runFill({ cli, labels: EN_LABELS });

    expect(res.status).toBe(0);
    expect(res.mdAfter).toContain(
      '| Strict-Transport-Security | present | max-age=31536000; includeSubDomains |',
    );
  });
});

describe('fill-audit-html i18n, Brand authority, CSP, and previous-run compatibility', () => {
  test('renders Portuguese report with Brand authority computed from markdown', async () => {
    const res = runFill({ labels: PT_LABELS, md: PT_MD });

    expect(res.status).toBe(0);
    expect(res.out).toContain('<html lang="pt-BR">');
    expect(res.mdAfter).toContain('## Apêndice Técnico');

    const doc = await renderedDocument(res.out);

    expect(doc.querySelector('#signals')?.textContent).toContain('Sinais-chave');
    expect(doc.querySelector('#actions')?.textContent).toContain('Plano de ação');
    expect(doc.querySelector('#actions')?.textContent).toContain('Por quê');
    expect(doc.querySelector('#actions')?.textContent).toContain('O que fazer');
    expect(doc.querySelector('.reading')?.textContent).toContain('Autoridade de marca');
  });

  test('renders Spanish labels when ES_LABELS is provided', async () => {
    const res = runFill({ labels: ES_LABELS, md: EN_MD, extraArgs: ['--no-appendix'] });

    expect(res.status).toBe(0);
    expect(res.out).toContain('<html lang="es">');
    const doc = await renderedDocument(res.out);

    expect(doc.querySelector('#signals')?.textContent).toContain('Señales clave');
    expect(doc.querySelector('#actions')?.textContent).toContain('Plan de acción');
  });

  test('preserves self-contained CSP and escapes backticked markup', async () => {
    const res = runFill({ labels: EN_LABELS });

    expect(res.status).toBe(0);
    expect(res.out).toContain("default-src 'none'");
    expect(res.out).not.toContain('https://fonts.googleapis.com');
    const doc = await renderedDocument(res.out);

    expect(doc.querySelector('#actions')?.innerHTML).toContain(
      '<code>&lt;meta name="description"&gt;</code>',
    );
  });

  test('backfills factsHash from merged.json and round-trips with previous-run.mjs', () => {
    const merged = {
      checks: [
        { slug: 'canonical', basis: 'rule', factsHash: 'sha256:aaa111' },
        { slug: 'meta-length-uniqueness', basis: 'rule', factsHash: 'sha256:bbb222' },
      ],
    };
    const res = runFill({ labels: EN_LABELS, merged });

    expect(res.status).toBe(0);
    const embedded = readAuditData(res.out);

    expect(embedded.rulesVersion).toMatch(/^sha256:/);

    const runDir = mkdtempSync(join(tmpdir(), 'su-run-only-'));

    writeFileSync(join(runDir, 'audit-report.html'), res.out);
    const loaded = runPayload(runDir);

    expect(loaded).not.toBeNull();
    expect(loaded!.source).toBe('audit-report.html');
    expect(loaded!.lang).toBe('en');
    expect(loaded!.checks).toEqual([
      {
        slug: 'canonical',
        result: 'not observed',
        evidence: 'direct',
        plan: [],
        basis: 'rule',
        factsHash: 'sha256:aaa111',
        note: 'Canonical matches.',
      },
      {
        slug: 'meta-length-uniqueness',
        result: 'observed',
        evidence: 'direct',
        plan: ['p2'],
        basis: 'rule',
        factsHash: 'sha256:bbb222',
        note: 'Meta description is short.',
      },
    ]);
    expect(loaded!.items).toEqual([
      { title: 'CSP header is missing', severity: 'high' },
      { title: 'Meta description is too short', severity: 'low' },
    ]);
  });

  test('renders real CrUX, Lighthouse, Delta, impactScope, and intact Indexation URLs', async () => {
    const cliWithLab = {
      ...CLI,
      cruxApiKeyAvailable: true,
      discovery: {
        ...CLI.discovery,
        crux: {
          status: 'ok',
          results: [
            {
              url: 'https://www.example.com/',
              status: 'ok',
              url_data: {
                cwv_pass: true,
                metrics: {
                  largest_contentful_paint: { p75: 1920, rating: 'good' },
                  cumulative_layout_shift: { p75: 0.04, rating: 'good' },
                },
              },
            },
          ],
        },
      },
      lighthouse: {
        status: 'ok',
        formFactor: 'mobile',
        metrics: { lcpMs: 2150, cls: 0.05, tbtMs: 180 },
        failedAudits: [
          {
            id: 'render-blocking-resources',
            category: 'performance',
            title: 'Eliminate render-blocking resources',
            score: 0.4,
            displayValue: 'Potential savings of 350 ms',
          },
        ],
      },
    };
    const mdWithDelta = EN_MD.replace(
      'Previous run: none.\nDelta: none.',
      'Previous run: docs/searchunit-audit/2026-09-01_10-00/. Text hash matches.\nDelta: overview +4, geo +2, seo +5. page unchanged; extraction or scoring changed.',
    );

    const res = runFill({ cli: cliWithLab, md: mdWithDelta, labels: EN_LABELS });

    expect(res.status).toBe(0);
    // Technical Appendix has real CrUX and Lighthouse tables and uses Field header
    expect(res.mdAfter).toContain('| Field | Value |');
    expect(res.mdAfter).toContain('### CrUX');
    expect(res.mdAfter).toContain('| LCP | URL | 1920 ms | good |');
    expect(res.mdAfter).toContain('### Lighthouse');
    expect(res.mdAfter).toContain('| LCP | 2150 ms |');
    expect(res.mdAfter).toContain('render-blocking-resources');
    expect(res.mdAfter).toContain('| X-Frame-Options | present | DENY |');

    const doc = await renderedDocument(res.out);
    const signalsText = doc.querySelector('#signals')?.textContent ?? '';

    expect(signalsText).toContain('LCP 2150 ms · CLS 0.05 · TBT 180 ms');
    // Indexation does not truncate https://www.example.com/ at the first dot
    expect(signalsText).toContain('canonical https://www.example.com/');
    expect(signalsText).not.toMatch(/canonical https:\/\/www\b(?!\.)/);

    // Delta appears in reading context
    expect(doc.querySelector('.reading')?.textContent).toContain('overview +4, geo +2, seo +5');

    // impactScope appears in #actions badges
    const actionsText = doc.querySelector('#actions')?.textContent ?? '';

    expect(actionsText).toContain('low (security)');
    expect(actionsText).toContain('medium (SEO)');
  });

  test('preserves not-sampled sample rows and aligns GSC tables when an earlier subsection is None', async () => {
    const mdWithSampleAndGsc = EN_MD.replace(
      '- `primary`: https://www.example.com/, home, HTTP 200, SEO score 64.',
      '- `primary`: https://www.example.com/, home, HTTP 200, SEO score 64.\n- `canonical`: not sampled. Same URL as primary.',
    ).replace(
      'Search Console was not used. Evidence limitation: insufficient.',
      `Window 2026-09-01 to 2026-09-28 on sc-domain:example.com.

Audited URL:
| Query | Clicks | Impressions | Position |
| --- | --- | --- | --- |
| \`test platform\` | 42 | 900 | 3.2 |

Striking distance: None.

Inspections:
| URL | Verdict |
| --- | --- |
| https://www.example.com/ | PASS |`,
    );

    const res = runFill({ md: mdWithSampleAndGsc, labels: EN_LABELS });

    expect(res.status).toBe(0);
    const doc = await renderedDocument(res.out);
    const sampleText = doc.querySelector('#technical')?.textContent ?? '';

    expect(sampleText).toContain('canonical');
    expect(sampleText).toContain('not sampled. Same URL as primary.');
    expect(doc.querySelector('#signals')?.textContent).toContain('1 row');
  });

  test('renders localized GSC rows, CrUX p75 summary, verdict indexation, GSC tables, and recurrence in pt-BR', async () => {
    const cliWithCrux = {
      ...CLI,
      cruxApiKeyAvailable: true,
      discovery: {
        ...CLI.discovery,
        crux: {
          status: 'completed',
          results: [
            {
              url: 'https://www.example.com/',
              status: 'ok',
              url_data: {
                metrics: {
                  largest_contentful_paint: { p75: 1382, rating: 'good' },
                  interaction_to_next_paint: { p75: 179, rating: 'good' },
                  cumulative_layout_shift: { p75: 0.03, rating: 'good' },
                },
              },
            },
          ],
        },
      },
    };

    const ptMd = `# Auditoria GEO + SEO da página: https://www.example.com/

Data da auditoria: 2026-09-30
Alvo: https://www.example.com/
Escopo: página. 1 página pontuada.
Mercado: Brasil / Português (pt-BR)
Amostra: 1 URL.
Evidência usada: SearchUnit CLI.
Prontidão no CLI: 60 / 54 / 64 (Moderada / Abaixo da média / Moderada).
Faixa esperada: 65-85 para saas.
Autoridade de marca: não medida.
Este relatório não afirma resultado de posição, tráfego, receita ou citação.
Search Console: usado.
Confiança: média.
Execução anterior: docs/searchunit-audit/2026-09-29_10-00/. Hash do texto igual.
Variação: overview 0, geo 0, seo 0.
Consulta: test
Indexação: inspeção do Search Console. Veredito PASS, cobertura "Submitted and indexed".

| Componente | Nota | Peso | Evidência |
| --- | --- | --- | --- |
| Citabilidade por IA | 54 | 0.25 | direta |

## Cobertura da amostra

- \`primary\`: https://www.example.com/, home, HTTP 200, nota SEO 64.

URLs fora desta amostra não foram lidas.

## Recorrência

- \`security:content-security-policy\`: novo. Plano: P1.

### Mudanças de verificação

- item "Configurar CSP": média → baixa. correção: cabeçalho ausente sem falha direta.

## O que funciona

- \`http-status-robots\` (direta): Status 200.

## O que está errado

### Configurar Content-Security-Policy

- Severidade: média.
- Evidência: direta.
- Confiança: alta.
- Plano: P1
- Ids do CLI: \`security:content-security-policy\`
- Afetado: cabeçalhos.

Falta Content-Security-Policy.

## O que melhorar

Nenhum.

## Prioridade

1. Configurar Content-Security-Policy. Severidade: média. Confiança: alta. Plano: P1. Reduz XSS.

## Plano

### P1. Configurar Content-Security-Policy

- Severidade: média. Fase: 1. Esforço: P. Impacto: baixo (segurança). Responsável: dev.
- Evidência: direta.
- Horizonte: ganho rápido.
- Etapa: confiança.
- Fonte: \`security:content-security-policy\`.
- Tipo de correção: cabeçalho.
- Local: cabeçalhos HTTP.
- Atual → meta: ausente → presente.
- Por quê: Reduz risco de XSS.
- Correção: Configure CSP.
- Decisão: nenhum.
- Exemplo: não necessário.
- Depende de: nenhum.
- Verificar: \`security:content-security-policy\` é \`pass\`.

## Nova auditoria

- \`searchunit audit "https://www.example.com/" --agent --silent\`
- P1: \`security:content-security-policy\` é \`pass\`.

## Verificações

| Slug | Resultado | Evidência | Plano | Base | Observação |
| --- | --- | --- | --- | --- | --- |
| \`http-status-robots\` | ok | direta | nenhum | regra | Status 200. |

## Search Console

Propriedade \`sc-domain:example.com\`, janela de \`2026-09-01\` a \`2026-09-28\`.

URL auditada:

| Consulta | Cliques | Impressões | Posição |
| --- | --- | --- | --- |
| test | 10 | 200 | 1.2 |
| test br | 5 | 80 | 2.4 |

Perto do topo:

| Consulta | Cliques | Impressões | Posição |
| --- | --- | --- | --- |
| test perto | 1 | 24 | 5.25 |

Inspeções:

| Papel | Veredito | Cobertura | Observação |
| --- | --- | --- | --- |
| principal | PASS | Submitted and indexed | Indexação liberada (MOBILE). |

Erros por recorte:

Nenhum.

## Limites de evidência

Backlinks: sem dados.
Cortes: main completo. sitemap completo. links completo. outbound completo. headings completo. images completo. citability completo. llms completo. render ok. lighthouse skipped.
As notas de prontidão são os números do CLI.
`;

    const res = runFill({ cli: cliWithCrux, md: ptMd, labels: PT_LABELS });

    expect(res.status).toBe(0);
    const doc = await renderedDocument(res.out);
    const signalsText = doc.querySelector('#signals')?.textContent ?? '';

    expect(signalsText).toContain('2 linhas');
    expect(signalsText).not.toContain('rows');
    expect(signalsText).toContain(
      'Propriedade sc-domain:example.com, janela de 2026-09-01 a 2026-09-28.',
    );
    expect(signalsText).not.toContain('Nenhum.');
    expect(signalsText).toContain('PASS');
    expect(signalsText).toContain('LCP 1.382 ms · INP 179 ms · CLS 0,03');

    const technicalText = doc.querySelector('#technical')?.textContent ?? '';
    expect(technicalText).toContain('Search Console');
    expect(technicalText).toContain('test perto');
    expect(technicalText).toContain('5.25');
    expect(technicalText).toContain('Submitted and indexed');

    const recurrenceText = doc.querySelector('#recurrence')?.textContent ?? '';
    expect(recurrenceText).toContain('Recorrência');
    expect(recurrenceText).toContain('security:content-security-policy');
    expect(recurrenceText).toContain('Mudanças de verificação');
  });
});
