---
title: Pontuações
description: Como funcionam a pontuação geral, os cinco componentes, as
  pontuações por tipo, os bloqueadores e os achados.
sidebar:
  order: 2
slug: pt-br/0.0.1/guides/scores
---

A pontuação geral é uma média ponderada de cinco componentes, cada um indo de 0 a 100.

| Componente                        | Peso   | O que lê                                                                                                                 |
| --------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------ |
| Citabilidade e visibilidade em IA | 31,25% | Blocos de resposta, trechos autocontidos, estrutura, estatísticas.                                                       |
| Qualidade do conteúdo             | 25%    | Autor, datas e atualidade, contagem de palavras do conteúdo principal, sinais editoriais, texto alternativo das imagens. |
| Fundamentos técnicos              | 18,75% | Status, robots.txt, sitemap, indexabilidade, HTTPS e cabeçalhos de segurança, viewport, Core Web Vitals de campo (CrUX). |
| Dados estruturados                | 12,5%  | Tipos de schema esperados para o tipo de página, propriedades obrigatórias, grafo de entidades.                          |
| Otimização para plataformas       | 12,5%  | Acesso dos rastreadores de IA, llms.txt, formatos de resposta, sinais de entidade.                                       |

O relatório usa outros nomes para dois componentes: `AI citability` aparece no lugar de
`Citabilidade e visibilidade em IA`, e `Content quality (E-E-A-T)` no lugar de
`Qualidade do conteúdo`.

Um componente sem evidência fica `N/A` e sai da média.

## Pontuações por tipo

O relatório também mostra três pontuações por tipo:

* `overview` usa os cinco componentes.
* `seo` usa qualidade do conteúdo, fundamentos técnicos e dados estruturados.
* `geo` usa citabilidade em IA e otimização para plataformas.

O `geo-check` exibe a pontuação GEO por tipo, e o `seo-check`, a pontuação SEO.

## Bloqueadores

Um bloqueador põe um teto em um componente. Uma página renderizada só no cliente
(`csr_only_rendering`), por exemplo, limita a citabilidade em IA a 40, porque os rastreadores de IA
não executam JavaScript.

| Bloqueador               | Limite | Componente limitado   |
| ------------------------ | ------ | --------------------- |
| `noindex_or_error`       | 20     | Fundamentos técnicos  |
| `no_https`               | 40     | Fundamentos técnicos  |
| `poor_core_web_vitals`   | 50     | Fundamentos técnicos  |
| `csr_only_rendering`     | 40     | Citabilidade em IA    |
| `oversized_html`         | 60     | Fundamentos técnicos  |
| `thin_content`           | 35     | Qualidade do conteúdo |
| `no_structured_data`     | 25     | Dados estruturados    |
| `live_retrieval_blocked` | 30     | Citabilidade em IA    |

`live_retrieval_blocked` só dispara quando todos os bots de recuperação em tempo real (como
Googlebot, Bingbot ou ClaudeBot) estão `blocked`. Um bot `restricted` não entra nessa conta.

Sem Core Web Vitals de campo, os fundamentos técnicos ficam `N/A`, mas os bloqueadores desse
componente continuam aparecendo e contando para `--fail-on`.

## Achados

Cada achado informa o resultado de uma verificação (`pass`, `warn`, `fail` ou `info`) e tem um id,
como `meta:title` ou `crawlers:GPTBot`. A maioria dos achados não mexe na pontuação, e os ids dos
achados `discovery:` são os que alimentam o `--fail-on`. Veja
[CI e `--fail-on`](/pt-br/0.0.1/guides/ci-and-fail-on/).

## Confiança e evidência

`scores.confidence` e `scores.evidence_quality` descrevem quanta evidência a execução leu. Com uma
chave do CrUX, a mesma URL pode ter outra pontuação numa execução posterior, porque os dados de
campo mudam com o tempo. Já a atualidade mede a idade de `dates.modified` em relação a `fetchedAt`,
e não ao relógio atual, então o mesmo payload sempre gera a mesma pontuação.
