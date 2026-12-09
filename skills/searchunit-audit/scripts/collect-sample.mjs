import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isLoopbackUrl } from './audit-vocabulary.mjs';
import { pageKey } from './page-key.mjs';

// Runs the step 2 & step 3 deterministic collection in parallel:
// primary `audit` (unless --skip-audit), missing-tool check, context URL selection + `seo-check` pool,
// `previous-run.mjs`, optional Search Console (`gsc`), `prefill-checks.mjs`, `slice-payload.mjs`,
// and writes `$WORK/sample-manifest.json` + `$WORK/brief.md`.
const SKILL_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)));
const UNSAFE_URL_CHARS = /['"`$\\!;|&<>()\s\x00-\x1f\x7f]/;
const POLICY_SEGMENTS = new Set([
  'privacy',
  'privacy-policy',
  'privacidade',
  'politica-de-privacidade',
  'lgpd',
  'gdpr',
  'terms',
  'terms-of-service',
  'terms-of-use',
  'termos',
  'termos-de-uso',
  'condicoes',
]);
const TEMPLATE_CLASSES = [
  [
    'commercial',
    new Set([
      'product',
      'products',
      'shop',
      'store',
      'pricing',
      'checkout',
      'cart',
      'produto',
      'produtos',
      'loja',
      'sku',
    ]),
  ],
  [
    'article',
    new Set([
      'blog',
      'news',
      'article',
      'articles',
      'post',
      'posts',
      'story',
      'noticia',
      'noticias',
      'journal',
    ]),
  ],
  [
    'category',
    new Set([
      'category',
      'categories',
      'collection',
      'collections',
      'tag',
      'tags',
      'categoria',
      'categorias',
      'catalog',
      'catalogue',
    ]),
  ],
  ['about', new Set(['about', 'about-us', 'sobre', 'quem-somos'])],
  ['contact', new Set(['contact', 'contact-us', 'contato', 'fale-conosco'])],
];

function argValue(args, name) {
  const index = args.indexOf(name);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? null : value;
}

function hasFlag(args, name) {
  return args.includes(name);
}

/** Validates that an untrusted URL is http(s), on an allowed host, and free of shell characters. */
export function isSafeUrl(raw, allowedHosts) {
  if (typeof raw !== 'string' || raw === '' || UNSAFE_URL_CHARS.test(raw)) return false;

  try {
    const parsed = new URL(raw);

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    return allowedHosts.has(host);
  } catch {
    return false;
  }
}

function pathMatchesRule(pathWithQuery, rule) {
  if (!rule) return false;

  return pathWithQuery.startsWith(rule);
}

/**
 * True only when `raw_present` is true and the longest matching `User-agent: *` rule is site-wide `Disallow: /`.
 * Equal-length `Allow` wins; narrower `Disallow` paths are `restricted` and stay in the sample.
 */
export function isBlockedByWildcard(url, crawlerAccess) {
  if (crawlerAccess?.raw_present !== true) return false;

  const rules = crawlerAccess.wildcardRules;

  if (!rules) return false;

  let pathWithQuery;

  try {
    const parsed = new URL(url);

    pathWithQuery = `${parsed.pathname}${parsed.search}`;
  } catch {
    return false;
  }

  let bestAllow = -1;
  let bestDisallow = -1;
  let bestDisallowRule = '';

  for (const allow of rules.allow ?? []) {
    if (pathMatchesRule(pathWithQuery, allow) && allow.length > bestAllow) {
      bestAllow = allow.length;
    }
  }

  for (const disallow of rules.disallow ?? []) {
    if (pathMatchesRule(pathWithQuery, disallow) && disallow.length > bestDisallow) {
      bestDisallow = disallow.length;
      bestDisallowRule = disallow;
    }
  }

  if (bestDisallow < 0 || bestAllow >= bestDisallow) return false;

  return bestDisallowRule === '/';
}

/** First path segment that matches a known template class in `cli-facts.md#origin-facts`. */
export function templateClassOf(url) {
  try {
    const segments = new URL(url).pathname.toLowerCase().split('/').filter(Boolean);

    for (const seg of segments) {
      for (const [cls, set] of TEMPLATE_CLASSES) {
        if (set.has(seg)) return cls;
      }
    }

    return null;
  } catch {
    return null;
  }
}

function normalizedHost(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function sharedLeadingSegments(pathA, pathB) {
  const segsA = pathA.split('/').filter(Boolean);
  const segsB = pathB.split('/').filter(Boolean);
  let count = 0;

  while (count < segsA.length && count < segsB.length && segsA[count] === segsB[count]) {
    count += 1;
  }

  return count;
}

function pickSiblingCandidate(cli, primaryUrl, primaryKey, seenKeys, targetHosts) {
  const page = cli.discovery?.auditedPage ?? {};
  const pageKind = page.pageKind ?? cli.discovery?.pageKind ?? 'Undefined';
  const primaryClass = templateClassOf(primaryUrl);
  const sitemapUrls = cli.discovery?.sitemap?.urls ?? [];
  const internalLinks = page.internalLinks ?? [];
  const primaryPath = (() => {
    try {
      return new URL(primaryUrl).pathname;
    } catch {
      return '/';
    }
  })();

  const isEligible = (href) =>
    isSafeUrl(href, targetHosts) &&
    !seenKeys.has(pageKey(href)) &&
    !isBlockedByWildcard(href, cli.discovery?.crawlerAccess);

  if (pageKind !== 'Undefined' && primaryClass != null) {
    const peer = sitemapUrls.find(
      (entry) => templateClassOf(entry?.loc) === primaryClass && isEligible(entry.loc),
    );

    if (peer) return { url: peer.loc, note: null };
  }

  const rankedLinks = internalLinks
    .map((link, index) => ({ href: link?.href, index }))
    .filter((entry) => isEligible(entry.href))
    .map((entry) => {
      const path = new URL(entry.href).pathname;

      return {
        ...entry,
        cls: templateClassOf(entry.href),
        shared: path !== primaryPath ? sharedLeadingSegments(primaryPath, path) : -1,
      };
    })
    .filter((entry) => entry.shared >= 0);

  if (pageKind === 'Undefined') {
    rankedLinks.sort((a, b) => b.shared - a.shared || a.index - b.index);

    if (rankedLinks[0]) {
      return { url: rankedLinks[0].href, note: 'chosen from internalLinks, pageKind Undefined.' };
    }

    return { url: null, note: 'not sampled, pageKind Undefined.' };
  }

  const classInLinks = rankedLinks.find((entry) => entry.cls === primaryClass);

  if (classInLinks) {
    return { url: classInLinks.href, note: null };
  }

  const anyClassPeerInSample = sitemapUrls.some(
    (entry) => templateClassOf(entry?.loc) === primaryClass && seenKeys.has(pageKey(entry.loc)),
  );

  if (anyClassPeerInSample && rankedLinks[0]) {
    rankedLinks.sort((a, b) => b.shared - a.shared || a.index - b.index);

    return { url: rankedLinks[0].href, note: 'chosen from internalLinks, class already sampled.' };
  }

  return { url: null, note: 'not sampled, no template peer.' };
}

function pickPolicyCandidate(cli, seenKeys, targetHosts) {
  const page = cli.discovery?.auditedPage ?? {};
  const candidates = [
    ...(page.internalLinks ?? []).map((link) => link?.href),
    ...(cli.discovery?.sitemap?.urls ?? []).map((entry) => entry?.loc),
  ];

  for (const raw of candidates) {
    if (!isSafeUrl(raw, targetHosts) || seenKeys.has(pageKey(raw))) continue;
    if (isBlockedByWildcard(raw, cli.discovery?.crawlerAccess)) continue;

    try {
      const segments = new URL(raw).pathname.toLowerCase().split('/').filter(Boolean);

      if (segments.some((seg) => POLICY_SEGMENTS.has(seg))) return raw;
    } catch {
      // Ignore malformed URLs.
    }
  }

  return null;
}

/**
 * Selects context URLs to fetch with `seo-check` following `references/sample.md#context-urls`.
 * Returns `{ candidates: [{ role, url }], skipped: [{ role, note }] }`.
 */
export function selectContextCandidates(cli, { contrastUrl = null } = {}) {
  const page = cli.discovery?.auditedPage ?? {};
  const primaryUrl = page.url ?? cli.url;
  const primaryKey = pageKey(primaryUrl);
  const targetHost = normalizedHost(primaryUrl);
  const targetHosts = new Set(targetHost ? [targetHost] : []);
  const crawlerAccess = cli.discovery?.crawlerAccess;
  const seenKeys = new Set([primaryKey]);
  const candidates = [];
  const skipped = [];

  const tryAdd = (role, raw, hosts = targetHosts) => {
    if (typeof raw !== 'string' || raw === '') return false;

    if (!isSafeUrl(raw, hosts)) {
      if (normalizedHost(raw) === targetHost || hosts !== targetHosts) {
        skipped.push({ role, note: 'skipped, unsafe URL.' });
      }

      return false;
    }

    const key = pageKey(raw);

    if (seenKeys.has(key)) return false;

    if (hosts === targetHosts && isBlockedByWildcard(raw, crawlerAccess)) {
      skipped.push({ role, note: 'skipped, blocked by robots.txt.' });

      return false;
    }

    seenKeys.add(key);
    candidates.push({ role, url: raw });

    return true;
  };

  tryAdd('canonical', page.canonicalUrl);

  let hreflangCount = 0;

  for (const entry of page.hreflangLinks ?? []) {
    if (hreflangCount >= 3) break;
    if (tryAdd('hreflang', entry?.href)) hreflangCount += 1;
  }

  try {
    const parsed = new URL(primaryUrl);

    if (parsed.pathname !== '/' || parsed.search !== '') {
      tryAdd('homepage', `${parsed.origin}/`);
    }
  } catch {
    // Skip malformed primary URL.
  }

  const sibling = pickSiblingCandidate(cli, primaryUrl, primaryKey, seenKeys, targetHosts);

  if (sibling.url) {
    tryAdd('sibling', sibling.url);
    if (sibling.note) skipped.push({ role: 'sibling', note: sibling.note });
  } else if (sibling.note) {
    skipped.push({ role: 'sibling', note: sibling.note });
  }

  for (const authorUrl of page.author?.urls ?? []) {
    if (tryAdd('author', authorUrl)) break;
  }

  const paginationTarget = (() => {
    try {
      const parsed = new URL(primaryUrl);
      const pageQuery = Number(parsed.searchParams.get('page') ?? 0);
      const pathPageMatch = parsed.pathname.match(/\/page\/(\d+)\/?$/i);
      const pathPage = pathPageMatch ? Number(pathPageMatch[1]) : 0;
      const isLaterPage = pageQuery > 1 || pathPage > 1;

      if (isLaterPage && page.pagination?.prev) return page.pagination.prev;

      return page.pagination?.next ?? null;
    } catch {
      return page.pagination?.next ?? null;
    }
  })();

  tryAdd('pagination', paginationTarget);
  tryAdd('breadcrumb', page.breadcrumbParent);
  tryAdd('policy', pickPolicyCandidate(cli, seenKeys, targetHosts));

  if (contrastUrl) {
    const normalizedContrast = /^[a-z][a-z0-9+.-]*:\/\//i.test(contrastUrl)
      ? contrastUrl
      : `https://${contrastUrl}`;
    const contrastHost = normalizedHost(normalizedContrast);

    tryAdd('contrast', normalizedContrast, new Set(contrastHost ? [contrastHost] : []));
  }

  return { candidates, skipped };
}

/** Extracts `{ entity, host, sameAs }` from the primary `audit` so the brand worker needs no `jq` read. */
export function extractBrandTarget(cli) {
  const host = normalizedHost(cli.discovery?.auditedPage?.url ?? cli.url ?? '');
  const blocks = cli.discovery?.auditedPage?.structuredData?.blocks ?? [];
  const org = blocks.find(
    (b) => b?.type === 'Organization' && typeof b?.name === 'string' && b.name.trim() !== '',
  );
  const sameAs = [
    ...new Set(
      blocks
        .flatMap((b) => (Array.isArray(b?.sameAs) ? b.sameAs : b?.sameAs ? [b.sameAs] : []))
        .filter((u) => typeof u === 'string' && u.trim() !== ''),
    ),
  ];

  return {
    entity: org ? org.name.trim() : host,
    host,
    sameAs,
  };
}

/** Determines whether missing Lighthouse or Chrome require asking the user before proceeding. */
export function detectMissingTools(cli, { wantsPerformance = false } = {}) {
  const missing = [];
  const page = cli.discovery?.auditedPage ?? {};
  const renderReason = cli.discovery?.renderedPage?.reason;
  const lhReason = cli.lighthouse?.reason;

  if (renderReason === 'chrome-missing') {
    const needed = Boolean(page.jsRenderingRisk?.isLikelyCsr) || (page.wordCount ?? 0) < 120;

    missing.push({
      tool: 'chrome',
      reason: 'chrome-missing',
      needed,
      install: cli.discovery?.renderedPage?.install ?? null,
    });
  }

  if (lhReason === 'binary-missing' || lhReason === 'chrome-missing') {
    const hasCrux =
      Boolean(cli.cruxApiKeyAvailable) && (cli.discovery?.crux?.results?.length ?? 0) > 0;
    const needed = !hasCrux || wantsPerformance;

    missing.push({
      tool: 'lighthouse',
      reason: lhReason,
      needed,
      install: cli.lighthouse?.install ?? null,
    });
  }

  return missing;
}

function runCommand(
  binParts,
  args,
  { stdoutFile = null, stderrFile = null, cwd = process.cwd() } = {},
) {
  return new Promise((resolvePromise) => {
    const [cmd, ...prefixArgs] = binParts;
    const child = spawn(cmd, [...prefixArgs, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    const outChunks = [];
    const errChunks = [];

    child.stdout.on('data', (chunk) => outChunks.push(chunk));
    child.stderr.on('data', (chunk) => errChunks.push(chunk));
    child.on('error', (error) => {
      const errText = error.message;

      if (stderrFile) writeFileSync(stderrFile, `${errText}\n`);
      resolvePromise({ code: 1, stdout: '', stderr: errText });
    });
    child.on('close', (code) => {
      const stdout = Buffer.concat(outChunks).toString('utf8');
      const stderr = Buffer.concat(errChunks).toString('utf8');

      if (stdoutFile) writeFileSync(stdoutFile, stdout);
      if (stderrFile) writeFileSync(stderrFile, stderr);
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function resolveBinary(explicitBin, workspace) {
  if (explicitBin) return explicitBin.split(/\s+/).filter(Boolean);

  const localEntry = join(workspace, 'src', 'index.ts');

  if (existsSync(localEntry)) {
    return ['bun', localEntry];
  }

  const check = await runCommand(['searchunit'], ['--help']);

  if (check.code === 0) return ['searchunit'];

  return ['npx', '--yes', '@searchunit/cli'];
}

async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const index = cursor;

      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());

  await Promise.all(runners);

  return results;
}

function readJsonSafe(path) {
  if (!existsSync(path)) return null;

  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function buildContextSummary(role, url, jsonPath, errPath) {
  const data = readJsonSafe(jsonPath);

  if (data?.discovery?.auditedPage == null) {
    const errLine = existsSync(errPath)
      ? (readFileSync(errPath, 'utf8')
          .split('\n')
          .find((l) => l.trim()) ?? 'fetch failed')
      : 'fetch failed';

    return {
      role,
      url,
      file: basename(jsonPath),
      status: 'blocked',
      httpStatus: null,
      finalUrl: url,
      template: null,
      wordCount: null,
      seoScore: null,
      error: errLine,
    };
  }

  const page = data.discovery.auditedPage;

  return {
    role,
    url,
    file: basename(jsonPath),
    status: 'ok',
    httpStatus: page.statusCode ?? null,
    finalUrl: page.url ?? url,
    template: page.pageKind ?? data.discovery?.pageKind ?? 'Undefined',
    wordCount: page.wordCount ?? null,
    byteLength: page.byteLength ?? null,
    seoScore: data.scores?.overall ?? null,
  };
}

/** Formats `$WORK/brief.md` from the collected manifest, context facts, and previous-run diff. */
export function buildBriefMarkdown({
  work,
  runDir,
  url,
  market = 'inferred',
  lang = 'en',
  businessType = 'Undefined',
  goal = 'inferred',
  binLabel,
  cli,
  manifest,
  contextFacts,
  previousDiff,
}) {
  const page = cli.discovery?.auditedPage ?? {};
  const lines = [
    `# SearchUnit Audit Brief`,
    '',
    `- Run directory: ${runDir}`,
    `- Work directory: ${work}`,
    `- Target URL: ${url}`,
    `- Market: ${market}`,
    `- Language: ${lang}`,
    `- Business type: ${businessType}`,
    `- Conversion goal: ${goal}`,
    `- CLI binary: ${binLabel}`,
    `- Primary JSON: ${join(work, 'cli-audit.json')}`,
    `- Audit scope: ${JSON.stringify(cli.discovery?.auditScope ?? null)}`,
    `- pageKind: ${page.pageKind ?? cli.discovery?.pageKind ?? 'Undefined'}`,
    `- siteType: ${page.siteType ?? cli.discovery?.siteType ?? 'Undefined'}`,
    `- CLI scores: overview=${cli.kindScores?.overview?.value ?? null}, geo=${cli.kindScores?.geo?.value ?? null}, seo=${cli.kindScores?.seo?.value ?? null}`,
    `- robots.txt: ${page.robotsStatus ?? 'missing'}${page.robotsFetchError ? ` (${page.robotsFetchError})` : ''}`,
    `- sitemap: ${cli.discovery?.sitemap?.fetchStatus ?? 'missing'} (listed=${cli.discovery?.sitemap?.audited_url_listed ?? false}, coverage=${cli.discovery?.sitemap?.coverage ?? 'complete'}, filesRead=${cli.discovery?.sitemap?.filesRead ?? 0})`,
    `- llms.txt: ${cli.discovery?.llmsTxt?.fetchStatus ?? 'missing'}${cli.discovery?.llmsTxt?.fetchError ? ` (${cli.discovery.llmsTxt.fetchError})` : ''}`,
  ];

  for (const tool of manifest.missingTools ?? []) {
    lines.push(
      `- ${tool.tool === 'chrome' ? 'Chrome' : 'Lighthouse'}: ${tool.state ?? 'not installed'} (${tool.reason})`,
    );
  }

  lines.push('', '## Sample', '');
  lines.push(
    `- primary: ${page.url ?? cli.url}, template=${page.pageKind ?? 'Undefined'}, HTTP ${page.statusCode ?? '?'}, bytes=${page.byteLength ?? '?'}, words=${page.wordCount ?? '?'}, SEO=${cli.kindScores?.seo?.value ?? '?'}`,
  );

  for (const entry of manifest.contexts ?? []) {
    lines.push(
      `- ${entry.role}: ${entry.finalUrl} (${entry.file}), template=${entry.template ?? '?'}, HTTP ${entry.httpStatus ?? entry.status}, bytes=${entry.byteLength ?? '?'}, words=${entry.wordCount ?? '?'}, SEO=${entry.seoScore ?? '?'}`,
    );
  }

  for (const skip of manifest.skipped ?? []) {
    lines.push(`- ${skip.role}: ${skip.note}`);
  }

  lines.push('', '## Context & History', '');
  lines.push(
    `- gsc: ${manifest.gsc?.status ?? 'not used'}${manifest.gsc?.reason ? ` (${manifest.gsc.reason})` : ''}`,
  );

  if (contextFacts?.query) {
    lines.push(
      `- Query: ${contextFacts.query.assumed ? 'assumption. ' : ''}${contextFacts.query.value} (source: ${contextFacts.query.source})`,
    );
  }

  if (contextFacts?.indexation) {
    lines.push(`- Indexation: ${JSON.stringify(contextFacts.indexation)}`);
  }

  if (previousDiff == null) {
    lines.push('- Previous run: none.');
    lines.push('- Delta: none.');
    lines.push('- Recurrence: not measured.');
  } else {
    lines.push(
      `- Previous run: ${previousDiff.dir} hash=${previousDiff.hash}, before=${previousDiff.readiness?.before?.overview}/${previousDiff.readiness?.before?.geo}/${previousDiff.readiness?.before?.seo}`,
    );
    lines.push(
      `- Delta: overview ${previousDiff.delta?.overview ?? 0}, geo ${previousDiff.delta?.geo ?? 0}, seo ${previousDiff.delta?.seo ?? 0} (${previousDiff.cause})`,
    );
  }

  lines.push('- brand: not measured.');
  lines.push('- brand queries: none.');

  return `${lines.join('\n')}\n`;
}

async function runGscCollection(binParts, work, primaryUrl, contextUrls) {
  if (isLoopbackUrl(primaryUrl)) {
    return { status: 'not used', reason: 'bad-url' };
  }

  const check = await runCommand(binParts, ['gsc', 'check', '--agent', '--silent'], {
    stderrFile: join(work, 'gsc-check.err'),
  });

  if (check.code !== 0 || !/\bready\b/i.test(check.stdout)) {
    const reasonMatch = check.stdout.match(
      /\b(token-missing|token-invalid|scopes-not-readonly|gsc-scope-missing|quota-project-invalid|quota-project-missing|credentials-invalid|no-property|bad-url|http-error)\b/,
    );

    return { status: 'not used', reason: reasonMatch?.[1] ?? 'gsc-not-ready' };
  }

  const urls = [primaryUrl, ...contextUrls].slice(0, 9);
  const perfOut = join(work, 'gsc-performance.json');
  const inspectOut = join(work, 'gsc-inspect.json');

  await Promise.all([
    runCommand(binParts, ['gsc', ...urls, '--agent', '--silent', '-o', perfOut], {
      stderrFile: join(work, 'gsc-performance.err'),
    }),
    runCommand(binParts, ['gsc', 'inspect', ...urls, '--agent', '--silent', '-o', inspectOut], {
      stderrFile: join(work, 'gsc-inspect.err'),
    }),
  ]);

  const perf = readJsonSafe(perfOut);

  return {
    status: perf?.status === 'ok' ? 'used' : 'not used',
    reason: perf?.reason ?? null,
    siteUrl: perf?.siteUrl ?? null,
  };
}

function findCannibalUrl(work, primaryUrl, seenKeys, crawlerAccess, targetHosts) {
  const perf = readJsonSafe(join(work, 'gsc-performance.json'));
  const pairs = perf?.queryPages?.rows ?? [];
  const primaryKey = pageKey(primaryUrl);
  const queriesWithPrimary = new Set(
    pairs.filter((row) => pageKey(row?.keys?.[1]) === primaryKey).map((row) => row?.keys?.[0]),
  );

  for (const row of pairs.slice(0, 50)) {
    const query = row?.keys?.[0];
    const pageUrl = row?.keys?.[1];

    if (!queriesWithPrimary.has(query)) continue;
    if (!isSafeUrl(pageUrl, targetHosts)) continue;
    if (seenKeys.has(pageKey(pageUrl)) || isBlockedByWildcard(pageUrl, crawlerAccess)) continue;

    return pageUrl;
  }

  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const url = argValue(args, '--url');
  const work = argValue(args, '--work');
  const runDir = argValue(args, '--run');
  const lang = argValue(args, '--lang') ?? 'en';

  if (url == null || work == null || runDir == null) {
    process.stderr.write(
      'Usage: collect-sample.mjs --url <url> --work <$WORK> --run <$RUN> --lang <tag> [--bin <cmd>] [--query <q>] [--contrast <url>] [--market <m>] [--business-type <t>] [--goal <g>] [--wants-performance] [--skip-audit] [--tool-decision <json>] [--concurrency 4]\n',
    );
    process.exitCode = 1;

    return;
  }

  mkdirSync(work, { recursive: true });
  mkdirSync(runDir, { recursive: true });

  const binParts = await resolveBinary(argValue(args, '--bin'), process.cwd());
  const binLabel = binParts.join(' ');
  const cliOut = join(work, 'cli-audit.json');
  const cliMd = join(work, 'cli-audit.md');
  const cliErr = join(work, 'cli-audit.err');

  if (!hasFlag(args, '--skip-audit')) {
    await runCommand(binParts, ['audit', url, '--agent', '--silent', '-o', cliOut], {
      stdoutFile: cliMd,
      stderrFile: cliErr,
    });
  }

  const mdEmpty = !existsSync(cliMd) || readFileSync(cliMd, 'utf8').trim() === '';

  if (mdEmpty && !existsSync(cliOut)) {
    const errText = existsSync(cliErr) ? readFileSync(cliErr, 'utf8') : '';
    const isSizeCap = errText.includes('Response body exceeds the configured size cap');
    const firstErr = errText.split('\n').find((line) => line.trim() !== '');
    const stopBody = isSizeCap
      ? '# GEO + SEO Page Audit\n\nThe audit did not read the page. Fetch error: the response body exceeds the size cap (default 2 MiB). Rerun with `--max-bytes` to read the body and get blocker `oversized_html`.\n'
      : `# GEO + SEO Page Audit\n\nThe audit did not run. The chosen CLI returned empty stdout.\nCLI error: ${firstErr ? JSON.stringify(firstErr.trim()) : 'none.'}\n`;

    writeFileSync(join(runDir, 'audit-report.md'), stopBody);
    process.stdout.write(
      `${JSON.stringify({ status: 'stopped', reason: isSizeCap ? 'size-cap' : 'empty-stdout', work })}\n`,
    );

    return;
  }

  const cli = readJsonSafe(cliOut);

  if (cli == null) {
    process.stderr.write(`Cannot read ${cliOut}\n`);
    process.exitCode = 1;

    return;
  }

  const missingTools = detectMissingTools(cli, {
    wantsPerformance: hasFlag(args, '--wants-performance'),
  });
  const decisionArg = argValue(args, '--tool-decision');

  if (missingTools.some((t) => t.needed) && decisionArg == null) {
    process.stdout.write(
      `${JSON.stringify({ status: 'needs-tool-decision', missingTools, work })}\n`,
    );

    return;
  }

  const toolStates = decisionArg ? JSON.parse(decisionArg) : {};

  for (const tool of missingTools) {
    tool.state = toolStates[tool.tool] ?? (tool.needed ? 'declined' : 'not installed');
  }

  const primaryUrl = cli.discovery?.auditedPage?.url ?? cli.url ?? url;
  const targetHost = normalizedHost(primaryUrl);
  const targetHosts = new Set(targetHost ? [targetHost] : []);
  const { candidates, skipped } = selectContextCandidates(cli, {
    contrastUrl: argValue(args, '--contrast'),
  });
  const concurrency = Math.max(1, Number(argValue(args, '--concurrency') ?? 4));
  let seoIndex = 0;

  const fetchSeo = async ({ role, url: targetUrl }) => {
    seoIndex += 1;
    const idx = seoIndex;
    const jsonPath = join(work, `cli-seo-${idx}.json`);
    const errPath = join(work, `cli-seo-${idx}.err`);

    await runCommand(binParts, ['seo-check', targetUrl, '--agent', '--silent', '-o', jsonPath], {
      stderrFile: errPath,
    });

    return buildContextSummary(role, targetUrl, jsonPath, errPath);
  };

  const contexts = await mapPool(candidates, concurrency, fetchSeo);
  const canonicalEntry = contexts.find((c) => c.role === 'canonical' && c.status === 'ok');
  const seenKeys = new Set([pageKey(primaryUrl), ...contexts.map((c) => pageKey(c.url))]);

  if (canonicalEntry) {
    const canJson = readJsonSafe(join(work, canonicalEntry.file));
    const can2 = canJson?.discovery?.auditedPage?.canonicalUrl;

    if (
      isSafeUrl(can2, targetHosts) &&
      !seenKeys.has(pageKey(can2)) &&
      !isBlockedByWildcard(can2, cli.discovery?.crawlerAccess)
    ) {
      seenKeys.add(pageKey(can2));
      contexts.push(await fetchSeo({ role: 'canonical-2', url: can2 }));
    }
  }

  const runFolderName = basename(runDir);
  const runRoot = resolve(runDir, '..');
  const prevCliOut = join(work, 'previous-cli-audit.json');
  const prevChecksOut = join(work, 'previous-checks.json');

  const [, gsc] = await Promise.all([
    runCommand(
      [process.execPath],
      [
        join(SKILL_DIR, 'scripts', 'previous-run.mjs'),
        '--root',
        runRoot,
        '--url',
        primaryUrl,
        '--exclude',
        runFolderName,
        '--out',
        prevCliOut,
        '--checks-out',
        prevChecksOut,
        '--cli',
        cliOut,
      ],
    ),
    runGscCollection(
      binParts,
      work,
      primaryUrl,
      contexts.filter((c) => c.role !== 'contrast').map((c) => c.finalUrl),
    ),
  ]);

  if (gsc.status === 'used') {
    const cannibalUrl = findCannibalUrl(
      work,
      primaryUrl,
      seenKeys,
      cli.discovery?.crawlerAccess,
      targetHosts,
    );

    if (cannibalUrl) {
      contexts.push(await fetchSeo({ role: 'cannibal', url: cannibalUrl }));
    }
  }

  const labelsRes = await runCommand(
    [process.execPath],
    [join(SKILL_DIR, 'scripts', 'labels.mjs'), '--lang', lang, '--work', work],
  );

  if (labelsRes.code !== 0) {
    process.stderr.write(labelsRes.stderr || `labels.mjs failed with code ${labelsRes.code}\n`);
    process.exitCode = 1;

    return;
  }

  const queryArg = argValue(args, '--query');
  const prefillArgs = [join(SKILL_DIR, 'scripts', 'prefill-checks.mjs'), '--cli', cliOut];

  if (queryArg) prefillArgs.push('--query', queryArg);

  const prefillRes = await runCommand([process.execPath], prefillArgs);

  if (prefillRes.code !== 0) {
    process.stderr.write(
      prefillRes.stderr || `prefill-checks.mjs failed with code ${prefillRes.code}\n`,
    );
    process.exitCode = 1;

    return;
  }

  const sliceRes = await runCommand(
    [process.execPath],
    [join(SKILL_DIR, 'scripts', 'slice-payload.mjs'), '--work', work],
  );

  if (sliceRes.code !== 0) {
    process.stderr.write(
      sliceRes.stderr || `slice-payload.mjs failed with code ${sliceRes.code}\n`,
    );
    process.exitCode = 1;

    return;
  }

  const contextFacts = readJsonSafe(join(work, 'context-facts.json'));
  const previousDiff = readJsonSafe(join(work, 'previous-diff.json'));
  const manifest = {
    url: primaryUrl,
    bin: binLabel,
    missingTools,
    contexts,
    skipped,
    gsc,
  };

  writeFileSync(join(work, 'sample-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(
    join(work, 'brief.md'),
    buildBriefMarkdown({
      work,
      runDir,
      url: primaryUrl,
      market: argValue(args, '--market') ?? 'inferred',
      lang,
      businessType:
        argValue(args, '--business-type') ??
        cli.discovery?.auditedPage?.siteType ??
        cli.discovery?.siteType ??
        'Undefined',
      goal: argValue(args, '--goal') ?? 'inferred',
      binLabel,
      cli,
      manifest,
      contextFacts,
      previousDiff,
    }),
  );

  process.stdout.write(
    `${JSON.stringify({
      status: 'ok',
      work,
      run: runDir,
      bin: binLabel,
      contexts: contexts.length,
      gsc: gsc.status,
      previousRun: previousDiff?.dir ?? null,
      brandTarget: extractBrandTarget(cli),
      slice: readJsonSafeFromText(sliceRes.stdout),
    })}\n`,
  );
}

function readJsonSafeFromText(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    process.stderr.write(`collect-sample failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
