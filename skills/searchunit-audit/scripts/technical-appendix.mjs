import { readFileSync, writeFileSync } from 'node:fs';
import { builtInLabels } from './labels.mjs';
import { stripTechnicalAppendix } from './parse-audit-md.mjs';

const APPENDIX_MARKER = '<!-- searchunit:technical-appendix -->';

const CRUX_METRIC_LABELS = [
  [['largest_contentful_paint'], 'LCP', 'ms'],
  [['interaction_to_next_paint'], 'INP', 'ms'],
  [['cumulative_layout_shift'], 'CLS', ''],
  [['first_contentful_paint'], 'FCP', 'ms'],
  [['time_to_first_byte', 'experimental_time_to_first_byte'], 'TTFB', 'ms'],
];

const LH_METRIC_LABELS = [
  ['lcpMs', 'LCP', 'ms'],
  ['fcpMs', 'FCP', 'ms'],
  ['inpMs', 'INP', 'ms'],
  ['tbtMs', 'TBT', 'ms'],
  ['cls', 'CLS', ''],
];

function cell(value) {
  return String(value ?? '—')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function mdTable(headers, rows) {
  if (!rows.length) return '';

  const head = `| ${headers.map(cell).join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${row.map(cell).join(' | ')} |`);

  return [head, sep, ...body].join('\n');
}

function ui(labels, key, fallback = key) {
  return labels?.ui?.[key] ?? fallback;
}

function renderCruxRows(crux, labels) {
  const first = crux?.results?.[0];

  if (!first) return [];

  const rows = [];

  for (const [scopeLabel, record] of [
    [ui(labels, 'URL'), first.url_data],
    [ui(labels, 'Origin'), first.origin_data],
  ]) {
    const metrics = record?.metrics ?? {};

    for (const [keys, name, unit] of CRUX_METRIC_LABELS) {
      const metric = keys.map((k) => metrics[k]).find((m) => m && m.p75 != null);

      if (!metric) continue;

      const value = unit ? `${Math.round(Number(metric.p75))} ${unit}` : String(metric.p75);

      rows.push([name, scopeLabel, value, metric.rating ?? '—']);
    }
  }

  return rows;
}

function renderPageAndLab(cli, labels) {
  const d = cli?.discovery ?? {};
  const page = d.auditedPage ?? {};
  const lines = [];
  const rows = [
    [ui(labels, 'Status'), page.statusCode],
    [ui(labels, 'Final URL'), page.finalUrl ?? cli.url],
    [ui(labels, 'Title'), page.title],
    [ui(labels, 'Meta description'), page.metaDescription],
    [ui(labels, 'Canonical'), page.canonicalUrl],
    [ui(labels, 'Language'), page.lang],
    [ui(labels, 'Words'), page.wordCount],
    ['robots.txt', page.robotsStatus],
    ['sitemap', d.sitemap?.fetchStatus],
    ['llms.txt', d.llmsTxt?.fetchStatus],
  ].filter(([, val]) => val !== undefined && val !== null && val !== '');

  if (rows.length) {
    lines.push(`### ${ui(labels, 'Page extract')}\n`);
    lines.push(mdTable([ui(labels, 'Field'), ui(labels, 'Value')], rows));
  }

  const cruxRows = renderCruxRows(d.crux, labels);

  if (cruxRows.length) {
    lines.push(`\n### CrUX\n`);
    lines.push(
      mdTable([ui(labels, 'Metric'), ui(labels, 'Data'), 'p75', ui(labels, 'Rating')], cruxRows),
    );
  }

  const lh = cli?.lighthouse;

  if (lh && lh.status === 'ok') {
    const lhRows = LH_METRIC_LABELS.filter(([key]) => lh.metrics?.[key] != null).map(
      ([key, label, unit]) => [
        label,
        unit ? `${Math.round(Number(lh.metrics[key]))} ${unit}` : String(lh.metrics[key]),
      ],
    );

    if (lhRows.length) {
      lines.push(`\n### ${ui(labels, 'Lighthouse')}\n`);
      lines.push(mdTable([ui(labels, 'Metric'), ui(labels, 'Value')], lhRows));
    }

    if (Array.isArray(lh.failedAudits) && lh.failedAudits.length > 0) {
      const auditRows = lh.failedAudits.map((a) => [
        a.category ?? '—',
        `\`${a.id}\``,
        a.title ?? '—',
        a.displayValue ?? '—',
      ]);

      lines.push(
        `\n${mdTable([ui(labels, 'Category'), 'ID', ui(labels, 'Title'), ui(labels, 'Value')], auditRows)}`,
      );
    }
  }

  if (d.renderedPage?.status) {
    lines.push(`\n### ${ui(labels, 'Chrome render')}\n`);
    lines.push(
      `- ${ui(labels, 'Status')}: \`${d.renderedPage.status}\`${d.renderedPage.reason ? ` (\`${d.renderedPage.reason}\`)` : ''}`,
    );
  }

  return lines.join('\n');
}

function renderCrawlers(cli, labels) {
  const crawlers = cli?.discovery?.crawlerAccess?.crawlers ?? [];

  if (!crawlers.length) return '';

  const rows = crawlers.map((c) => [c.bot ?? c.name, c.status]);

  return `### ${ui(labels, 'Crawlers')}\n\n${mdTable(
    [ui(labels, 'Agent', 'Bot'), ui(labels, 'Status')],
    rows,
  )}`;
}

const SECURITY_HEADER_NAMES = {
  hsts: 'Strict-Transport-Security',
  csp: 'Content-Security-Policy',
  x_frame: 'X-Frame-Options',
  x_content_type: 'X-Content-Type-Options',
  referrer_policy: 'Referrer-Policy',
  x_robots_tag: 'X-Robots-Tag',
  permissions_policy: 'Permissions-Policy',
  cross_origin_opener_policy: 'Cross-Origin-Opener-Policy',
  cross_origin_embedder_policy: 'Cross-Origin-Embedder-Policy',
  cross_origin_resource_policy: 'Cross-Origin-Resource-Policy',
};

function headerValue(value, finding) {
  if (typeof value === 'string' && value !== '') return value;
  if (value === true) return finding?.detail || 'true';
  return '—';
}

function renderSecurityHeaders(cli, labels) {
  const headers = cli?.discovery?.securityHeaders ?? {};
  const entries = Object.entries(headers).filter(([, v]) => v !== undefined);

  if (!entries.length) return '';

  const findingsById = new Map((cli?.findings ?? []).map((f) => [f.id, f]));
  const rows = entries.map(([k, v]) => {
    const name = SECURITY_HEADER_NAMES[k] ?? k;
    const finding = findingsById.get(`security:${name.toLowerCase()}`);

    return [name, v ? ui(labels, 'present') : ui(labels, 'absent'), headerValue(v, finding)];
  });

  return `### ${ui(labels, 'Security')}\n\n${mdTable(
    [ui(labels, 'Header'), ui(labels, 'Status'), ui(labels, 'Value')],
    rows,
  )}`;
}

function renderFindings(cli, labels) {
  const findings = cli?.findings ?? [];

  if (!findings.length) return '';

  const rows = findings.map((f) => [f.severity, `\`${f.id}\``, f.title, f.detail]);

  return `### ${ui(labels, 'Findings')}\n\n${mdTable(
    [ui(labels, 'Severity'), 'ID', ui(labels, 'Title'), ui(labels, 'Detail')],
    rows,
  )}`;
}

/**
 * Renders the Technical Appendix markdown block purely from `cli-audit.json` and `labels.json`.
 */
export function renderTechnicalAppendix(cli, labels = builtInLabels('en')) {
  const L = labels ?? builtInLabels('en');
  const title = L.sections?.technicalAppendix ?? 'Technical Appendix';
  const parts = [
    renderPageAndLab(cli, L),
    renderCrawlers(cli, L),
    renderSecurityHeaders(cli, L),
    renderFindings(cli, L),
  ].filter(Boolean);

  return `${APPENDIX_MARKER}\n## ${title}\n\n${parts.join('\n\n')}\n`;
}

/**
 * Appends (or replaces) the Technical Appendix at the end of `mdPath`. Idempotent.
 */
export function appendTechnicalAppendix(mdPath, cli, labels = builtInLabels('en')) {
  const raw = readFileSync(mdPath, 'utf8');
  const clean = stripTechnicalAppendix(raw, labels);
  const appendix = renderTechnicalAppendix(cli, labels);

  writeFileSync(mdPath, `${clean}\n\n${appendix}`);
}
