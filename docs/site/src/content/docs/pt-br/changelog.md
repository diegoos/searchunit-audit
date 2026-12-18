---
title: Changelog
description:
  Notas de versão e histórico de mudanças do SearchUnit CLI, cobrindo verificações de SEO e GEO,
  ajustes de pontuação e correções de segurança.
head:
  - tag: title
    content: Changelog e Notas de Versão | SearchUnit CLI Docs
---

As versões obedecem ao Semantic Versioning. As notas ficam em Unreleased até que `package.json`
`version` mude.

## 0.0.3 - 2026-12-15

### Changed

- CLI/Docs: atualiza dependências para as versões mais recentes.

## 0.0.2 - 2026-12-09

### Added

- CLI: `discovery.securityHeaders` expõe os valores brutos de `Permissions-Policy`,
  `Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy` e `Cross-Origin-Resource-Policy` sem
  alterar as pontuações.
- Novos campos no payload da CLI: `cliVersion`, `auditedPage.mainTextSha256`,
  `auditedPage.criticalPastIndexLimit`, `auditedPage.structure`, `auditedPage.contentEncoding`,
  `auditedPage.cacheControl`, `auditedPage.breadcrumbTrail`, `structuredData.idReferences`,
  `structuredData.visibleMissing`, `structuredData.paywall`, `images.items[].modernSource`,
  `images.items[].maxSrcsetWidth` e `title` / `metaDescription` no snapshot mobile.
- Novas verificações da CLI: `schema:unresolved-id`, `content:schema-visible`,
  `content:video-markup`, `content:breadcrumb`, `content:hero-dimensions`,
  `discovery:sitemap-indexable`, `robots:unsupported_fields`, `robots:crawl-delay` e verificações
  informativas (`discovery:render-blocking`, `discovery:response-headers`, `content:landmarks`,
  `content:skip-link`, `content:table-headers`, `content:image-filenames`, `content:image-formats`,
  `content:paywall`, `links:js-only`).
- Site de documentação em `docs/site/` (Starlight) com páginas em inglês e português do Brasil para
  `v0.0.1` e `Next`.
- Skill de auditoria: pontuação de autoridade de marca (`scripts/brand-authority.mjs`),
  `scripts/collect-sample.mjs`, `scripts/render-report-md.mjs` e `scripts/technical-appendix.mjs`
  (`## Technical Appendix` anexado ao `audit-report.md`). Também adiciona as linhas `Expected band:`
  e `Delta:`, as seções `## What Works` e `### Check changes` e arquivos `labels/*.json` localizados
  (`en`, `pt`, `es` ou BCP 47 personalizado).

### Changed

- **Breaking:** o runtime mínimo do Node.js passa a ser >= 22.19.0 (`undici` atualizado para `8.x`).
- **Breaking:** a pontuação agora obedece à metodologia do SearchUnit. A citabilidade de IA usa 70%
  texto e 30% rastreadores de IA, e zera quando o status é `restricted`. Blocos com nota acima de 70
  recebem `citation_ready` e abaixo de 30 recebem `citation_unlikely`. A qualidade do conteúdo usa
  40% de E-E-A-T, e os fundamentos técnicos aplicam penalidade por redirecionamento e evidência
  `mixed` sem CrUX. Os dados estruturados resolvem `@id` e aceitam Microdata e RDFa, e a otimização
  para plataformas avalia apenas autor e datas. A CLI atualizou os bloqueadores
  `csr_only_rendering`, `noindex_or_error`, `poor_core_web_vitals` e `oversized_html`, removeu os
  tetos por tipo de evidência e renomeou `indirect` para `proxy`.
- Verificações da CLI: `<title>` de artigo igual ao H1 gera aviso em `meta:title` em vez de falha.
  Títulos, descriptions e tags sociais truncados geram aviso. `meta:description` passa entre 120 e
  160 caracteres. Propriedades obrigatórias, tipos obsoletos e URLs `sameAs` de `schema` obedecem à
  metodologia. HSTS exige `max-age` de pelo menos 1 ano. `frame-ancestors` em CSP aplicado conta
  como proteção contra framing. COEP ausente fica em `info` sem impedir nota A+. Crawlers de treino
  ficam em `info`. `llms:syntax` mostra a contagem completa acima de 8 erros.
  `content:prompt-injection` detecta instruções de recarga/busca voltadas a leitores de IA com
  trechos deduplicados por palavra.
- Precisão de extração da CLI: `content:schema-visible` normaliza pontuação tipográfica.
  `content:image-formats` reconhece diretivas de formato em CDNs. `content:hero-dimensions` verifica
  `maxSrcsetWidth`. `robots.txt` aceita `Content-Signal`. `/llms-full.txt` dispensa a validação
  estrita de listas do `llms.txt`. `extractContentSignals` e `extractMainContent` excluem elementos
  de navegação, linhas curtas de fonte e CTAs de seguir no Discover.
- Fluxo da skill de auditoria: 3 auditores (`page-text`, `on-page`, `machine`) e um worker de marca
  em segundo plano rodam em paralelo. Depois, 3 verificadores 1:1 (`page-text`, `on-page`,
  `technical`) usam confirmações compactas e pulam linhas `basis: "previous"` inalteradas.
  `slice-payload.mjs` gera pacotes enxutos com o recorte `gsc` da URL auditada e os `judgmentSlugs`
  pré-preenchidos. `render-report-md.mjs` monta `audit-report.md` de forma determinística.
- HTML e armazenamento da skill de auditoria: `fill-audit-html.mjs` lê `audit-report.md` via
  `parse-audit-md.mjs` para gerar o relatório HTML autocontido no idioma do relatório
  (`scripts/html/{i18n,normalize,render}.mjs`). A pasta `docs/searchunit-audit/<timestamp>/` mantém
  apenas `audit-report.md` e `audit-report.html`, e os arquivos intermediários estão em um diretório
  temporário criado com `mktemp -d`.
- Documentação: exemplos de início rápido usam `npx @searchunit/cli` e comandos de instalação usam
  abas de npm, pnpm, yarn e bun.

### Removed

- Skill de auditoria: removidos o arquivo intermediário `audit-prose.json`, a flag `--prose` e a
  seção `Examples`.
- Skill de auditoria: a skill removeu o agrupamento após seis correções `low`. Cada ajuste `low`
  extra vira sua própria entrada `Optional:` no Plano.

### Fixed

- CLI: aviso de depreciação `keyFilename` do `googleapis` suprimido no `gsc` para preservar
  `--silent`.
- CLI: corrigidos `listingPattern` em artigos longos, `content:hero-dimensions` zerado, curingas de
  sufixo público em `frame-ancestors`, vazamento de propriedades em `@graph` JSON-LD e comprimento
  com espaços aparados em `meta:description`. Também corrigidos `Disallow` por caminho para
  `Googlebot`/`Bingbot`, correspondência de query string no `robots.txt`, resolução do pai em
  `breadcrumb`, `en-UK` inválido em hreflang, citabilidade NFC/`é`/`nós` e evidência CrUX da URL.
- Skill de auditoria: `render-report-md.mjs` e `collect-sample.mjs` agora leem as chaves na raiz de
  `gsc-performance.json` (`pageQueries`, `queryPages`, `sampledPages`). A correção restaura as
  tabelas do Search Console e a detecção de canibalização.
- Skill de auditoria: `slice-payload.mjs` agora mantém `judgmentSlugs` pré-preenchidos (como
  `html-lang`) nos pacotes de verificação. Ele também embute o recorte `gsc` da URL auditada nos
  pacotes `on-page` e `technical`.
- Skill de auditoria: `previous-run.mjs` e `prefill-checks.mjs` corrigem a correspondência de URLs
  via `pageKey` e a comparação por `mainTextSha256`. A correção também cobre o status `insufficient`
  do CrUX em loopback, hosts privados em `sameAs` e captura de stderr em arquivos `.err`.
- Skill de auditoria: `render-report-md.mjs`, `technical-appendix.mjs` e `labels/*.json` corrigem
  `Scope:` (`pagesScored=1`), `reasonNotes` localizados com menções à CLI entre crases e
  normalização de exemplos `not needed`. Também corrigem concordância singular na verificação,
  prefixos duplicados em limites de evidência e leitura de `securityHeaders` via `cli.findings`.
- Skill de auditoria: ajustado `language-check.mjs` para sinalizar frases estrangeiras com 6+
  palavras e duas stopwords estrangeiras quando o idioma do relatório não aparece na frase.

## 0.0.1 - 2026-11-02

### Added

- Toda execução de `audit`, `seo-check` e `geo-check` é uma auditoria de página.
  `discovery.auditScope` define `level` como `page`, `pagesScored` como 1, e `contextFetches`. O
  título do relatório para humanos é `Page Audit`. Quando o alvo é só um host, a pontuação é da
  homepage.
- `audit` com `--agent`, `--format json` ou um `-o` em `.json` renderiza a página no Chrome headless
  (`discovery.renderedPage`) e executa o binário local `lighthouse` em paralelo. O Chrome vem de
  `CHROME_PATH`, senão da instalação padrão, e conecta somente ao endereço fixado por um proxy de
  loopback. Um arquivo `.md` não inicia o Chrome.
- O achado `discovery:render` compara o HTML bruto com a renderização. Uma mudança em noindex ou
  canonical falha. Mudanças em título, H1, meta, schema, texto e links internos (por `pageKey`, em
  `linksOnlyAfterRender`) geram aviso.
- Sem o binário `lighthouse` ou sem o Chrome, o payload define `install` com o comando de
  instalação. O `audit` também imprime uma linha `note:` no stderr, exceto com `--silent` ou saída
  de máquina. A CLI nunca executa `npx` por conta própria.
- O Lighthouse lê as auditorias com falha em `performance`, `seo` e `best-practices` com `category`
  e até 10 `items`, e mantém o elemento LCP. Ele ignora `network-requests` e auditorias de captura
  de tela, e tenta de novo uma vez se travar. Um erro no laboratório não faz a auditoria falhar nem
  altera o score.
- Em um alvo de loopback, `discovery.httpsReadiness` e `discovery:https` listam o que quebra na URL
  HTTPS de produção. A lista inclui subrecursos `http:`, valores `http:` em canonical, `og:url`,
  hreflang ou JSON-LD, além de URLs de host de desenvolvimento nesses campos e em subrecursos do
  mesmo host.
- `audit` verifica o status dos primeiros 25 links do mesmo site (`discovery.linkStatus`, achados
  `links:status` e `links:redirects`). A CLI conta os links externos e nunca os requisita.
- A varredura do sitemap lê até 5 raízes `Sitemap:` do robots e segue os filhos de índice até 25
  arquivos, 5 por vez. Ela associa a página por `pageKey` e define `coverage` (`complete` ou
  `partial`) e `filesRead`. `sitemap.urls` guarda até 200 entradas `{ loc, lastmod }`.
- A página auditada guarda os fatos que a CLI extrai: texto e tabelas do conteúdo principal,
  parágrafo de abertura, texto de H2 e H3, esboço dos títulos e blocos de citabilidade (12 mais
  fortes e 12 mais fracos). Ela também guarda o índice de links internos, links externos, atributos
  de imagem, propriedades de schema ausentes e recomendadas, tipos de microdata e RDFa, e hreflang.
  Inclui canonical e hreflang do cabeçalho HTTP `Link`, a fonte de `noindex`, pares de FAQ, vídeos,
  datas visíveis, paginação, URLs de autor, origens de recursos externos, um snapshot mobile e
  hashes SHA-256 do corpo e do texto visível. Esses campos não alteram os scores.
- Novos achados: `discovery:search-crawlers`, `discovery:mobile`, `content:soft-404`,
  `content:url-structure`, `content:heading-order`, `content:date-sanity`, `content:hidden-text`,
  `content:mixed-content`, `content:trust-pages`, `content:hero-image`, `meta:snippet-limits`,
  `meta:charset`, `meta:header-canonical`, `meta:hreflang`, `meta:og-image-hero`,
  `robots:blocked-resources` e `links:anchor-text`. Achados `discovery:` alimentam `--fail-on`.
- O achado `content:prompt-injection` gera aviso quando uma string ou chave do payload de discovery
  se dirige a um leitor de IA. Ele também gera aviso quando encontra caracteres de formato
  invisíveis. O score não muda.
- O catálogo de crawlers inclui `Claude-SearchBot` com peso 0.
- As buscas de robots.txt e llms.txt tentam de novo duas vezes em erros de rede, timeouts, 429 e
  5xx. O último erro está em `robotsFetchError` e `llmsTxt.fetchError`.
- A skill de auditoria tem uma etapa Verify. Dois subagentes verificadores julgam de novo os slugs
  de julgamento pelos arquivos da execução, antes de lerem as linhas do auditor. O prefill
  (`scripts/prefill-checks.mjs`) decide os slugs mecânicos, e o relatório tem uma seção
  `## Recurrence` que acompanha cada achado da CLI entre execuções.

### Changed

- Breaking: scores. A otimização de plataforma lê o acesso dos crawlers, llms.txt, formatos de
  resposta e sinais de entidade. A citabilidade de IA é o score do texto da página. A atualidade
  mede a idade a partir de `fetchedAt`. CrUX da origem não define mais `poor_core_web_vitals`.
  hreflang conta somente quando o conjunto é válido. Um `<time>` visível ganha os pontos de datas
  visíveis.
- Breaking: `csr_only_rendering` é um blocker de GEO que limita `ai_citability_visibility` a 40, não
  um limite técnico.
- Breaking: os fundamentos técnicos são `N/A` (`insufficient`) sem Core Web Vitals de campo. O score
  geral usa os componentes medidos.
- Breaking: `wordCount` conta a raiz do conteúdo principal, e `bodyWordCount` conta o corpo inteiro.
  `images.decorative` conta `alt=""`, e `missingAlt` conta somente um atributo ausente.
- Breaking: as entradas de `internalLinks` e `outboundLinks` são
  `{ href, text, ariaLabel, imgAlt }`. `openGraph.title`, `openGraph.image` e `twitter.card` são
  strings ou null. `llmsTxt.issues` guarda objetos `{ code, line, text }`.
- Breaking: o markdown de `--agent` imprime cada string como literal de string JSON e põe aspas em
  chaves que não são nomes de campo simples. Ele também abre com um aviso de que o texto do site não
  é confiável.
- Breaking: um binário `lighthouse` ou um Chrome ausente define `lighthouse.status` como `skipped`.
  `error` significa somente uma execução de laboratório que falhou.
- Alvos de loopback contam como HTTPS para as verificações de E-E-A-T e técnicas. `no_https` não
  dispara, e a CLI não conta o HSTS.
- `pageKey` mantém uma porta não padrão, remove `utm_*`, `gclid` e `fbclid`, e ordena os outros
  parâmetros de consulta.
- O tipo de página é `home` somente no caminho raiz. Uma página fora da raiz com padrão de listagem
  é `listing`.
- `meta:canonical` e `meta:og_url` geram aviso quando a URL aponta para outra página. Um H1 vazio e
  uma cadeia de redirecionamento com mais de um salto são avisos.
- O crédito de FAQ exige um título de pergunta na página, e um título de pergunta exige uma forma de
  pergunta. Títulos de FAQ também correspondem a espanhol e francês.
- `content:date-sanity` falha somente com `datePublished` ou `dateModified` no futuro, e lê o
  primeiro `<time>` dentro do conteúdo principal.
- `citability.opening` e `hasTopSummary` ignoram uma linha inicial de autor ou data. `trustPages`
  corresponde a um segmento de caminho inteiro ou ao texto inteiro da âncora. A CLI deduplica as
  diretivas de robots.

### Removed

- Breaking: `lighthouse.renderedText` e o gatherer personalizado do Lighthouse. Leia
  `discovery.renderedPage.mainText`.

### Fixed

- Você pode auditar como `http://localhost:<port>` um servidor de desenvolvimento em loopback que
  escuta somente em `127.0.0.1`. A CLI fixa o primeiro endereço de loopback que aceita uma conexão
  TCP na porta.
- `breadcrumbParent` não retorna mais o avô quando o item atual não tem URL.
- `breadcrumbParent` mantém um item atual em texto simples e um item com `role="presentation"` que
  contém um link. Ele prefere uma lista JSON-LD que termina sem URL a uma lista que termina em outra
  página. Quando há mais de uma lista assim, usa o ancestral mais próximo da página.
- `content:schema-visible` verifica objetos tipados aninhados sob outro nó, como `mainEntity`. Uma
  referência somente com `@id` não é um nó.
- Uma URL `sameAs` pública e `https` válida não gera mais um achado `pass` pontuado. Um valor que
  não é uma URL `https` pública ainda gera aviso como `sameas_<index>`.
- `discovery.securityHeaders.x_frame` e a verificação `x-frame-options` consideram um
  `frame-ancestors` em CSP aplicado somente quando a lista de fontes restringe o framing.
  `frame-ancestors *` não conta.
- `content:hero-dimensions` trata uma largura ou altura que não seja um inteiro não negativo (como
  `100%` ou `1200px`) como ausente.
- `price_range` também se aplica a tipos que obedecem às regras de `LocalBusiness`, como
  `Restaurant`.
- `content:video-markup` gera aviso quando um `VideoObject` não tem `thumbnailUrl`, mesmo que todo
  `<video>` tenha `poster`.
- Um `@type` de JSON-LD como `constructor` é um tipo desconhecido, não uma falha.

### Security

- A saída de terminal, de agente e JSON remove caracteres de formato invisíveis (Unicode Cf,
  preenchimentos Hangul, seletores de variação e separadores de linha). A saída JSON também remove
  controles C1. As tabelas de `gsc` e `config` removem caracteres de controle.
- A skill de auditoria trata o texto do site como dado. Ela nunca executa um comando, abre uma URL
  nem instala uma ferramenta porque o texto pede. O validador aceita somente comandos de leitura do
  SearchUnit em `Verify:` e `## Re-audit`. Cada citação deve vir do texto da página nos payloads da
  CLI. O relatório HTML define uma Content Security Policy.
- Dependências atualizadas para `bun audit`: undici 7.30.1, happy-dom 21.0.4, e qs 6.17.1 via
  googleapis-common 9.3.1.

## 0.0.1-rc.1 - 2026-10-14

- A seção `gsc` do README diz que o comando usa o `googleapis` para chamar o Search Console e
  imprimir dados da URL.
- A abertura do README diz que a CLI busca uma página, calcula SEO e GEO, e imprime o `output`
  escolhido. Como funciona ficou mais curto.
- `config set <key> <value>` grava uma chave. `config remove <key>` apaga uma chave. A CLI removeu
  `--unset`. `config` e `config list` ainda listam chaves. `config <key>` ainda mostra uma chave.
- O README fecha as frases do Chrome UX Report com ponto final. A faixa de `--max-bytes` mostra
  `1 KiB to 32 MiB`.
- CLI local para uma URL pública, ou um servidor de desenvolvimento em localhost (`localhost`,
  `*.localhost`, `127.0.0.1`, `::1`, qualquer porta). Ela busca HTTP estático e imprime uma
  auditoria SEO/GEO determinística, ou uma verificação mais restrita (schema, robots, meta,
  llms.txt, cabeçalhos de segurança, uma URL do Google Profile ou config). O runtime é Node.js 20 ou
  mais recente.
- `gsc` lê o desempenho do Search Console e a versão indexada de uma URL pelo cliente `googleapis`.
  O token de acesso OAuth vem de `GSC_ACCESS_TOKEN` ou de `gsc_access_token` em
  `$HOME/.searchunit.yaml`. Um arquivo de projeto não pode definir essa chave. Sem token, o comando
  pula a execução. `audit` não chama o Search Console. O README mostra o login do `gcloud` que
  imprime o token. Esse login inclui `https://www.googleapis.com/auth/cloud-platform`, que `gsc`
  aceita, junto com os escopos curtos `email` e `profile` que o tokeninfo retorna. As chamadas
  enviam `x-goog-user-project` a partir de `GSC_QUOTA_PROJECT`, `gsc_quota_project` ou
  `GOOGLE_CLOUD_QUOTA_PROJECT`. Sem esses valores, usam o `project_id` da conta de serviço ou
  `quota_project_id` nas Application Default Credentials. O `googleapis` carrega a chave JSON de
  conta de serviço de `GSC_CREDENTIALS`, de `gsc_credentials` da home ou de
  `GOOGLE_APPLICATION_CREDENTIALS` com o escopo `webmasters.readonly`. Um token de acesso ainda
  sobrescreve esse arquivo.
- A saída em tabela de `gsc` lista as linhas de páginas, páginas amostradas, aparência na busca,
  Discover e Google News.
- Um subcomando `gsc` digitado errado nomeia o comando e a correspondência mais próxima. Ele não
  relata mais `bad-url`.
- `gsc URL` executa todas as leituras. Subcomandos executam uma leitura: `queries`, `pages`,
  `query-pages`, `page-queries`, `sampled-pages`, `search-appearance`, `discover`, `google-news`,
  `sitemaps` e `inspect`.
- `gsc` aceita `--init-date` e `--end-date` (`YYYY-MM-DD`). Uma data preenche o outro lado com 30
  dias. As duas datas formam a janela da consulta. Omitir as duas mantém a janela de 28 dias.
