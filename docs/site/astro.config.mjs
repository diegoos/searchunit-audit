// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightPageActions from 'starlight-page-actions';
import starlightVersions from 'starlight-versions';
import { SITE_ORIGIN, cloudflareArtifacts } from './src/lib/cloudflareArtifacts.mjs';

// Production origin (docs.searchunit.io). Page actions build AI and share URLs from it.

// starlight-versions warns and skips its override when ThemeSelect, Search, or PageTitle is already set.
// These three are applied after that plugin. Search and PageTitle render its VersionSearch and VersionNotice.
// VersionSelect stays in the sidebar and on splash pages.
/** @type {import('@astrojs/starlight/types').StarlightPlugin} */
const componentOverrides = {
  name: 'searchunit-docs-components',
  hooks: {
    'config:setup'({ config, updateConfig }) {
      updateConfig({
        components: {
          ...config.components,
          PageTitle: './src/components/PageTitle.astro',
          Search: './src/components/Search.astro',
          ThemeSelect: './src/components/ThemeToggle.astro',
        },
      });
    },
  },
};

// A service worker left on this dev origin (another app registered /sw.js on port 4321)
// is fetched again on each navigation. Starlight's catch-all then logs a router warning.
const devHead =
  process.env.NODE_ENV === 'production'
    ? []
    : [
        {
          tag: /** @type {const} */ ('script'),
          content:
            "if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then((regs) => { for (const reg of regs) reg.unregister(); });",
        },
      ];

const deferredGtmLoader = [
  'window.dataLayer = window.dataLayer || [];',
  'function gtag(){dataLayer.push(arguments);}',
  "gtag('js', new Date());",
  '(() => {',
  '  let loaded = false;',
  '  const load = () => {',
  '    if (loaded) return;',
  '    loaded = true;',
  "    const s = document.createElement('script');",
  '    s.async = true;',
  "    s.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-M9D62PFH';",
  '    document.head.appendChild(s);',
  '  };',
  "  for (const ev of ['pointerdown', 'keydown', 'scroll']) {",
  '    addEventListener(ev, load, { once: true, passive: true });',
  '  }',
  '  const schedule = () => {',
  "    if ('requestIdleCallback' in window) requestIdleCallback(load, { timeout: 3500 });",
  '    else setTimeout(load, 3500);',
  '  };',
  "  if (document.readyState === 'complete') schedule();",
  "  else addEventListener('load', schedule, { once: true });",
  '})();',
].join(' ');

export default defineConfig({
  site: SITE_ORIGIN,
  build: {
    inlineStylesheets: 'always',
  },
  redirects: {
    '/': '/about/',
    '/pt-br/': '/pt-br/about/',
    '/0.0.1/': '/0.0.1/about/',
    '/pt-br/0.0.1/': '/pt-br/0.0.1/about/',
  },
  integrations: [
    starlight({
      title: 'SearchUnit CLI',
      lastUpdated: true,
      logo: {
        light: './src/assets/brand/logo.svg',
        dark: './src/assets/brand/logo-reverse.svg',
        replacesTitle: true,
      },
      favicon: '/favicon.ico',
      components: {
        Footer: './src/components/Footer.astro',
        Head: './src/components/Head.astro',
        Sidebar: './src/components/Sidebar.astro',
        SiteTitle: './src/components/SiteTitle.astro',
      },
      head: [
        ...devHead,
        {
          tag: 'link',
          attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
        },
        { tag: 'link', attrs: { rel: 'manifest', href: '/site.webmanifest' } },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#4472C4' } },
        {
          tag: 'meta',
          attrs: { property: 'og:image', content: `${SITE_ORIGIN}/social-1200.png` },
        },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        {
          tag: 'meta',
          attrs: {
            property: 'og:image:alt',
            content: 'SearchUnit CLI — Local SEO and GEO page-audit CLI',
          },
        },
        {
          tag: 'meta',
          attrs: { name: 'twitter:image', content: `${SITE_ORIGIN}/social-1200.png` },
        },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        {
          tag: 'script',
          content: deferredGtmLoader,
        },
      ],
      customCss: [
        '@fontsource-variable/noto-sans/wght.css',
        '@fontsource-variable/noto-sans/wght-italic.css',
        '@fontsource-variable/nunito/wght.css',
        '@fontsource-variable/fira-code/wght.css',
        './src/styles/theme.css',
        './src/styles/components.css',
      ],
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        'pt-br': { label: 'Português do Brasil', lang: 'pt-BR' },
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/diegoos/searchunit-audit' },
      ],
      editLink: {
        baseUrl: 'https://github.com/diegoos/searchunit-audit/edit/main/docs/site/',
      },
      sidebar: [
        {
          label: 'Start',
          translations: { 'pt-BR': 'Começar' },
          items: ['about', 'quick-start', 'installation'],
        },
        {
          label: 'Guides',
          translations: { 'pt-BR': 'Guias' },
          items: [{ autogenerate: { directory: 'guides' } }],
        },
        {
          label: 'Reference',
          translations: { 'pt-BR': 'Referência' },
          items: [{ autogenerate: { directory: 'reference' } }],
        },
        {
          label: 'Changelog',
          translations: { 'pt-BR': 'Changelog' },
          slug: 'changelog',
        },
      ],
      plugins: [
        starlightVersions({
          current: { label: 'v0.0.3' },
          versions: [{ slug: '0.0.1', label: 'v0.0.1' }],
        }),
        starlightPageActions({ position: 'page-title' }),
        componentOverrides,
      ],
    }),
    cloudflareArtifacts,
  ],
});
