---
title: Início rápido
description: Execute sua primeira auditoria em uma URL pública ou em um servidor
  de desenvolvimento em localhost, e salve um relatório.
sidebar:
  order: 2
slug: pt-br/0.0.1/quick-start
---

## Auditar uma URL pública

```bash
npx @searchunit/cli audit https://example.com
```

O relatório sai na saída padrão (stdout), enquanto o progresso e as linhas `Wrote ...` vão para o
stderr. Use `--silent` se quiser escondê-los.

## Auditar um servidor de desenvolvimento

```bash
npx @searchunit/cli audit http://localhost:3000
```

Se você omitir o esquema, um alvo localhost usa `http://`. Veja
[Servidor de desenvolvimento local](/pt-br/0.0.1/guides/local-dev-server/).

## Escolher uma saída

```bash
npx @searchunit/cli audit https://example.com --format=json
npx @searchunit/cli audit https://example.com --format=markdown
npx @searchunit/cli audit https://example.com --agent
```

* `--format` define o formato da saída padrão: `table`, `json`, `html` ou `markdown`.
* `--agent` imprime os dados da auditoria em Markdown simples na saída padrão e, nela, tem
  prioridade sobre `--format`.

## Salvar um relatório

```bash
npx @searchunit/cli audit https://example.com -o ./reports/audit.md
npx @searchunit/cli audit https://example.com -o ./reports/audit.json
```

O `-o` grava um arquivo, e a extensão (`.json` ou `.md`) define o conteúdo dele. A saída padrão
continua seguindo `--format`.

## Verificar falhas em um script

```bash
npx @searchunit/cli audit https://example.com --fail-on fail
```

O comando sai com código 1 quando um bloqueador crítico ou um achado `discovery` falha. Veja
[CI e `--fail-on`](/pt-br/0.0.1/guides/ci-and-fail-on/).

## Próximos passos

* [Como funciona](/pt-br/0.0.1/guides/how-it-works/) explica quais URLs a CLI busca.
* [Pontuações](/pt-br/0.0.1/guides/scores/) explica os cinco componentes e as pontuações por tipo.
* [Comandos](/pt-br/0.0.1/reference/commands/) lista todos os comandos.
