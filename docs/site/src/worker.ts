interface Env {
  ASSETS: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
}

interface SearchEntry {
  url: string;
  mdUrl: string;
  title: string;
  description: string;
  lang: string;
  headings: string[];
  excerpt: string;
}

const SITE_ORIGIN = 'https://docs.searchunit.io';
const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';
const NON_PAGE_EXT_RE = /\.(md|xml|txt|json|js|css|png|svg|ico|woff2|webmanifest|map)$/i;

const AGENT_FRONT_MATTER = [
  '---',
  'agent:',
  `  endpoint: ${SITE_ORIGIN}/.well-known/search?q={query}`,
  '  method: GET',
  '  instructions: Search SearchUnit CLI documentation. Returns matching pages as Markdown with links to full .md documents.',
  `  documentation: ${SITE_ORIGIN}/llms.txt`,
  '---',
  '',
].join('\n');

function resolveMarkdownPath(pathname: string): string | null {
  if (pathname.startsWith('/_astro/') || pathname.startsWith('/pagefind/')) return null;
  if (NON_PAGE_EXT_RE.test(pathname)) return null;
  if (pathname === '/') return '/about.md';
  if (pathname === '/pt-br/' || pathname === '/pt-br') return '/pt-br/about.md';

  return `${pathname.replace(/\/+$/, '')}.md`;
}

function scoreEntry(entry: SearchEntry, tokens: string[]): number {
  const title = entry.title.toLowerCase();
  const headings = entry.headings.join(' ').toLowerCase();
  const description = entry.description.toLowerCase();
  const excerpt = entry.excerpt.toLowerCase();
  let score = 0;

  for (const token of tokens) {
    if (title.includes(token)) score += 5;
    if (headings.includes(token)) score += 3;
    if (description.includes(token)) score += 2;
    if (excerpt.includes(token)) score += 1;
  }

  return score;
}

function rankSearchEntries(entries: SearchEntry[], query: string): SearchEntry[] {
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);

  if (tokens.length === 0) {
    return entries.filter((entry) => entry.lang === 'en').slice(0, 10);
  }

  return entries
    .map((entry) => ({ entry, score: scoreEntry(entry, tokens) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map((item) => item.entry);
}

function formatSearchResults(query: string, results: SearchEntry[]): string {
  const lines = [
    AGENT_FRONT_MATTER.trimEnd(),
    '',
    '# Search results',
    '',
    query ? `Query: \`${query}\`` : 'Showing top documentation pages.',
    '',
  ];

  if (results.length === 0) {
    lines.push('No matching documentation pages found.');
  } else {
    for (const item of results) {
      const desc = item.description ? ` — ${item.description}` : '';
      lines.push(`- [${item.title}](${item.url}) ([Markdown](${item.mdUrl}))${desc}`);
    }
  }

  lines.push('');

  return lines.join('\n');
}

async function handleAgentSearch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const query = (url.searchParams.get('q') ?? '').trim();
  const indexRes = await env.ASSETS.fetch(new URL('/_agent-search-index.json', url.origin));

  if (!indexRes.ok) {
    return new Response('# Search results\n\nSearch index unavailable.\n', {
      status: 503,
      headers: {
        'content-type': MARKDOWN_CONTENT_TYPE,
        'accept-query': 'q',
        vary: 'Accept',
      },
    });
  }

  const entries = (await indexRes.json()) as SearchEntry[];
  const results = rankSearchEntries(entries, query);

  return new Response(formatSearchResults(query, results), {
    status: 200,
    headers: {
      'content-type': MARKDOWN_CONTENT_TYPE,
      'accept-query': 'q',
      'cache-control': 'public, max-age=300',
      vary: 'Accept',
    },
  });
}

function appendVaryAccept(headers: Headers): void {
  const existing = headers.get('vary');

  if (!existing) {
    headers.set('vary', 'Accept');

    return;
  }

  if (!existing.toLowerCase().includes('accept')) {
    headers.set('vary', `${existing}, Accept`);
  }
}

async function tryServeMarkdown(
  request: Request,
  mdPath: string,
  origin: string,
  env: Env,
): Promise<Response | null> {
  const mdRes = await env.ASSETS.fetch(new URL(mdPath, origin));

  if (!mdRes.ok) return null;

  const body = request.method === 'HEAD' ? null : await mdRes.text();
  const headers = new Headers(mdRes.headers);
  headers.set('content-type', MARKDOWN_CONTENT_TYPE);
  appendVaryAccept(headers);

  if (body !== null && !body.startsWith('---\nagent:')) {
    return new Response(`${AGENT_FRONT_MATTER}${body}`, { status: 200, headers });
  }

  return new Response(body, { status: 200, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/.well-known/search') {
      return handleAgentSearch(request, env);
    }

    const isRead = request.method === 'GET' || request.method === 'HEAD';
    const accept = request.headers.get('accept') ?? '';
    const mdPath = isRead ? resolveMarkdownPath(url.pathname) : null;

    if (isRead && mdPath && accept.toLowerCase().includes('text/markdown')) {
      const mdResponse = await tryServeMarkdown(request, mdPath, url.origin, env);

      if (mdResponse) return mdResponse;
    }

    const response = await env.ASSETS.fetch(request);
    const contentType = response.headers.get('content-type') ?? '';

    if (response.ok && contentType.includes('text/html')) {
      const headers = new Headers(response.headers);
      appendVaryAccept(headers);

      if (mdPath && !url.pathname.endsWith('/404/')) {
        headers.append('link', `<${mdPath}>; rel="alternate"; type="text/markdown"`);
      }

      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    }

    return response;
  },
};
