---
title: Opções
description: Cada flag de linha de comando que o SearchUnit CLI lê, com o padrão e a faixa.
sidebar:
  order: 2
slug: pt-br/0.0.1/reference/options
---

As flags têm prioridade sobre o `.searchunit.yaml`.

| Flag                                           | Descrição                                                                                                                                                                      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `-f`, `--format <table\|json\|html\|markdown>` | Formato da saída padrão. Padrão `table`. `html` e `markdown` funcionam em `audit`, `geo-check` e `seo-check`.                                                                  |
| `-o`, `--output <file>`                        | Também grava esse arquivo. A extensão `.json` ou `.md` define o conteúdo do arquivo. A saída padrão continua seguindo `--format`. Não usada por `config`.                      |
| `--json`                                       | Igual a `--format=json`.                                                                                                                                                       |
| `--agent`                                      | A saída padrão é markdown simples dos dados da verificação ou da auditoria. Funciona com todos os comandos. Substitui `--format` na saída padrão. `-o` ainda grava um arquivo. |
| `--silent`                                     | Suprime as linhas de progresso e `Wrote ...` no stderr.                                                                                                                        |
| `--fail-on <fail\|warn>`                       | Sai com código 1 no limite ou abaixo dele. Veja [CI e `--fail-on`](/pt-br/0.0.1/guides/ci-and-fail-on/).                                                                             |
| `--max-bytes <n>`                              | Limite do corpo da resposta. Inteiro em bytes, ou inteiro com o sufixo `kb` ou `mb`. Padrão `2mb`. Faixa de 1 KiB a 32 MiB. Acima do limite é erro.                            |
| `--init-date <YYYY-MM-DD>`                     | Início da consulta do `gsc`. Uma data preenche o outro lado com 30 dias.                                                                                                       |
| `--end-date <YYYY-MM-DD>`                      | Fim da consulta do `gsc`. Uma data preenche o outro lado com 30 dias.                                                                                                          |
| `-g`, `--global`                               | `config`: lê e grava `$HOME/.searchunit.yaml`.                                                                                                                                 |
| `--color` / `--no-color`                       | Força a cor ANSI ligada ou desligada.                                                                                                                                          |
| `-h`, `--help`                                 | Mostra a ajuda.                                                                                                                                                                |
| `-V`, `--version`                              | Imprime a versão.                                                                                                                                                              |

## Formatos

* `table` é o padrão, pensado para quem usa o terminal.
* `json` imprime o payload completo. O texto do site que vem nele não é confiável, e os caracteres
  de formato invisíveis e os controles C1 são removidos.
* `html` imprime uma página de relatório na saída padrão.
* `markdown` grava um relatório em Markdown.

O `--agent` imprime os mesmos dados em Markdown simples. A saída começa com um aviso de que o texto
do site não é confiável, e cada string aparece como um literal de string JSON.

## Códigos de saída

* `0`: o comando terminou. Uma verificação pulada, como o `gsc` sem credencial, também sai com 0.
* `1`: o limite de `--fail-on` foi atingido (veja
  [CI e `--fail-on`](/pt-br/0.0.1/guides/ci-and-fail-on/)). O `config remove` de uma chave que não está
  definida também sai com 1.
* `2`: erro de uso ou de execução, como um comando desconhecido ou uma busca que falhou.
