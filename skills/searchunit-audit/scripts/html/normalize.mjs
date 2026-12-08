// Normalizes raw CLI + prose payloads into the view model consumed by render.mjs.

const GROUP = {
  'critical-blocker': 'Critical blockers',
  'security-headers': 'Security headers',
  'llms-full': 'llms-full.txt',
  llms: 'llms.txt',
  crawlers: 'Crawlers',
  citability: 'Citability',
  platform: 'Platform',
  content: 'Content',
  discover: 'Discover',
  speakable: 'Speakable',
  meta: 'Meta',
};

const SEVERITY_TONE = {
  fail: 'fail',
  warn: 'warn',
  pass: 'ok',
  info: 'info',
};

export function createNormalizer(ctx) {
  const { LOCALE, RUN, UI, safeHref, t, tokenWord, fieldName, formatNum } = ctx;

  function scoreText(value) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) return t('no score');
    return String(Math.round(Number(value)));
  }

  function clampPct(value) {
    const n = Number(value);
    if (Number.isNaN(n)) return 0;
    return Math.max(0, Math.min(100, n));
  }

  function groupLabel(source) {
    const name = String(source || 'other');
    if (name === 'schema' || name.startsWith('schema:')) return t('Schema');
    if (GROUP[name]) return t(GROUP[name]);
    const text = name.replaceAll(/[-_]/g, ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function catalogRole(bot, findings) {
    const row = (findings || []).find((item) => item && item.id === `crawlers:${bot}`);
    const detail = String((row && row.detail) || '');
    const match = detail.match(/\((search|training|assistant)\)\s*$/);

    return match ? match[1] : 'other';
  }

  function crawlerState(status) {
    if (status === 'allowed') return [t('allowed'), 'ok'];
    if (status === 'blocked') return [t('blocked'), 'fail'];
    return [status || t('no status'), ''];
  }

  function optionalYesNo(value) {
    if (value === true) return t('yes');
    if (value === false) return t('no');
    return null;
  }

  function formattedNumber(value) {
    return value != null ? formatNum(value) : null;
  }

  function authorValue(author) {
    if (author.hasAuthor) return (author.names || []).join(', ') || t('present');
    if (author.hasAuthor === false) return t('absent');
    return null;
  }

  function keep(rows) {
    return rows.filter(
      (row) => row && row.value !== null && row.value !== undefined && row.value !== '',
    );
  }

  function mapPage(page, discovery) {
    if (!page) return null;
    const headings = page.headings || {};
    const h1 = Array.isArray(headings.h1) ? headings.h1.filter(Boolean).join('; ') : '';
    const signals = page.contentSignals || {};
    const images = page.images || {};
    const dates = page.dates || {};
    const author = page.author || {};
    const risk = page.jsRenderingRisk || {};
    return keep([
      { label: t('Final URL'), value: page.url },
      { label: t('Status'), value: page.statusCode },
      { label: t('Bytes'), value: formattedNumber(page.byteLength) },
      { label: t('Page type'), value: discovery.pageKind },
      { label: t('Site type'), value: discovery.siteType },
      { label: t('Title'), value: page.title },
      { label: t('Meta description'), value: page.metaDescription },
      {
        label: t('H1'),
        value: h1 || (headings.h1ElementCount ? t('element with no text') : null),
      },
      { label: t('Canonical'), value: page.canonicalUrl },
      { label: t('Robots'), value: page.effectiveRobotsDirective || page.robotsDirective },
      { label: t('Language'), value: page.lang },
      { label: t('Viewport'), value: optionalYesNo(page.viewport) },
      { label: t('Words'), value: formattedNumber(page.wordCount) },
      {
        label: t('H2 / H3'),
        value:
          headings.h2Count != null
            ? `${formatNum(headings.h2Count)} / ${formatNum(headings.h3Count)}`
            : null,
      },
      {
        label: t('Paragraphs, lists, tables'),
        value:
          signals.paragraphs != null
            ? `${formatNum(signals.paragraphs)}, ${formatNum(signals.lists)}, ${formatNum(signals.tables)}`
            : null,
      },
      {
        label: t('Images missing alt'),
        value:
          images.total != null
            ? t('{a} of {b}', { a: formatNum(images.missingAlt), b: formatNum(images.total) })
            : null,
      },
      {
        label: t('Dates'),
        value:
          dates.published || dates.modified
            ? [dates.published, dates.modified].filter(Boolean).join(', ')
            : t('absent'),
      },
      { label: t('Author'), value: authorValue(author) },
      { label: t('Client-rendered'), value: optionalYesNo(risk.isLikelyCsr) },
      { label: t('Reason'), value: risk.isLikelyCsr ? risk.reason : null },
    ]);
  }

  /* Response headers: [shown name, securityHeaders key, security finding id]. */
  const SECURITY_HEADERS = [
    ['Strict-Transport-Security', 'hsts', 'strict-transport-security'],
    ['Content-Security-Policy', 'csp', 'content-security-policy'],
    ['X-Frame-Options', 'x_frame', 'x-frame-options'],
    ['X-Content-Type-Options', 'x_content_type', 'x-content-type-options'],
    ['Referrer-Policy', 'referrer_policy', 'referrer-policy'],
    ['X-Robots-Tag', 'x_robots_tag', 'x-robots-tag'],
    ['Permissions-Policy', 'permissions_policy', 'permissions-policy'],
    ['Cross-Origin-Opener-Policy', 'cross_origin_opener_policy', 'cross-origin-opener-policy'],
    [
      'Cross-Origin-Embedder-Policy',
      'cross_origin_embedder_policy',
      'cross-origin-embedder-policy',
    ],
    [
      'Cross-Origin-Resource-Policy',
      'cross_origin_resource_policy',
      'cross-origin-resource-policy',
    ],
  ];

  /* One row per header. The tone follows the matching security finding, so the table and Findings agree. Without a finding, present is ok and absent is a note. */
  function mapHeaders(headers, findings) {
    if (!headers) return null;
    const byId = new Map((findings || []).map((finding) => [finding.id, finding]));
    return SECURITY_HEADERS.map(([name, key, id]) => {
      const raw = headers[key];
      const present = raw === true || (typeof raw === 'string' && raw !== '');
      const finding = byId.get(`security:${id}`);
      const tone = finding ? SEVERITY_TONE[finding.severity] || 'info' : present ? 'ok' : 'info';
      const value =
        typeof raw === 'string' && raw !== '' ? raw : present ? finding?.detail || null : null;
      return { name, present, value, tone };
    });
  }

  function overallPair(scores) {
    return { value: scores.overall, label: scores.label, band: scores.band };
  }

  function headlineFor(report) {
    const pair = overallPair(report.scores);
    if (report.command === 'seo-check') return { ...pair, caption: t('SEO score') };
    if (report.command === 'geo-check') return { ...pair, caption: t('GEO score') };
    return { ...pair, caption: t('Overall readiness') };
  }

  function kindOrOverall(report, kind) {
    if (report.command === `${kind}-check`) return overallPair(report.scores);
    const row = report.kindScores?.[kind];
    if (!row) return null;
    return { value: row.value, label: row.label, band: row.band };
  }

  function llmsFullIssues(findings) {
    const finding = (findings || []).find((item) => item.id === 'llms-full:full_syntax');
    if (!finding || !finding.detail) return [];
    const issues = [];
    for (const match of String(finding.detail).matchAll(/lines? ([\d, ]+): ([a-z_]+)/g)) {
      for (const line of match[1].split(',')) {
        const n = Number(line.trim());
        if (Number.isInteger(n) && n > 0) issues.push({ code: match[2], line: n, text: null });
      }
    }
    return issues;
  }

  function componentName(row) {
    const runName = RUN?.enums?.component?.[row.component];

    if (runName) return runName;
    if (UI && UI[`component:${row.component}`]) return tokenWord('component', row.component);

    return row.display_name || row.component;
  }

  function mapProfile(profile) {
    if (!profile) return null;

    return keep([
      { label: t('Domain'), value: profile.domain },
      { label: t('Apex'), value: profile.apex },
      { label: t('Subdomain'), value: optionalYesNo(profile.isSubdomain) },
      {
        label: t('Profile URL'),
        value: profile.profileUrl,
        href: safeHref(profile.profileUrl),
      },
    ]);
  }

  function sitemapStatus(sitemap) {
    if (sitemap.fetchStatus) return tokenWord('sitemap', sitemap.fetchStatus);

    return sitemap.present ? t('present') : t('absent');
  }

  function mapSitemap(sitemap) {
    if (!sitemap) return null;

    return keep([
      { label: t('Status'), value: sitemapStatus(sitemap) },
      { label: t('URLs'), value: formattedNumber(sitemap.url_count) },
      { label: t('Audited URL listed'), value: optionalYesNo(sitemap.audited_url_listed) },
      { label: t('Lastmod'), value: sitemap.audited_url_lastmod },
    ]);
  }

  function mapLlms(status, llms) {
    if (!status) return null;

    return keep([
      { label: t('Status'), value: tokenWord('llms', status) },
      { label: t('URL'), value: llms.url },
      { label: t('Title'), value: optionalYesNo(llms.has_title) },
      { label: t('Links'), value: formattedNumber(llms.link_count) },
      { label: t('Links to this page'), value: optionalYesNo(llms.linksToAuditedUrl) },
    ]);
  }

  function mapLlmsFull(llms, findings) {
    const full = llms.full_version;

    if (!full || !full.url) return null;

    return {
      url: full.url,
      exists: full.exists === true,
      // The payload list when the CLI writes it, else the lines named in the syntax finding (old payloads).
      listed: Array.isArray(llms.full_issues),
      issues: Array.isArray(llms.full_issues)
        ? llms.full_issues.filter((issue) => issue && issue.code)
        : llmsFullIssues(findings),
    };
  }

  function mapRedirects(redirects) {
    if (!redirects) return null;

    return keep([
      { label: t('Hops'), value: formattedNumber(redirects.chain_length) },
      { label: t('HTTP to HTTPS'), value: optionalYesNo(redirects.http_to_https) },
      { label: t('www normalized'), value: optionalYesNo(redirects.www_normalized) },
      { label: t('Chain'), value: (redirects.redirect_chain || []).join(', ') },
    ]);
  }

  function fromCli(report) {
    const discovery = report.discovery || {};
    const page = discovery.auditedPage || null;
    const headline = headlineFor(report);
    const seo = kindOrOverall(report, 'seo');
    const geo = kindOrOverall(report, 'geo');
    const llms = discovery.llmsTxt || {};
    const sitemap = discovery.sitemap || null;
    const profile = mapProfile(report.googleProfile);

    return {
      example: false,
      command: report.command,
      url: report.url || discovery.auditedUrl || '',
      fetchedAt: report.fetchedAt || '',
      headline,
      seo,
      geo,
      confidence: report.scores.confidence || '',
      evidenceQuality: report.scores.evidence_quality || '',
      // True only when field data reached the score. The key alone does not prove it.
      cruxAvailable: cruxHasFieldData(discovery.crux),
      cruxFacts: cruxFacts(
        discovery.crux,
        report.cruxApiKeyAvailable,
        report.url || discovery.auditedUrl,
      ),
      context: keep([
        { label: t('Command'), value: report.command },
        { label: t('Pages in discovery'), value: discovery.pagesSampled },
        { label: t('Evidence'), value: 'SearchUnit CLI' },
        { label: t('Search Console'), value: t('not in this JSON') },
      ]),
      breakdown: (report.scores.breakdown || []).map((row) => ({
        component: row.component,
        name: componentName(row),
        score: row.score,
        weight: row.weight,
        evidence: row.evidence_type,
      })),
      blockers: report.blockers || [],
      wrong: null,
      improve: null,
      priority: null,
      findings: report.findings || [],
      actions: null,
      sample: null,
      sampleSentence: '',
      page: page ? mapPage(page, discovery) : null,
      sitemap: mapSitemap(sitemap),
      llms: mapLlms(discovery.llms_txt_status, llms),
      llmsDetail: discovery.llmsTxt ? { issues: llms.issues || [], links: llms.links || [] } : null,
      llmsFull: mapLlmsFull(llms, report.findings),
      sitemapUrls: sitemap ? sitemap.urls || [] : null,
      lighthouse: report.lighthouse || null,
      render: discovery.renderedPage || null,
      httpsReadiness: discovery.httpsReadiness || null,
      structuredData: page
        ? { ...(page.structuredData || {}), markup: page.markupFormats || null }
        : null,
      citability: page ? page.citability || null : null,
      outline: page && page.headings ? page.headings.outline || [] : null,
      images: page ? page.images || null : null,
      pageLinks: page
        ? { internal: page.internalLinks || [], outbound: page.outboundLinks || [] }
        : null,
      linkStatus:
        discovery.linkStatus && discovery.linkStatus.status === 'completed'
          ? discovery.linkStatus
          : null,
      redirects: mapRedirects(discovery.redirects),
      crux: mapCrux(discovery.crux, report.cruxApiKeyAvailable, report.url || discovery.auditedUrl),
      cruxMetrics: mapCruxMetrics(discovery.crux),
      crawlers: (discovery.crawlerAccess?.crawlers || []).map((entry) => ({
        bot: entry.bot,
        status: entry.status,
        role: catalogRole(entry.bot, report.findings),
      })),
      headers: mapHeaders(discovery.securityHeaders, report.findings),
      profile,
      gsc: t('This JSON has no Search Console data. The audit continues without that source.'),
      limits: null,
      multimodal: '',
      measurement: null,
      reputation: null,
      validation: null,
    };
  }

  const CWV_KEYS = [
    'largest_contentful_paint',
    'interaction_to_next_paint',
    'cumulative_layout_shift',
  ];

  function hasCoreVitals(record) {
    if (!record || !record.metrics) return false;
    return CWV_KEYS.some((key) => {
      const rating = record.metrics[key] && record.metrics[key].rating;
      return Boolean(rating) && rating !== 'unknown';
    });
  }

  /** True only when CrUX field Core Web Vitals reached the technical score. */
  function cruxHasFieldData(crux) {
    return (crux && crux.results ? crux.results : []).some(
      (r) => hasCoreVitals(r.url_data) || hasCoreVitals(r.origin_data),
    );
  }

  /* Loopback hosts (AGENTS.md): localhost, *.localhost, 127.0.0.0/8, and ::1. */
  function isLoopback(url) {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return (
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        /^127\.\d+\.\d+\.\d+$/.test(host) ||
        host === '[::1]'
      );
    } catch {
      return null;
    }
  }

  /** Why CrUX is in or out of the score, as labeled values: status token, field data, key, loopback, and error codes. */
  function cruxFacts(crux, keyAvailable, url) {
    return keep([
      { label: t('Status'), value: crux ? tokenWord('crux', crux.status || '') : t('absent') },
      { label: t('Field data'), value: optionalYesNo(cruxHasFieldData(crux)) },
      {
        label: t('CrUX key'),
        value: optionalYesNo(typeof keyAvailable === 'boolean' ? keyAvailable : null),
      },
      { label: t('Loopback'), value: optionalYesNo(isLoopback(url)) },
      {
        label: t('Error codes'),
        value: Array.isArray(crux?.errorCodes) ? crux.errorCodes.join(', ') : '',
      },
    ]);
  }

  /* Field metrics the page lists: [CrUX keys, short name, unit, p75 good up to, p75 poor above]. Google thresholds. */
  const CRUX_METRICS = [
    [['largest_contentful_paint'], 'LCP', 'ms', 2500, 4000],
    [['interaction_to_next_paint'], 'INP', 'ms', 200, 500],
    [['cumulative_layout_shift'], 'CLS', '', 0.1, 0.25],
    [['first_contentful_paint'], 'FCP', 'ms', 1800, 3000],
    [['time_to_first_byte', 'experimental_time_to_first_byte'], 'TTFB', 'ms', 800, 1800],
  ];
  const CRUX_TONE = { good: 'ok', needs_improvement: 'warn', poor: 'fail' };

  function cruxValue(value, unit) {
    return unit ? `${formatNum(Math.round(value))} ${unit}` : formatNum(value);
  }

  /* The rating the CLI wrote, or the one the thresholds give when the CLI wrote none. */
  function cruxRating(metric, good, poor) {
    if (CRUX_TONE[metric.rating]) return metric.rating;
    const value = Number(metric.p75);
    if (!Number.isFinite(value)) return 'unknown';
    if (value <= good) return 'good';
    return value <= poor ? 'needs_improvement' : 'poor';
  }

  /* One row per field metric with a p75, URL-level data first, then origin-level data. */
  function mapCruxMetrics(crux) {
    const first = crux ? (crux.results || [])[0] : null;
    if (!first) return [];
    const rows = [];
    for (const [scope, record] of [
      ['url', first.url_data],
      ['origin', first.origin_data],
    ]) {
      const metrics = (record && record.metrics) || {};
      for (const [keys, name, unit, good, poor] of CRUX_METRICS) {
        const metric = keys.map((key) => metrics[key]).find((m) => m && m.p75 != null);
        if (!metric) continue;
        const rating = cruxRating(metric, good, poor);
        rows.push({
          name,
          scope,
          value: cruxValue(metric.p75, unit),
          target: `≤ ${cruxValue(good, unit)}`,
          rating,
          tone: CRUX_TONE[rating] || 'info',
        });
      }
    }
    return rows;
  }

  function cruxDate(part) {
    if (!part || !part.year) return '';
    const date = new Date(Date.UTC(part.year, (part.month || 1) - 1, part.day || 1));
    return new Intl.DateTimeFormat(LOCALE || 'en', {
      dateStyle: 'medium',
      timeZone: 'UTC',
    }).format(date);
  }

  function mapCrux(crux, keyAvailable, url) {
    if (!crux && keyAvailable == null) return null;
    const rows = cruxFacts(crux, keyAvailable, url);
    const first = crux ? (crux.results || [])[0] : null;
    if (!first) return keep(rows);
    rows.push({ label: t('URL'), value: first.url });
    rows.push({ label: t('Result'), value: tokenWord('crux', first.status) });
    for (const [label, record] of [
      [t('Core Web Vitals on the URL'), first.url_data],
      [t('Core Web Vitals on the origin'), first.origin_data],
    ]) {
      if (record && record.cwv_pass != null) {
        rows.push({ label, value: record.cwv_pass ? t('pass') : t('fail') });
      }
    }
    const period = (first.url_data || first.origin_data || {}).collection_period;
    if (period && period.firstDate && period.lastDate) {
      rows.push({
        label: t('Collection period'),
        value: t('{a} to {b}', { a: cruxDate(period.firstDate), b: cruxDate(period.lastDate) }),
      });
    }
    return keep(rows);
  }

  function applyProse(base, prose) {
    if (!prose || typeof prose !== 'object' || Array.isArray(prose)) return base;
    for (const [key, value] of Object.entries(prose)) {
      if (value === undefined || value === null) continue;
      base[key] = value;
    }
    base.example = false;
    return base;
  }

  function normalize(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('shape');
    if (input.kind === 'searchunit-audit-fill' && input.cli) {
      const doc = applyProse(fromCli(input.cli), input.prose);

      if (input.prose && Array.isArray(input.prose.context))
        doc.context = contextRows(input.prose.context);
      doc.componentWeights = input.componentWeights ?? input.kbWeights;
      doc.brandWeight = input.brandWeight;

      return doc;
    }
    if (input.kind === 'searchunit-presentation' && input.headline && input.url) return input;
    if (
      (input.command === 'audit' ||
        input.command === 'seo-check' ||
        input.command === 'geo-check') &&
      input.scores
    ) {
      return fromCli(input);
    }
    throw new Error('shape');
  }

  /* Prose context rows: `{ key, value }` takes the run map field name; a legacy `{ label, value }` keeps its label. */
  function contextRows(rows) {
    return keep(
      rows
        .filter((row) => row && typeof row === 'object')
        .map((row) => ({
          label: row.key ? fieldName(row.key, row.key) : row.label || '',
          value: row.value,
        })),
    );
  }

  return { normalize, scoreText, clampPct, crawlerState, groupLabel, keep };
}
