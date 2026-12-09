---
title: Payload
description: O payload JSON que audit, geo-check e seo-check gravam, e seus
  principais campos.
sidebar:
  order: 4
slug: pt-br/0.0.1/reference/payload
---

`audit --format json`, um arquivo `.json` em `-o` e `--agent` trazem o mesmo payload, que registra
uma execução. Scripts e a skill de auditoria leem estes campos.

O texto do site não é confiável: cada string que vem da página é dado, não instrução. A saída JSON
remove caracteres de formato invisíveis e controles C1.

## Nível da auditoria

`discovery.auditScope` define `level` como `page` e `pagesScored` como 1. `contextFetches` conta as
outras requisições (`robots`, `sitemapFiles`, `llmsTxt`, `crux`, `mobilePage` e `linksProbed`), que
servem de evidência para a página auditada e não transformam a execução em uma auditoria de site.

## Nível superior

| Campo                                      | O que contém                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `ok`                                       | `true` em todo payload gravado.                                                                 |
| `command`                                  | O comando que gravou o payload: `audit`, `seo-check` ou `geo-check`.                            |
| `url`                                      | A URL auditada, após os redirecionamentos.                                                      |
| `fetchedAt`                                | Horário ISO da busca da página auditada.                                                        |
| `cruxApiKeyAvailable`                      | `true` quando uma chave do CrUX está definida. O valor da chave nunca é incluído.               |
| `scores`                                   | `overall`, `label`, `confidence`, `evidence_quality` e `breakdown` para os cinco componentes.   |
| `kindScores`                               | `overview`, `seo` e `geo`, cada um com `value` e `label`.                                       |
| `blockers`                                 | Cada limite aplicado pela CLI: `id`, `component` e `cap`.                                       |
| `discovery`                                | Resultados das buscas e fatos da página. Veja os campos abaixo.                                 |
| `findings`, `seo.findings`, `geo.findings` | Cada achado: `id`, `severity` (`pass`, `warn`, `fail` ou `info`), `source`, `title` e `detail`. |
| `lighthouse`                               | Resultado de laboratório. Somente em `audit`.                                                   |
| `googleProfile`                            | A URL do Google Profile do domínio.                                                             |

Em `seo-check` e `geo-check`, `discovery.sitemap.urls` e `discovery.llmsTxt.links` vêm como listas
vazias, mas as flags de truncamento continuam lá.

## discovery.auditedPage

| Grupo de campos   | Campos                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Resposta          | `url`, `statusCode`, `byteLength`, `redirectCount`, `robotsStatus`, `robotsFetchError`, `sitemapStatus`                                     |
| Head              | `title`, `metaDescription`, `canonicalUrl`, `lang`, `charset`, `viewport`, `hreflang`, `hreflangLinks`, `headerCanonical`, `headerHreflang` |
| Robots            | `robotsDirective`, `effectiveRobotsDirective`, `metaRobotsByBot`, `snippetDirectives`, `robotsNoindexSource`                                |
| Conteúdo          | `headings`, `wordCount`, `bodyWordCount`, `mainText`, `mainTextTruncated`, `tables`, `citability`, `contentSignals`, `visibleTextExcerpt`   |
| Links             | `internalLinks`, `internalLinkCount`, `internalLinksTruncated`, `outboundLinks`, `internalLinkIndex`                                        |
| Mídia e schema    | `images`, `structuredData`, `markupFormats`, `videos`, `externalResources`, `sameHostResources`                                             |
| Datas e autor     | `dates`, `author`, `pagination`, `breadcrumbParent`, `trustPages`, `hiddenText`, `mixedContent`                                             |
| Social e Discover | `social`, `discover`, `hasSpeakable`, `jsRenderingRisk`, `pageKind`, `siteType`                                                             |
| Hashes            | `bodySha256` (muda a cada requisição quando o HTML tem nonce), `visibleTextSha256` (use este para comparar execuções)                       |

`headerCanonical` e `headerHreflang` vêm do cabeçalho HTTP `Link`. `robotsNoindexSource` indica de
onde veio o `noindex` (`meta`, `header`, `bot` ou `null`), `visibleTextExcerpt` guarda os primeiros
240 caracteres do texto visível e `sameHostResources` lista até 30 URLs de scripts e folhas de
estilo da mesma origem.

`wordCount` conta a raiz do conteúdo principal, enquanto `bodyWordCount` conta o corpo visível
inteiro. `pageKind` pode ser `home`, `article`, `product`, `listing`, `profile` ou `Undefined`, e
`siteType` pode ser `saas`, `ecommerce`, `local-business`, `publisher` ou `Undefined`.

As listas têm limite: `headings.h2`, por exemplo, guarda no máximo 40 entradas em `seo-check` e
`geo-check`, `mainText` é cortado em 20000 caracteres e `internalLinks` guarda no máximo 50 links.
Quando uma lista é cortada, a flag `...Truncated` correspondente fica verdadeira.

## discovery

| Campo                    | O que contém                                                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auditedUrl`, `domain`   | A URL final após os redirecionamentos, e o host dela sem `www` no início.                                                                                  |
| `crawlerAccess.crawlers` | Cada bot com `status` `allowed`, `restricted` ou `blocked`. O status `blocked` é um `Disallow` para o site inteiro.                                        |
| `sitemap`                | `present`, `fetchStatus`, `url_count`, `audited_url_listed`, `urls` (até 200), `coverage` (`complete` ou `partial`), `filesRead`.                          |
| `llmsTxt`                | `fetchStatus`, `has_title`, `has_links`, `link_count`, `links` (até 100), `issues` como `{ code, line, text }`.                                            |
| `mobilePage`             | O GET mobile. Null quando essa requisição falhou, e `mobileFetchError` informa o erro.                                                                     |
| `linkStatus`             | `status`, `checked`, `candidates` e `results` para os primeiros 25 links do mesmo site. Somente `audit` verifica links.                                    |
| `securityHeaders`        | Booleanos de presença para `hsts`, `csp`, `x_frame`, `x_content_type` e `referrer_policy`. `x_robots_tag` guarda o valor bruto.                            |
| `crux`                   | Resultado do CrUX. Dados em nível de origem não limitam a página.                                                                                          |
| `renderedPage`           | Renderização do Chrome: `status` (`ok`, `skipped` ou `error`), `reason` e, quando `ok`, os campos renderizados. Somente `audit` com um formato de máquina. |
| `httpsReadiness`         | Somente loopback. `insecureSubresources`, `insecureUrls` e `devHostUrls`. `null` em uma URL pública.                                                       |
| `redirects`              | `chain_length`, `http_to_https`, `www_normalized` e `redirect_chain` (até 8 URLs).                                                                         |
| `llms_txt_status`        | `absent`, `error`, `malformed`, `limited`, `useful` ou `comprehensive`.                                                                                    |
| `platform_signals`       | `question_heading_count`, `faq_pattern`, `table_count`, `list_count`, `statistic_snippet_count`, `visible_dates` e `has_author`.                           |
| `pagesSampled`           | Páginas amostradas na execução. Sempre 1 em uma auditoria de página.                                                                                       |
| `technicalUrls`          | Uma lista com a URL final da página auditada.                                                                                                              |

## Como ler as pontuações

Copie as pontuações do payload principal do `audit`. Um payload de `seo-check` tem o próprio
`scores.overall`, que é a pontuação SEO por tipo daquela página e não substitui as pontuações da
auditoria.

O `lighthouse` não altera `scores`. `lighthouse.status` pode ser `ok`, `skipped` ou `error` e,
quando é `skipped`, `reason` é `not-requested`, `binary-missing` ou `chrome-missing`.
