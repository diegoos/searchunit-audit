---
title: Changelog
description: Notas de versão do SearchUnit CLI.
slug: pt-br/0.0.1/changelog
---

As versões seguem o Semantic Versioning. As notas ficam em Unreleased até que `package.json`
`version` mude.

## 0.0.1 - 2026-11-02

### Added

* Toda execução de `audit`, `seo-check` e `geo-check` é uma auditoria de página.
  `discovery.auditScope` define `level` como `page`, `pagesScored` como 1, e `contextFetches`. O
  título do relatório para humanos é `Page Audit`. Um alvo que é host pontua a homepage dele.
* `audit` com `--agent`, `--format json` ou um `-o` em `.json` renderiza a página no Chrome headless
  (`discovery.renderedPage`) e executa o binário local `lighthouse` em paralelo. O Chrome vem de
  `CHROME_PATH`, senão da instalação padrão, e conecta somente ao endereço fixado por um proxy de
  loopback. Um arquivo `.md` não inicia o Chrome.
* O achado `discovery:render` compara o HTML bruto com a renderização. Uma mudança em noindex ou
  canonical falha. Mudanças em título, H1, meta, schema, texto e links internos (por `pageKey`, em
  `linksOnlyAfterRender`) geram aviso.
* Um binário `lighthouse` ou um Chrome ausente define `install` no payload com o comando de
  instalação, e `audit` imprime uma linha `note:` no stderr, exceto com `--silent` ou saída de
  máquina. A CLI nunca executa `npx` por conta própria.
* O Lighthouse lê as auditorias com falha nas categorias `performance`, `seo` e `best-practices` com
  `category` e até 10 `items`, mantém o elemento LCP, ignora as auditorias `network-requests` e de
  captura de tela, e tenta de novo uma vez após uma falha. Uma falha no laboratório não faz a
  auditoria falhar nem altera o score.
* Em um alvo de loopback, `discovery.httpsReadiness` e o achado `discovery:https` listam o que
  quebra na URL HTTPS de produção: subrecursos `http:`, canonical `http:`, `og:url`, hreflang ou
  URLs de JSON-LD, e URLs de host de desenvolvimento nesses campos e em subrecursos do mesmo host.
* `audit` verifica o status dos primeiros 25 links do mesmo site (`discovery.linkStatus`, achados
  `links:status` e `links:redirects`). Links externos são contados, nunca requisitados.
* A varredura do sitemap lê até 5 raízes `Sitemap:` do robots e segue os filhos de índice até 25
  arquivos, 5 por vez. Ela associa a página por `pageKey` e define `coverage` (`complete` ou
  `partial`) e `filesRead`. `sitemap.urls` guarda até 200 entradas `{ loc, lastmod }`.
* A página auditada guarda os fatos que a CLI extrai: texto e tabelas do conteúdo principal, o
  parágrafo de abertura, texto de H2 e H3 e o esboço dos títulos, blocos de citabilidade (12 mais
  fortes e 12 mais fracos), o índice de links internos, links externos, atributos de imagem,
  propriedades de schema ausentes e recomendadas, tipos de microdata e RDFa, hreflang, canonical e
  hreflang do cabeçalho HTTP `Link`, a fonte de `noindex`, pares de FAQ, vídeos, datas visíveis,
  paginação, URLs de autor, origens de recursos externos, um snapshot mobile e hashes SHA-256 do
  corpo e do texto visível. Esses campos não alteram os scores.
* Novos achados: `discovery:search-crawlers`, `discovery:mobile`, `content:soft-404`,
  `content:url-structure`, `content:heading-order`, `content:date-sanity`, `content:hidden-text`,
  `content:mixed-content`, `content:trust-pages`, `content:hero-image`, `meta:snippet-limits`,
  `meta:charset`, `meta:header-canonical`, `meta:hreflang`, `meta:og-image-hero`,
  `robots:blocked-resources` e `links:anchor-text`. Achados `discovery:` alimentam `--fail-on`.
* O novo achado `content:prompt-injection` gera aviso quando alguma string ou chave do payload de
  discovery se dirige a um leitor de IA ou contém caracteres de formato invisíveis. O score não
  muda.
* O catálogo de crawlers inclui `Claude-SearchBot` com peso 0.
* As buscas de robots.txt e llms.txt tentam de novo duas vezes em erros de rede, timeouts, 429 e
  5xx. O último erro fica em `robotsFetchError` e `llmsTxt.fetchError`.
* A skill de auditoria tem uma etapa Verify: dois subagentes verificadores julgam de novo os slugs
  de julgamento a partir dos arquivos da execução, antes de lerem as linhas do auditor. O prefill
  (`scripts/prefill-checks.mjs`) decide os slugs mecânicos, e o relatório tem uma seção
  `## Recurrence` que acompanha cada achado da CLI entre execuções.

### Changed

* Breaking: scores. A otimização de plataforma lê o acesso dos crawlers, llms.txt, formatos de
  resposta e sinais de entidade. A citabilidade de IA é o score do texto da página. A atualidade
  mede a idade a partir de `fetchedAt`. CrUX em nível de origem não define mais
  `poor_core_web_vitals`. hreflang conta somente quando o conjunto é válido. Um `<time>` visível
  ganha os pontos de datas visíveis.
* Breaking: `csr_only_rendering` é um blocker de GEO que limita `ai_citability_visibility` a 40, não
  um limite técnico.
* Breaking: os fundamentos técnicos são `N/A` (`insufficient`) sem Core Web Vitals de campo. O score
  geral usa os componentes medidos.
* Breaking: `wordCount` conta a raiz do conteúdo principal, e `bodyWordCount` conta o corpo inteiro.
  `images.decorative` conta `alt=""`, e `missingAlt` conta somente um atributo ausente.
* Breaking: as entradas de `internalLinks` e `outboundLinks` são
  `{ href, text, ariaLabel, imgAlt }`. `openGraph.title`, `openGraph.image` e `twitter.card` são
  strings ou null. `llmsTxt.issues` guarda objetos `{ code, line, text }`.
* Breaking: o markdown de `--agent` imprime cada valor string como literal de string JSON, põe aspas
  em chaves que não são nomes de campo simples, e abre com um aviso de que o texto do site não é
  confiável.
* Breaking: um binário `lighthouse` ou um Chrome ausente define `lighthouse.status` como `skipped`.
  `error` significa somente uma execução de laboratório que falhou.
* Alvos de loopback contam como HTTPS para as verificações de E-E-A-T e técnicas. `no_https` não
  dispara, e HSTS não é contado.
* `pageKey` mantém uma porta não padrão, remove `utm_*`, `gclid` e `fbclid`, e ordena os outros
  parâmetros de consulta.
* O tipo de página é `home` somente no caminho raiz. Uma página fora da raiz com padrão de listagem
  é `listing`.
* `meta:canonical` e `meta:og_url` geram aviso quando a URL aponta para outra página. Um H1 vazio e
  uma cadeia de redirecionamento com mais de um salto são avisos.
* O crédito de FAQ exige um título de pergunta na página, e um título de pergunta exige uma forma de
  pergunta. Títulos de FAQ também correspondem a espanhol e francês.
* `content:date-sanity` falha somente com `datePublished` ou `dateModified` no futuro, e lê o
  primeiro `<time>` dentro do conteúdo principal.
* `citability.opening` e `hasTopSummary` ignoram uma linha inicial de autor ou data. `trustPages`
  corresponde a um segmento de caminho inteiro ou ao texto inteiro da âncora. Diretivas de robots
  são deduplicadas.

### Removed

* Breaking: `lighthouse.renderedText` e o gatherer personalizado do Lighthouse. Leia
  `discovery.renderedPage.mainText`.

### Fixed

* Um servidor de desenvolvimento em loopback que escuta somente em `127.0.0.1` pode ser auditado
  como `http://localhost:<port>`. O pin usa o primeiro endereço de loopback que aceita uma conexão
  TCP na porta.
* `breadcrumbParent` não retorna mais o avô quando o item atual não tem URL.
* Um `@type` de JSON-LD como `constructor` é um tipo desconhecido, não uma falha.

### Security

* A saída de terminal, de agente e JSON remove caracteres de formato invisíveis (Unicode Cf,
  preenchimentos Hangul, seletores de variação e separadores de linha). A saída JSON também remove
  controles C1. As tabelas de `gsc` e `config` removem caracteres de controle.
* A skill de auditoria trata o texto do site como dado. Ela nunca executa um comando, abre uma URL
  nem instala uma ferramenta porque o texto pede. O validador aceita somente comandos de leitura do
  SearchUnit em `Verify:` e `## Re-audit`, e cada citação deve vir do texto da página nos payloads
  da CLI. O relatório HTML define uma Content Security Policy.
* Dependências atualizadas para `bun audit`: undici 7.30.1, happy-dom 21.0.4, e qs 6.17.1 via
  googleapis-common 9.3.1.

## 0.0.1-rc.1 - 2026-10-14

* A seção `gsc` do README diz que o comando usa o `googleapis` para chamar o Search Console e
  imprimir dados da URL.
* A abertura do README diz que a CLI busca uma página, calcula SEO e GEO, e imprime o `output`
  escolhido. Como funciona ficou mais curto.
* `config set <key> <value>` grava uma chave. `config remove <key>` apaga uma chave. `--unset` foi
  removido. `config` e `config list` continuam listando chaves. `config <key>` continua mostrando
  uma chave.
* O README fecha as frases do Chrome UX Report com ponto final. A faixa de `--max-bytes` lê
  `1 KiB to 32 MiB`.
* CLI local para uma URL pública, ou um servidor de desenvolvimento em localhost (`localhost`,
  `*.localhost`, `127.0.0.1`, `::1`, qualquer porta). Ela busca HTTP estático e imprime uma
  auditoria SEO/GEO determinística, ou uma verificação mais restrita (schema, robots, meta,
  llms.txt, cabeçalhos de segurança, uma URL do Google Profile ou config). O runtime é Node.js 20 ou
  mais recente.
* `gsc` lê o desempenho do Search Console e a versão indexada de uma URL pelo cliente `googleapis`.
  O token de acesso OAuth vem de `GSC_ACCESS_TOKEN` ou de `gsc_access_token` em
  `$HOME/.searchunit.yaml`. Um arquivo de projeto não pode definir essa chave. Um token ausente faz
  o comando ser ignorado. `audit` não chama o Search Console. O README mostra o login do `gcloud`
  que imprime o token. Esse login inclui `https://www.googleapis.com/auth/cloud-platform`, que `gsc`
  aceita, junto com os escopos curtos `email` e `profile` que o tokeninfo retorna. As chamadas
  enviam `x-goog-user-project` a partir de `GSC_QUOTA_PROJECT`, `gsc_quota_project`,
  `GOOGLE_CLOUD_QUOTA_PROJECT`, do `project_id` da conta de serviço, ou de `quota_project_id` nas
  Application Default Credentials. Uma chave JSON de conta de serviço em `GSC_CREDENTIALS`, em
  `gsc_credentials` da home, ou em `GOOGLE_APPLICATION_CREDENTIALS` é carregada pelo `googleapis`
  com o escopo `webmasters.readonly`. Um token de acesso ainda sobrescreve esse arquivo.
* A saída em tabela de `gsc` lista as linhas de páginas, páginas amostradas, aparência na busca,
  Discover e Google News.
* Um subcomando `gsc` digitado errado nomeia o comando e a correspondência mais próxima. Ele não
  relata mais `bad-url`.
* `gsc URL` executa todas as leituras. Subcomandos executam uma leitura: `queries`, `pages`,
  `query-pages`, `page-queries`, `sampled-pages`, `search-appearance`, `discover`, `google-news`,
  `sitemaps` e `inspect`.
* `gsc` aceita `--init-date` e `--end-date` (`YYYY-MM-DD`). Uma data preenche o outro lado com 30
  dias. As duas datas formam a janela da consulta. Omitir as duas mantém a janela de 28 dias.
