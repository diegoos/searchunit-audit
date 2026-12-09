---
title: Comandos
description: Cada comando do SearchUnit CLI, seu alias e o que ele imprime.
sidebar:
  order: 1
slug: pt-br/0.0.1/reference/commands
---

Execute `searchunit <command> <target>`. Os aliases executam o mesmo comando.

| Comando            | O que faz                                                                                                                   | Alias                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `audit`            | Pontuação geral, pontuações por tipo, `seo-check`, `geo-check`, todos os achados das ferramentas e a URL do Google Profile. |                                        |
| `geo-check`        | Pontuação GEO por tipo e achados GEO (citabilidade, rastreadores, llms.txt).                                                | `ai-visibility`, `ai-visibility-check` |
| `seo-check`        | Pontuação SEO por tipo e achados técnicos, on-page, de schema e do Discover.                                                |                                        |
| `schema-check`     | JSON-LD na página.                                                                                                          | `schema-markup-check`                  |
| `robots-check`     | `robots.txt` e acesso dos rastreadores de IA.                                                                               | `robots-txt-validator`                 |
| `meta-check`       | Título, description, canonical, Open Graph.                                                                                 | `meta-tags-test`                       |
| `llms-txt-check`   | `llms.txt` e `llms-full.txt`.                                                                                               | `llms-txt-validator`                   |
| `security-headers` | Cabeçalhos HTTP de segurança.                                                                                               | `security-headers-scan`                |
| `google-profile`   | URL do Google Profile para o domínio. Não faz busca.                                                                        | `google-profile-finder`                |
| `gsc`              | Dados somente leitura do Search Console para uma URL. Veja [abaixo](#gsc).                                                  | `search-console`                       |
| `config`           | Lê, define ou remove chaves em `.searchunit.yaml`. Não grava arquivos de relatório.                                         |                                        |

```bash
searchunit audit https://example.com
searchunit audit http://localhost:3000
searchunit audit https://example.com --format=json
searchunit audit https://example.com --agent
searchunit audit https://example.com -o ./reports/audit.md
searchunit schema-check https://example.com -o ./schema.json
searchunit google-profile example.com
```

## audit

O `audit` busca a página, calcula os cinco componentes e imprime as pontuações por tipo, o
`seo-check`, o `geo-check`, todos os achados das ferramentas e a URL do Google Profile. Ele também
verifica o status dos primeiros 25 links do mesmo site e é o único comando que executa a
renderização opcional do Chrome e o laboratório do Lighthouse, mas só com `--agent`, `--format json`
ou um `-o` em `.json`.

Toda execução é uma auditoria de página, com o título `Page Audit` no relatório. Quando o alvo é só
um host, a pontuação é da homepage.

## geo-check

Imprime a pontuação GEO por tipo e os achados GEO. Alias: `ai-visibility`.

## seo-check

Imprime a pontuação SEO por tipo e os achados SEO.

## schema-check, robots-check, meta-check, llms-txt-check, security-headers

Cada um desses comandos busca a página ou os arquivos relacionados e imprime o resultado do
analisador, sem consultar o CrUX.

## google-profile

Monta a URL do Google Profile do domínio que você informar, sem buscar nada. Alias:
`google-profile-finder`.

## gsc

O `gsc` lê o Search Console de uma URL. Sem subcomando, a URL executa todas as leituras, exceto
`check` e `inspect`; com um subcomando, só aquela leitura roda.

| Subcomando          | O que lê                                                                           |
| ------------------- | ---------------------------------------------------------------------------------- |
| `check`             | Se a credencial pode ser usada. Sem URL.                                           |
| `queries`           | Até 10 consultas.                                                                  |
| `pages`             | Até 25 páginas.                                                                    |
| `query-pages`       | Até 50 pares de consulta e página.                                                 |
| `page-queries`      | Até 10 consultas para cada URL amostrada.                                          |
| `sampled-pages`     | Totais para cada URL amostrada.                                                    |
| `search-appearance` | Até 25 valores de aparência na busca.                                              |
| `discover`          | Até 5 páginas do Discover.                                                         |
| `google-news`       | Até 5 páginas do Google News.                                                      |
| `sitemaps`          | Sitemaps enviados no Search Console.                                               |
| `inspect`           | Versão indexada de cada URL amostrada. Esta leitura não envia atualizações de URL. |

```bash
searchunit gsc check
searchunit gsc pages https://example.com
searchunit gsc query-pages https://example.com
searchunit gsc page-queries https://example.com https://example.com/pricing
searchunit gsc inspect https://example.com
```

As URLs extras depois do alvo são URLs amostradas e precisam estar no host do alvo (um `www.` no
início não conta). O SearchUnit descarta duplicatas e as URLs que ele recusa, como URLs privadas ou
que não sejam http, e a amostra tem no máximo 9 URLs, contando o alvo.

`sampled-pages`, `page-queries` e `inspect` leem cada URL amostrada, e uma URL sem subcomando também
executa `sampled-pages` e `page-queries`. As outras leituras não usam a amostra. Nos resultados de
desempenho, a amostra aparece em `urls`.

Veja [Search Console](/pt-br/0.0.1/guides/search-console/) para configurar as credenciais e a janela de
datas.

## config

Lê e grava `.searchunit.yaml`. Veja [Config](/pt-br/0.0.1/reference/config/).

```bash
searchunit config
searchunit config set output json
searchunit config set -g crux_api_key YOUR_KEY
```
