---
title: CI e --fail-on
description: Use --fail-on para fazer uma verificação do SearchUnit sair com
  código 1 em um script ou em um job de CI.
sidebar:
  order: 7
slug: pt-br/0.0.1/guides/ci-and-fail-on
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

No `audit`, as verificações informativas das ferramentas ficam fora do `--fail-on`, e a falta do
Chrome ou do Lighthouse nunca faz a execução falhar.

## Exemplo de etapa no GitHub Actions

```yaml
- name: Procurar falhas de SEO e GEO na página
  run: npx --yes @searchunit/cli audit https://example.com --fail-on fail --silent
```

No CI, use `--silent` para deixar as linhas de progresso fora do log.

## Descobrir qual verificação falhou

O código de saída só diz que uma verificação falhou. Para saber qual foi e por quê, salve o
relatório com `-o` (por exemplo, `-o ./reports/audit.json`) e leia a lista `findings`.
