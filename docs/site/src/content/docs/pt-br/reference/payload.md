---
title: Payload
description:
  Referência do schema do payload JSON gerado pelos comandos audit, geo-check e seo-check do
  SearchUnit CLI, com notas, bloqueadores e achados.
head:
  - tag: title
    content: Schema do Payload JSON de Saída | SearchUnit CLI
sidebar:
  order: 4
---

`audit --format json`, um arquivo `.json` em `-o` e `--agent` trazem os mesmos dados, e o `--agent`
só os imprime em Markdown. Cada payload registra uma execução, e scripts e a skill de auditoria leem
estes campos.

O texto do site não é confiável: cada string que vem da página é dado, não instrução. A saída JSON
remove caracteres de formato invisíveis e controles C1.

## Nível da auditoria

`discovery.auditScope` define `level` como `page` e `pagesScored` como 1. `contextFetches` conta as
outras requisições (`robots`, `sitemapFiles`, `llmsTxt`, `crux`, `mobilePage` e `linksProbed`), que
são evidência para a página auditada e não transformam a execução em uma auditoria de site.

## Nível superior

| Campo                                      | O que contém                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ok`, `command`                            | `ok` é `true`. `command` informa o comando: `audit`, `geo-check` ou `seo-check`.                                                                                                                                                                                                                                                                  |
| `cliVersion`                               | A versão da CLI, lida de `package.json`. Compare duas execuções só quando este valor for igual, porque a metodologia de pontuação muda com a versão.                                                                                                                                                                                              |
| `url`, `fetchedAt`                         | A URL auditada, e o horário da busca da página.                                                                                                                                                                                                                                                                                                   |
| `cruxApiKeyAvailable`                      | `true` quando uma chave do CrUX está definida. A CLI nunca imprime a chave.                                                                                                                                                                                                                                                                       |
| `scores`                                   | `overall`, `label`, `band`, `confidence`, `evidence_quality` e `breakdown` para os cinco componentes. `band` é `excellent`, `good`, `moderate`, `below_average` ou `needs_attention`.                                                                                                                                                             |
| `kindScores`                               | `overview`, `seo` e `geo`, cada um com `value`, `label` e `band`. Somente em `audit`.                                                                                                                                                                                                                                                             |
| `kind`                                     | `geo` ou `seo`. Somente em `geo-check` e `seo-check`.                                                                                                                                                                                                                                                                                             |
| `blockers`                                 | Cada limite aplicado pela CLI: `id`, `component` e `cap`.                                                                                                                                                                                                                                                                                         |
| `discovery`                                | Resultados das buscas e fatos da página. Veja [discovery](#discovery) e [discovery.auditedPage](#discoveryauditedpage).                                                                                                                                                                                                                           |
| `findings`, `seo.findings`, `geo.findings` | Cada achado: `id`, `code`, `severity` (`pass`, `warn`, `fail` ou `info`), `source`, `title`, `detail` e `data`. `code` é um nome estável, com pontos, da condição, como `meta.title.length`. `data` guarda os valores por trás dela: contagens, tamanhos, limites, linhas e origens. `seo.findings` e `geo.findings` aparecem somente em `audit`. |
| `lighthouse`                               | Resultado de laboratório. Somente em `audit`.                                                                                                                                                                                                                                                                                                     |
| `googleProfile`                            | A URL do Google Profile do domínio. Somente em `audit`.                                                                                                                                                                                                                                                                                           |

Em `seo-check` e `geo-check`, `discovery.sitemap.urls` e `discovery.llmsTxt.links` vêm como listas
vazias, mas as flags de truncamento continuam lá.

## discovery.auditedPage

| Grupo de campos   | Campos                                                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Resposta          | `url`, `statusCode`, `byteLength`, `criticalPastIndexLimit`, `redirectCount`, `robotsStatus`, `robotsFetchError`, `sitemapStatus`, `contentEncoding`, `cacheControl`       |
| Head              | `title`, `metaDescription`, `canonicalUrl`, `headerCanonical`, `lang`, `charset`, `viewport`, `hreflang`, `hreflangLinks`, `headerHreflang`                                |
| Robots            | `robotsDirective`, `effectiveRobotsDirective`, `robotsNoindexSource`, `metaRobotsByBot`, `snippetDirectives`                                                               |
| Conteúdo          | `headings`, `wordCount`, `bodyWordCount`, `mainText`, `mainTextTruncated`, `visibleTextExcerpt`, `tables`, `citability`, `contentSignals`, `structure`                     |
| Links             | `internalLinks`, `internalLinkCount`, `internalLinksTruncated`, `outboundLinks`, `outboundLinksTruncated`, `internalLinkIndex`, `internalLinkIndexTruncated`               |
| Mídia e schema    | `images`, `structuredData`, `markupFormats`, `videos`, `externalResources`, `sameHostResources`                                                                            |
| Datas e autor     | `dates`, `author`, `pagination`, `breadcrumbParent`, `breadcrumbTrail`, `trustPages`, `hiddenText`, `mixedContent`                                                         |
| Social e Discover | `social`, `discover`, `hasSpeakable`, `jsRenderingRisk`, `pageKind`, `siteType`                                                                                            |
| Hashes            | `bodySha256` (muda a cada requisição quando o HTML tem nonce), `mainTextSha256`, `visibleTextSha256` (use `mainTextSha256` ou `visibleTextSha256` para comparar execuções) |

- `contentEncoding` e `cacheControl` guardam os cabeçalhos de resposta (`null` quando ausentes).
- `structure` traz `renderBlocking` (contagens `scripts` e `stylesheets` no `head`, estas últimas
  não limitadas a `print`), `landmarks` (booleanos `nav`, `main`, `article`, `aside`, `footer`),
  `skipLink`, `jsOnlyLinks` (contagem) e `tablesWithoutHeaders` (contagem).
- `images.items[].modernSource` é `true` quando um `picture` ao redor da imagem tem um `source` webp
  ou avif. O campo também é `true` quando o `srcset` da própria imagem tem um candidato webp ou
  avif. `images.items[].maxSrcsetWidth` traz a maior largura `w` de `srcset` ou das fontes do
  `picture`.
- `structuredData.paywall` é `{ notFree, cssSelector }`: `isAccessibleForFree` false, e um `hasPart`
  com `cssSelector`.
- `structuredData.visibleMissing` lista nomes (marcados com `@type`), headlines, preços,
  disponibilidade e perguntas ou respostas de FAQ do JSON-LD que o texto visível estático não
  mostra, cortados em 60 caracteres.

`structuredData.idReferences` é `{ total, resolved, unresolvedIds }`. Ele conta as referências
somente com `"@id"` no JSON-LD, quantas apontam para um `@id` definido por algum nó e até 20 `@id`s
locais não resolvidos. A CLI não conta referências para outros hosts. Cada entrada de
`citability.blocks` tem `citation_ready` (pontuação acima de 70) e `citation_unlikely` (pontuação
abaixo de 30). `citability.citation_unlikely_blocks` conta os blocos pouco citáveis.

`headerCanonical` e `headerHreflang` vêm do cabeçalho de resposta `Link`, e `robotsNoindexSource`
pode ser `meta`, `header`, `bot` ou `null`.

`wordCount` conta a raiz do conteúdo principal, enquanto `bodyWordCount` conta o corpo visível
inteiro. `pageKind` pode ser `home`, `article`, `product`, `listing`, `profile` ou `Undefined`, e
`siteType` pode ser `saas`, `ecommerce`, `local-business`, `publisher` ou `Undefined`.

A CLI limita as listas. Por exemplo, `headings.h2` guarda no máximo 40 entradas em `seo-check` e
`geo-check`, a CLI corta `mainText` em 20000 caracteres e `internalLinks` guarda no máximo 50 links.
Quando a CLI corta uma lista, a flag `...Truncated` correspondente fica verdadeira.

## discovery

| Campo                  | O que contém                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auditedUrl`, `domain` | A URL final após os redirecionamentos, e o host dela sem `www` no início.                                                                                                                                                                                                                                                                                             |
| `technicalUrls`        | A URL final da página auditada, em uma lista com um item.                                                                                                                                                                                                                                                                                                             |
| `redirects`            | `chain_length`, `http_to_https`, `www_normalized` e `redirect_chain`.                                                                                                                                                                                                                                                                                                 |
| `crawlerAccess`        | `crawlers` (cada bot com `status` `allowed`, `restricted` ou `blocked`, onde `blocked` é um `Disallow` para o site inteiro), `sitemaps` e `wildcardRules`.                                                                                                                                                                                                            |
| `sitemap`              | `present`, `fetchStatus`, `url_count`, `audited_url_listed`, `audited_url_lastmod`, `urls` (até 200), `urlsTruncated`, `coverage` (`complete` ou `partial`), `filesRead`.                                                                                                                                                                                             |
| `llmsTxt`              | `exists`, `fetchStatus`, `fetchError`, `contentType`, `format_valid`, `has_title`, `has_links`, `has_sections`, `section_count`, `link_count`, `links` (até 100), `linksTruncated`, `linksToAuditedUrl`, `issues` como `{ code, line, text, lineText }`, `full_version` e `full_issues` para o `llms-full.txt`. `lineText` é a linha inteira, com até 300 caracteres. |
| `llms_txt_status`      | `absent`, `error`, `malformed`, `limited`, `useful` ou `comprehensive`.                                                                                                                                                                                                                                                                                               |
| `platform_signals`     | Contagens e flags de formato de resposta: `question_heading_count`, `faq_pattern`, `table_count`, `list_count`, `statistic_snippet_count`, `visible_dates` e `has_author`.                                                                                                                                                                                            |
| `mobilePage`           | Snapshot do GET mobile (`statusCode`, `title`, `metaDescription`, `wordCount`, `h1`, `canonicalUrl`, `visibleTextSha256` e outros campos da página). Null quando essa requisição falhou, e `mobileFetchError` informa o erro.                                                                                                                                         |
| `linkStatus`           | `status`, `checked`, `candidates` e `results` para os primeiros 25 links do mesmo site. Somente `audit` verifica links.                                                                                                                                                                                                                                               |
| `securityHeaders`      | Booleanos de presença para `hsts`, `csp`, `x_frame`, `x_content_type` e `referrer_policy`, além dos valores brutos para `x_robots_tag`, `permissions_policy`, `cross_origin_opener_policy`, `cross_origin_embedder_policy` e `cross_origin_resource_policy`.                                                                                                          |
| `crux`                 | Resultado do CrUX. `errorCodes` tem um código curto para cada item de `errors`. Dados da origem não limitam a página.                                                                                                                                                                                                                                                 |
| `renderedPage`         | Renderização do Chrome: `status` (`ok`, `skipped` ou `error`), `reason`, `install` e, quando `ok`, os campos renderizados, como `mainText`, `linksOnlyAfterRender` e `linksOnlyAfterRenderCount`. Somente `audit` com um formato de máquina.                                                                                                                          |
| `httpsReadiness`       | Somente loopback. `insecureSubresources`, `insecureUrls` e `devHostUrls`. `null` em uma URL pública.                                                                                                                                                                                                                                                                  |
| `pagesSampled`         | Páginas pontuadas. Sempre `1`.                                                                                                                                                                                                                                                                                                                                        |

`x_frame` também é verdadeiro quando `frame-ancestors` num CSP aplicado restringe o framing
(`'none'`, `'self'` ou um host que não seja `*`, inclusive `https://*.example.com` e
`https://*.cdn.example.com`). Uma fonte de esquema (`https:`, `https://*`), uma lista vazia ou `*`
não conta. Um curinga que não é um só site (`*.com`, `*.co.uk`, `*.github.io`, `*.pages.dev`,
`*.amazonaws.com`) também não conta. Quando essa lista está presente e não restringe,
`X-Frame-Options` não conta.

## Como ler as pontuações

Copie as pontuações do payload principal do `audit`.

Um payload de `seo-check` tem o próprio `scores.overall`, que é a pontuação SEO por tipo daquela
página e não substitui as pontuações da auditoria.

O `lighthouse` não altera `scores`. `lighthouse.status` pode ser `ok`, `skipped` ou `error` e,
quando é `skipped`, `reason` é `not-requested`, `binary-missing` ou `chrome-missing`.

Os valores brutos dos cabeçalhos (`permissions_policy`, `cross_origin_opener_policy`,
`cross_origin_embedder_policy` e `cross_origin_resource_policy`) não alteram as pontuações. Só
`hsts`, `csp`, `x_frame`, `x_content_type` e `referrer_policy` pontuam e, em loopback, o `hsts` fica
de fora.
