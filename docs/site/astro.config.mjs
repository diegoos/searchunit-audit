// @ts-check
import { writeFile } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightPageActions from 'starlight-page-actions';
import starlightVersions from 'starlight-versions';

const HEADERS_FILE = `/*
  Cache-Control: public, max-age=21600

/_astro/*
  Cache-Control: public, max-age=31536000, immutable

/favicon.ico
  Cache-Control: public, max-age=31536000

/favicon.svg
  Cache-Control: public, max-age=31536000

/favicon-96x96.png
  Cache-Control: public, max-age=31536000

/apple-touch-icon.png
  Cache-Control: public, max-age=31536000

/web-app-manifest-192x192.png
  Cache-Control: public, max-age=31536000

/web-app-manifest-512x512.png
  Cache-Control: public, max-age=31536000

/social-1200.png
  Cache-Control: public, max-age=31536000
`;

/** @type {import('astro').AstroIntegration} */
const cloudflareHeaders = {
  name: 'cloudflare-headers',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      await writeFile(new URL('_headers', dir), HEADERS_FILE, 'utf8');
    },
  },
};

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

export default defineConfig({
  site: 'https://docs.searchunit.io',
  redirects: {
    '/': '/about/',
    '/pt-br/': '/pt-br/about/',
    '/0.0.1/': '/0.0.1/about/',
    '/pt-br/0.0.1/': '/pt-br/0.0.1/about/',
  },
  integrations: [
    starlight({
      title: 'SearchUnit CLI',
      logo: {
        light: './src/assets/brand/logo.svg',
        dark: './src/assets/brand/logo-reverse.svg',
        replacesTitle: true,
      },
      favicon: '/favicon.ico',
      components: {
        Footer: './src/components/Footer.astro',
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
        { tag: 'meta', attrs: { property: 'og:image', content: '/social-1200.png' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: '/social-1200.png' } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        {
          tag: 'script',
          attrs: {
            async: true,
            src: 'https://www.googletagmanager.com/gtm.js?id=GTM-M9D62PFH',
          },
        },
        {
          tag: 'script',
          content:
            "window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date());",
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
    cloudflareHeaders,
  ],
});
