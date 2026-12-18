---
title: CI e --fail-on
description:
  Use --fail-on em scripts e pipelines de CI para encerrar com código 1 diante de bloqueadores
  críticos ou achados de discovery em audit, geo-check e seo-check.
head:
  - tag: title
    content: Integração com CI e --fail-on | SearchUnit CLI
sidebar:
  order: 7
---

Com `--fail-on`, o comando sai com código 1 quando uma verificação falha no limite ou abaixo dele.
Use `fail` para parar nas falhas ou `warn` para parar também nos avisos.

```bash
searchunit audit https://example.com --fail-on fail --silent
searchunit seo-check https://example.com --fail-on warn --silent
```

## O que conta

| Comando                                                                       | Conta para `--fail-on`                                        |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `audit`                                                                       | Bloqueadores críticos e achados com `source === 'discovery'`. |
| `geo-check`, `seo-check`                                                      | Os bloqueadores e os achados `discovery` somente desse tipo.  |
| `schema-check`, `robots-check` e as outras verificações que fazem requisições | O status do analisador.                                       |
| `google-profile`, `gsc`, `config`                                             | Nada. Eles ignoram `--fail-on`.                               |

No `audit`, as verificações adicionais das ferramentas ficam fora do `--fail-on`, e a falta do
Chrome ou do Lighthouse nunca faz a execução falhar.

## O que cada tipo conta

O `seo-check` conta estes bloqueadores: `noindex_or_error`, `no_https`, `poor_core_web_vitals`,
`csr_only_rendering`, `oversized_html`, `thin_content` e `no_structured_data`. Ele também conta
estes achados `discovery:`: `page-class`, `robots`, `sitemap`, `sitemap-indexable`, `crux`,
`redirects`, `search-crawlers`, `mobile`, `render`, `render-blocking` e `response-headers`. Os dois
últimos só dão `info` ou `pass` e nunca fazem a execução falhar.

O `geo-check` conta o bloqueador `live_retrieval_blocked` e os achados `discovery:page-class` e
`discovery:llms`. A falta do `llms.txt` é `info`, então não derruba a execução.

Para essas verificações, uma regra do robots.txt que fecha o caminho auditado conta como fechada.
Isso vale para o site inteiro (`blocked`) ou só para parte dele (`restricted`).

## Exemplo de etapa no GitHub Actions

```yaml
- name: Procurar falhas de SEO e GEO na página
  run: npx --yes @searchunit/cli audit https://example.com --fail-on fail --silent
```

No CI, use `--silent` para deixar as linhas de progresso fora do log.

## Descobrir qual verificação falhou

O código de saída só diz que uma verificação falhou. Para saber qual verificação falhou e o motivo,
use `-o` para salvar o relatório (por exemplo, `-o ./reports/audit.json`). Depois, leia a lista
`findings`.
