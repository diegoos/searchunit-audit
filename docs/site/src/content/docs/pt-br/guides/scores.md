---
title: Pontuações
description:
  Como o SearchUnit CLI calcula a nota geral, os cinco componentes ponderados de SEO e GEO, notas
  por tipo, bloqueadores críticos, confiança e achados.
head:
  - tag: title
    content: Metodologia de Pontuação SEO e GEO | SearchUnit
sidebar:
  order: 2
---

A pontuação geral é uma média ponderada de cinco componentes, cada um com nota de 0 a 100. Os pesos
são os da metodologia de pontuação do SearchUnit sem o Brand Authority, que depende de dados de fora
do site. A [skill de auditoria](/pt-br/guides/audit-skill/) mede esse componente com busca na web e
informa uma pontuação geral com a marca.

| Componente                        | Peso   | O que lê                                                                                                                                                         |
| --------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Citabilidade e visibilidade em IA | 31,25% | Citabilidade do texto dos blocos de resposta (70%) e acesso ponderado dos rastreadores de IA (30%).                                                              |
| Qualidade do conteúdo             | 25%    | Autor, datas e atualidade, páginas de confiança, contagem de palavras e estatísticas do conteúdo principal, sinais editoriais com texto alternativo das imagens. |
| Fundamentos técnicos              | 18,75% | Status, saltos de redirecionamento, robots.txt, sitemap, indexabilidade, HTTPS e cinco cabeçalhos de segurança, viewport, Core Web Vitals de campo (CrUX).       |
| Dados estruturados                | 12,5%  | Tipos de schema esperados para o tipo de página, propriedades obrigatórias, grafo de entidades com referências `@id` resolvidas e sinais GEO.                    |
| Otimização para plataformas       | 12,5%  | Formatos de resposta, autor e datas.                                                                                                                             |

Cada bloco de resposta recebe nota em cinco dimensões: resposta direta, autocontenção, estrutura,
estatísticas e originalidade. A citabilidade do texto é a média dos blocos com 25 palavras ou mais.
No acesso dos rastreadores, um bot para o qual o robots.txt fecha o caminho auditado (`blocked` ou
`restricted`) fica com 0. Quando a CLI não consegue ler o robots.txt, a citabilidade em IA usa
apenas a pontuação do texto.

No relatório, os componentes aparecem com estes nomes em inglês: AI citability, Content quality
(E-E-A-T), Technical foundations, Structured data e Platform optimization.

Os fundamentos técnicos pontuam cinco cabeçalhos de segurança (`hsts`, `csp`, `x_frame`,
`x_content_type` e `referrer_policy`), e, em loopback, a CLI não conta o `hsts`. O `x_frame` também
conta um CSP aplicado (não report-only) com `frame-ancestors` que restringe o framing (`'none'`,
`'self'` ou um host que não seja `*`, inclusive `https://*.example.com`). Uma fonte de esquema como
`https:`, `https://*`, uma lista vazia, `*`, ou um curinga que não é um só site (`*.com`, `*.co.uk`,
`*.github.io`) não conta. Quando essa lista está presente e não restringe, `X-Frame-Options` também
não conta. Os cabeçalhos de permissões e cross-origin (`permissions_policy`,
`cross_origin_opener_policy`, `cross_origin_embedder_policy` e `cross_origin_resource_policy`)
aparecem como valores brutos e não alteram a pontuação.

## Rótulos de pontuação

O rótulo acompanha a pontuação:

- `Excellent`: 85 ou mais.
- `Good`: de 70 a 84.
- `Moderate`: de 55 a 69.
- `Below Average`: de 40 a 54.
- `Needs Attention`: abaixo de 40.

## Pontuações por tipo

O relatório também mostra três pontuações por tipo:

- `overview` usa os cinco componentes.
- `seo` usa qualidade do conteúdo, fundamentos técnicos e dados estruturados.
- `geo` usa citabilidade em IA e otimização para plataformas.

O `geo-check` mostra a pontuação GEO por tipo, e o `seo-check` mostra a pontuação SEO.

## Bloqueadores

Um bloqueador põe um teto em um componente. Uma página renderizada só no cliente
(`csr_only_rendering`), por exemplo, limita os fundamentos técnicos a 40, porque muitos rastreadores
não executam JavaScript. Quando dois bloqueadores limitam o mesmo componente, vale o teto mais
baixo.

| Bloqueador               | Limite | Componente limitado   |
| ------------------------ | ------ | --------------------- |
| `noindex_or_error`       | 20     | Fundamentos técnicos  |
| `no_https`               | 40     | Fundamentos técnicos  |
| `poor_core_web_vitals`   | 50     | Fundamentos técnicos  |
| `csr_only_rendering`     | 40     | Fundamentos técnicos  |
| `oversized_html`         | 60     | Fundamentos técnicos  |
| `thin_content`           | 35     | Qualidade do conteúdo |
| `no_structured_data`     | 25     | Dados estruturados    |
| `live_retrieval_blocked` | 30     | Citabilidade em IA    |

`no_structured_data` não dispara quando a página tem Microdata ou RDFa sem JSON-LD. Esses tipos
contam na cobertura, e a pontuação de dados estruturados não tem a parte de validação.

`live_retrieval_blocked` só dispara quando o robots.txt fecha o caminho auditado para todos os bots
de recuperação em tempo real (Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, Claude-SearchBot e
PerplexityBot), ou seja, cada um é `blocked` ou `restricted`. O ClaudeBot fica de fora, porque é um
bot de treino.

O `noindex_or_error` também dispara quando o robots.txt fecha o caminho auditado para o Googlebot.
Já o `oversized_html` só dispara quando o canonical, o meta robots, o JSON-LD ou o conteúdo
principal ficam depois do corte de 2 MiB (`discovery.auditedPage.criticalPastIndexLimit`).

Com dados de campo do CrUX apenas da origem, os fundamentos técnicos mantêm o peso dos Core Web
Vitals e recebem evidência `mixed`. Só dados CrUX da URL resultam em evidência `direct`. Sem dados
de campo do CrUX para a URL nem para a origem, os fundamentos técnicos redistribuem o peso dos Core
Web Vitals entre as outras partes. Nesse caso, a evidência fica `mixed`, e os Core Web Vitals são
uma estimativa de risco, e não uma medição.

## Achados

Cada achado informa o resultado de uma verificação (`pass`, `warn`, `fail` ou `info`) e tem um id,
como `meta:title` ou `crawlers:GPTBot`. A maioria dos achados não mexe na pontuação, e os ids dos
achados `discovery:` são os que alimentam o `--fail-on`. Veja
[CI e `--fail-on`](/pt-br/guides/ci-and-fail-on/).

## Confiança e evidência

`scores.confidence` e `scores.evidence_quality` descrevem quanta evidência a execução leu. Com uma
chave do CrUX, a mesma URL pode ter outra pontuação numa execução posterior, porque os dados de
campo mudam com o tempo. Já a atualidade mede a idade de `dates.modified` em relação a `fetchedAt`,
e não ao relógio atual. Por isso, o mesmo payload sempre gera a mesma pontuação.

A CLI calcula `scores.confidence` como cobertura da amostra × 0,4 + atualidade dos dados × 0,3 +
qualidade da evidência × 0,3:

- Cobertura da amostra: a parcela dos cinco componentes que receberam pontuação. Com menos de 10
  blocos de citabilidade de 25 palavras ou mais, a citabilidade em IA conta como meio componente.
- Atualidade dos dados: 100 com dados de campo do CrUX e 50 sem eles.
- Qualidade da evidência: a média, entre os componentes pontuados, de `direct` 100, `mixed` 75,
  `proxy` 60, `lab` 50, `inferred` 40 e `insufficient` 0.

A CLI arredonda o valor para um número inteiro antes de definir o rótulo. O resultado é `high` a
partir de 80, `medium` de 60 a 79 e `low` abaixo de 60. Nem a confiança nem o tipo de evidência
alteram uma pontuação.
