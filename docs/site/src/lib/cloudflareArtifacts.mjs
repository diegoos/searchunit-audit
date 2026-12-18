// @ts-check
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE_ORIGIN = 'https://docs.searchunit.io';

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://www.google-analytics.com https://www.googletagmanager.com",
  "font-src 'self' data:",
  "connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com https://cloudflareinsights.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

const PLAIN_TEXT_PATHS = ['/robots.txt', '/llms.txt', '/llms-full.txt'];

const LONG_CACHE_PATHS = [
  '/favicon.ico',
  '/favicon.svg',
  '/favicon-96x96.png',
  '/apple-touch-icon.png',
  '/web-app-manifest-192x192.png',
  '/web-app-manifest-512x512.png',
  '/social-1200.png',
];

const HEADERS_FILE = [
  '/*',
  '  Cache-Control: public, max-age=21600',
  '  X-Frame-Options: DENY',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
  '  Cross-Origin-Opener-Policy: same-origin',
  '  Cross-Origin-Resource-Policy: same-origin',
  `  Content-Security-Policy: ${CSP}`,
  '  Link: </llms.txt>; rel="describedby"; type="text/plain", </sitemap-index.xml>; rel="sitemap"; type="application/xml"',
  ...PLAIN_TEXT_PATHS.flatMap((assetPath) => [
    '',
    assetPath,
    '  Content-Type: text/plain; charset=utf-8',
  ]),
  '',
  '/_astro/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  ...LONG_CACHE_PATHS.flatMap((assetPath) => [
    '',
    assetPath,
    '  Cache-Control: public, max-age=31536000',
  ]),
  '',
].join('\n');

const REDIRECTS_FILE = `/ /about/ 301
/pt-br/ /pt-br/about/ 301
/0.0.1/ /0.0.1/about/ 301
/pt-br/0.0.1/ /pt-br/0.0.1/about/ 301
`;

const AI_CRAWLERS = [
  'Googlebot',
  'Bingbot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'PerplexityBot',
  'GPTBot',
  'ClaudeBot',
  'Google-Extended',
  'anthropic-ai',
  'Applebot-Extended',
  'Amazonbot',
  'CCBot',
  'Bytespider',
  'cohere-ai',
];

const ROBOTS_TXT = [
  'User-agent: *',
  'Allow: /',
  'Content-Signal: ai-train=yes, search=yes, ai-input=yes',
  '',
  ...AI_CRAWLERS.flatMap((bot) => [`User-agent: ${bot}`, 'Allow: /', '']),
  `Sitemap: ${SITE_ORIGIN}/sitemap-index.xml`,
  '',
].join('\n');

const ARCHIVED_URL_RE = /^https:\/\/docs\.searchunit\.io\/(?:pt-br\/)?\d+\.\d+\.\d+\//;

/**
 * @typedef {{
 *   slug: string;
 *   url: string;
 *   mdUrl: string;
 *   sourcePath: string;
 *   markdown: string | null;
 *   title: string;
 *   description: string;
 *   lang: 'en' | 'pt-BR';
 *   headings: string[];
 *   excerpt: string;
 * }} DocMeta
 */

/** @param {string} raw @param {string} key */
function readFrontmatterValue(raw, key) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);

  if (!match) return '';

  const lines = match[1].split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`${key}:`));

  if (start === -1) return '';

  const inline = lines[start].slice(key.length + 1).trim();

  if (inline && inline !== '|' && inline !== '>') {
    return inline.replace(/^['"]|['"]$/g, '');
  }

  const parts = [];

  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];

    if (/^[A-Za-z0-9_-]+:/.test(line)) break;

    const trimmed = line.trim();

    if (trimmed) parts.push(trimmed);
  }

  return parts.join(' ').replace(/^['"]|['"]$/g, '');
}

/** @param {string} markdown */
function extractHeadingsAndExcerpt(markdown) {
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const headings = [...body.matchAll(/^#{1,3}\s+(.+)$/gm)].map((m) => m[1].trim()).filter(Boolean);
  const plain = body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_`[\]()>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { headings, excerpt: plain.slice(0, 600) };
}

/** @param {string} root @param {string} [prefix] @returns {Promise<string[]>} */
async function collectDocFiles(root, prefix = '') {
  const entries = await readdir(path.join(root, prefix), { withFileTypes: true });
  /** @type {string[]} */
  const files = [];

  for (const entry of entries) {
    const rel = prefix ? path.posix.join(prefix, entry.name) : entry.name;

    if (entry.isDirectory()) {
      if (/^\d+\.\d+\.\d+$/.test(entry.name)) continue;

      files.push(...(await collectDocFiles(root, rel)));
      continue;
    }

    if (!/\.(md|mdx)$/.test(entry.name)) continue;
    if (rel === '404.md' || rel === 'pt-br/404.md') continue;

    files.push(rel);
  }

  return files.sort();
}

/** @param {string} filePath */
function gitLastMod(filePath) {
  try {
    const out = execFileSync('git', ['log', '-1', '--format=%cs', '--', filePath], {
      encoding: 'utf8',
    }).trim();

    if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
  } catch {
    // Fallback below when git history is unavailable.
  }

  return new Date().toISOString().slice(0, 10);
}

/** @param {string} docsRoot @param {string} distDir */
async function buildDocsMetadata(docsRoot, distDir) {
  const files = await collectDocFiles(docsRoot);
  /** @type {DocMeta[]} */
  const docs = [];

  for (const rel of files) {
    const sourcePath = path.join(docsRoot, rel);
    const raw = await readFile(sourcePath, 'utf8');
    const slug = rel.replace(/\.(md|mdx)$/, '').replace(/\/index$/, '');
    const lang = slug.startsWith('pt-br/') ? 'pt-BR' : 'en';
    const mdRelPath = `${slug}.md`;
    const builtMdPath = path.join(distDir, mdRelPath);
    const markdown = existsSync(builtMdPath) ? await readFile(builtMdPath, 'utf8') : null;
    const { headings, excerpt } = extractHeadingsAndExcerpt(markdown ?? raw);
    const title = readFrontmatterValue(raw, 'title') || slug;
    const description = readFrontmatterValue(raw, 'description');

    docs.push({
      slug,
      url: `${SITE_ORIGIN}/${slug}/`,
      mdUrl: `${SITE_ORIGIN}/${mdRelPath}`,
      sourcePath,
      markdown,
      title,
      description,
      lang,
      headings,
      excerpt,
    });
  }

  return docs;
}

/** @param {DocMeta[]} docs @param {string} heading */
function formatLlmsSection(docs, heading) {
  if (docs.length === 0) return [];

  const lines = [`## ${heading}`, ''];

  for (const doc of docs) {
    const suffix = doc.description ? `: ${doc.description}` : '';
    lines.push(`- [${doc.title}](${doc.mdUrl})${suffix}`);
  }

  lines.push('');

  return lines;
}

/** @param {DocMeta[]} docs */
function buildLlmsTxt(docs) {
  const en = docs.filter((doc) => doc.lang === 'en');
  const pt = docs.filter((doc) => doc.lang === 'pt-BR');
  const startSlugs = new Set(['about', 'quick-start', 'installation']);
  const start = en.filter((doc) => startSlugs.has(doc.slug));
  const guides = en.filter((doc) => doc.slug.startsWith('guides/'));
  const reference = en.filter((doc) => doc.slug.startsWith('reference/'));
  const changelog = en.filter((doc) => doc.slug === 'changelog');

  return [
    '# SearchUnit CLI',
    '',
    '> Local SEO and GEO page-audit CLI (`@searchunit/cli`) for one public URL or a localhost dev server over static HTTP. Requires Node.js >=22.19.0, needs no account, and outputs tables, Markdown, HTML, or JSON.',
    '',
    `Full documentation in one file: ${SITE_ORIGIN}/llms-full.txt`,
    `Agent search endpoint: ${SITE_ORIGIN}/.well-known/search?q={query}`,
    '',
    ...formatLlmsSection(start, 'Start'),
    ...formatLlmsSection(guides, 'Guides'),
    ...formatLlmsSection(reference, 'Reference'),
    ...formatLlmsSection(changelog, 'Changelog'),
    ...formatLlmsSection(pt, 'Português (pt-BR)'),
  ].join('\n');
}

/** @param {string} markdown */
function demoteHeadings(markdown) {
  let inFence = false;

  return markdown
    .split(/\r?\n/)
    .map((line) => {
      if (/^```/.test(line.trimStart())) {
        inFence = !inFence;

        return line;
      }

      if (inFence) return line;

      return line.replace(/^(#{1,5})(\s+)/, '$1#$2');
    })
    .join('\n');
}

/** @param {DocMeta[]} docs */
function buildLlmsFullTxt(docs) {
  const sections = ['# SearchUnit CLI — Full Documentation', '', `Source: ${SITE_ORIGIN}/`, ''];

  for (const doc of docs) {
    if (doc.lang !== 'en' || doc.markdown === null) continue;

    const body = demoteHeadings(doc.markdown.trim());
    sections.push(`---\n\nURL: ${doc.url}\nMarkdown: ${doc.mdUrl}\n\n${body}\n`);
  }

  return sections.join('\n');
}

/** @param {string} distDir @param {DocMeta[]} docs */
async function rewriteSitemap(distDir, docs) {
  const sitemapPath = path.join(distDir, 'sitemap-0.xml');

  if (!existsSync(sitemapPath)) return;

  const fallbackDate = new Date().toISOString().slice(0, 10);
  const lastModByUrl = new Map(docs.map((doc) => [doc.url, gitLastMod(doc.sourcePath)]));
  const xml = await readFile(sitemapPath, 'utf8');
  const cleaned = xml.replace(/<url>([\s\S]*?)<\/url>/g, (full, inner) => {
    const locMatch = inner.match(/<loc>(.*?)<\/loc>/);

    if (!locMatch) return full;

    const loc = locMatch[1];

    if (loc.includes('/404/') || ARCHIVED_URL_RE.test(loc)) return '';
    if (inner.includes('<lastmod>')) return full;

    const lastmod = lastModByUrl.get(loc) ?? fallbackDate;

    return `<url>${inner}<lastmod>${lastmod}</lastmod></url>`;
  });

  await writeFile(sitemapPath, cleaned, 'utf8');
}

/** @type {import('astro').AstroIntegration} */
export const cloudflareArtifacts = {
  name: 'cloudflare-artifacts',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const distDir = fileURLToPath(dir);
      const docsRoot = path.resolve(distDir, '..', 'src', 'content', 'docs');
      const docs = await buildDocsMetadata(docsRoot, distDir);
      const searchIndex = docs.map((doc) => ({
        url: doc.url,
        mdUrl: doc.mdUrl,
        title: doc.title,
        description: doc.description,
        lang: doc.lang,
        headings: doc.headings,
        excerpt: doc.excerpt,
      }));

      await Promise.all([
        writeFile(path.join(distDir, '_headers'), HEADERS_FILE, 'utf8'),
        writeFile(path.join(distDir, '_redirects'), REDIRECTS_FILE, 'utf8'),
        writeFile(path.join(distDir, 'robots.txt'), ROBOTS_TXT, 'utf8'),
        writeFile(path.join(distDir, 'llms.txt'), buildLlmsTxt(docs), 'utf8'),
        writeFile(path.join(distDir, 'llms-full.txt'), buildLlmsFullTxt(docs), 'utf8'),
        writeFile(
          path.join(distDir, '_agent-search-index.json'),
          JSON.stringify(searchIndex),
          'utf8',
        ),
        rewriteSitemap(distDir, docs),
      ]);
    },
  },
};
