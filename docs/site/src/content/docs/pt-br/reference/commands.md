---
title: Comandos
description:
  Referência completa dos comandos do SearchUnit CLI, aliases, argumentos obrigatórios e formatos de
  saída para auditorias de página, crawlers e schema.
head:
  - tag: title
    content: Referência de Comandos e Aliases | SearchUnit CLI
sidebar:
  order: 1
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
| `google-profile`   | URL do Google Profile para o domínio. Não faz requisições.                                                                  | `google-profile-finder`                |
| `gsc`              | Dados somente leitura do Search Console para uma URL. Veja [a seção gsc](#gsc).                                             | `search-console`                       |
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

O `audit` busca a página e calcula os cinco componentes. Ele imprime as pontuações por tipo, o
`seo-check`, o `geo-check`, todos os achados das ferramentas e a URL do Google Profile. Ele também
verifica o status dos primeiros 25 links do mesmo site. Além disso, é o único comando que executa a
renderização opcional do Chrome e o laboratório do Lighthouse, mas só com `--agent`, `--format json`
ou um `-o` em `.json`.

Toda execução é uma auditoria de página, com o título `Page Audit` no relatório. Quando o alvo é só
um host, a pontuação é da homepage.

## geo-check

Imprime a pontuação GEO por tipo e os achados GEO. Aliases: `ai-visibility`, `ai-visibility-check`.

## seo-check

Imprime a pontuação SEO por tipo e os achados SEO.

## schema-check, robots-check, meta-check, llms-txt-check, security-headers

Cada um desses comandos busca a página ou os arquivos relacionados e imprime o resultado do
analisador, sem consultar o CrUX.

## google-profile

Monta a URL do Google Profile do domínio que você informar, sem fazer requisições. Alias:
`google-profile-finder`.

## gsc

O `gsc` lê o Search Console de uma URL. Sem subcomando, a URL executa todas as leituras, exceto
`check` e `inspect`. Com um subcomando, só aquela leitura roda.

| Subcomando          | O que lê                                                                 |
| ------------------- | ------------------------------------------------------------------------ |
| `check`             | Verifica se a credencial funciona. Sem URL.                              |
| `queries`           | Até 10 consultas.                                                        |
| `pages`             | Até 25 páginas.                                                          |
| `query-pages`       | Até 50 pares de consulta e página.                                       |
| `page-queries`      | Até 10 consultas para cada URL amostrada.                                |
| `sampled-pages`     | Totais para cada URL amostrada.                                          |
| `search-appearance` | Até 25 valores de aparência na busca.                                    |
| `discover`          | Até 5 páginas do Discover.                                               |
| `google-news`       | Até 5 páginas do Google News.                                            |
| `sitemaps`          | Sitemaps enviados no Search Console.                                     |
| `inspect`           | Versão indexada de cada URL. Esta leitura não envia atualizações de URL. |

```bash
searchunit gsc check
searchunit gsc pages https://example.com
searchunit gsc query-pages https://example.com
searchunit gsc inspect https://example.com
```

Cada URL depois do alvo é uma URL amostrada. A CLI mantém só as que estão no host do alvo (um `www`
inicial não conta) e descarta outros hosts, URLs recusadas e duplicadas. A lista tem no máximo 9
URLs, com o alvo. `sampled-pages`, `page-queries` e `inspect` leem cada URL amostrada, e a leitura
completa (`gsc URL`) também executa `sampled-pages` e `page-queries` para elas.

Veja [Search Console](/pt-br/guides/search-console/) para configurar as credenciais e a janela de
datas.

## config

Lê e grava `.searchunit.yaml`. Veja [Config](/pt-br/reference/config/).

```bash
searchunit config
searchunit config set output json
searchunit config set -g crux_api_key YOUR_KEY
```
