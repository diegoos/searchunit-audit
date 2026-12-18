---
title: Opções
description:
  Referência de cada flag de linha de comando suportada pelo SearchUnit CLI, incluindo valores
  padrão, faixas válidas, formatos de saída e --fail-on.
head:
  - tag: title
    content: Flags e Opções de Linha de Comando | SearchUnit
sidebar:
  order: 2
---

As flags têm prioridade sobre o `.searchunit.yaml`.

| Flag                                           | Descrição                                                                                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `-f`, `--format <table\|json\|html\|markdown>` | Formato da saída padrão. Padrão `table`. `html` e `markdown` funcionam em `audit`, `geo-check` e `seo-check`.                                                                  |
| `-o`, `--output <file>`                        | Também grava esse arquivo. A extensão `.json` ou `.md` define o conteúdo do arquivo. A saída padrão ainda usa `--format`. `config` rejeita com código 2.                       |
| `--json`                                       | Igual a `--format=json`.                                                                                                                                                       |
| `--agent`                                      | A saída padrão é markdown simples dos dados da verificação ou da auditoria. Funciona com todos os comandos. Substitui `--format` na saída padrão. `-o` ainda grava um arquivo. |
| `--silent`                                     | Suprime as linhas de progresso, `Wrote ...`, `Created ...` / `Updated ...` (`config`) e linhas `note:` de binário ausente no stderr.                                           |
| `--fail-on <fail\|warn>`                       | Sai com código 1 no limite ou abaixo dele. Veja [CI e `--fail-on`](/pt-br/guides/ci-and-fail-on/).                                                                             |
| `--max-bytes <n>`                              | Limite do corpo da resposta. Inteiro em bytes, ou inteiro com o sufixo `kb` ou `mb`. Padrão `2mb`. Faixa de 1 KiB a 32 MiB. Passar do limite gera erro.                        |
| `--init-date <YYYY-MM-DD>`                     | Somente `gsc`: início da consulta. Uma data preenche o outro lado com 30 dias. Outros comandos saem com código 2.                                                              |
| `--end-date <YYYY-MM-DD>`                      | Somente `gsc`: fim da consulta. Uma data preenche o outro lado com 30 dias. Outros comandos saem com código 2.                                                                 |
| `-g`, `--global`                               | `config`: lê e grava `$HOME/.searchunit.yaml`.                                                                                                                                 |
| `--color` / `--no-color`                       | Força a cor ANSI ligada ou desligada.                                                                                                                                          |
| `-h`, `--help`                                 | Mostra a ajuda.                                                                                                                                                                |
| `-V`, `--version`                              | Imprime a versão.                                                                                                                                                              |

## Formatos

- `table` é o padrão, pensado para quem usa o terminal.
- `json` imprime o payload completo. O texto do site que vem nele não é confiável, e a saída JSON
  remove os caracteres de formato invisíveis e os controles C1.
- `html` imprime uma página de relatório na saída padrão.
- `markdown` grava um relatório em Markdown.

O `--agent` imprime os mesmos dados em Markdown simples. A saída começa com um aviso de que o texto
do site não é confiável, e cada string aparece como um literal de string JSON.

## Códigos de saída

- `0`: o comando rodou. Um `gsc` que pula a execução (por exemplo, sem credencial) também sai com
  código 0.
- `1`: o `--fail-on` encontrou um bloqueador ou achado (veja
  [CI e `--fail-on`](/pt-br/guides/ci-and-fail-on/)). O mesmo ocorre quando
  `searchunit config remove <key>` roda para uma chave ausente no arquivo selecionado.
- `2`: erro de uso, como uma flag desconhecida, `-o` com `config` ou `--init-date` com outro
  comando, ou erro de execução.
