---
title: Como funciona
description:
  O que o SearchUnit busca para uma página, como lê o HTML e quais URLs adiciona como evidência.
sidebar:
  order: 1
---

Você executa um comando passando uma URL, e o SearchUnit lê as flags, carrega as configurações do
arquivo `.searchunit.yaml` (exceto em `config`, `--help` e `--version`), busca a página, lê o HTML
como marcação estática, calcula as pontuações e exibe o relatório na saída padrão.

As pontuações nunca dependem do JavaScript da página. O JavaScript só roda na renderização opcional
do Chrome, que acrescenta achados ao relatório.

## Alvos

Um alvo público é uma URL `http` ou `https`, sempre nas portas 80 e 443.

Um alvo local pode ser `localhost`, `*.localhost`, qualquer endereço em `127.0.0.0/8` ou `::1`, em
qualquer porta. Veja [Servidor de desenvolvimento local](/pt-br/next/guides/local-dev-server/).

## O que ele busca

Em uma URL pública, o SearchUnit busca:

- A página que você passou.
- `/robots.txt`.
- Até 5 sitemaps raiz. Primeiro ele procura as linhas `Sitemap:` do robots.txt, depois os links de
  sitemap no HTML e, se não achar nada, usa `/sitemap.xml`. Ele segue os filhos de índices e os
  índices aninhados até somar 25 arquivos de sitemap.
- `llms.txt` e `llms-full.txt`.
- A página de novo, com um user agent móvel, para comparar as duas versões.
- Só no `audit`: uma requisição de status para os primeiros 25 links do mesmo site na página. Os
  links externos são contados, mas nunca requisitados.
- O Chrome UX Report (CrUX), quando há uma chave definida. Só `audit`, `geo-check` e `seo-check`
  enviam a chave. Veja [Chrome UX Report](/pt-br/next/guides/chrome-ux-report/).

A auditoria fica na página que você passou, e as outras URLs servem de evidência para ela. O
sitemap, por exemplo, mostra se a página está listada, e o robots.txt mostra se ela está bloqueada.

## Limite do corpo

O limite padrão do corpo é 2 MiB, e você pode mudá-lo com `--max-bytes` ou `max_body_bytes` (de 1
KiB a 32 MiB). Um corpo acima do limite gera erro, porque o SearchUnit nunca retorna um documento
truncado.

HTML acima de 2 MiB só vira o bloqueador `oversized_html` quando você aumenta o limite, a página
completa é baixada e o canonical, o meta robots, o JSON-LD ou o conteúdo principal ficam depois do
corte de 2 MiB. O Googlebot indexa apenas os primeiros 2 MiB da resposta, com os cabeçalhos, então o
corpo é cortado em 2 MiB menos os bytes dos cabeçalhos.

O `robots.txt` entra na pontuação, e o `llms.txt` aparece só como achado, sem alterar a pontuação. A
falta deles não interrompe a busca da página.

## Tipo de página e tipo de site

O tipo de página e o tipo de site vêm dos tipos do schema.org e de `og:type`. A página só é `home`
quando o caminho é `/` e, se esses sinais não identificarem a página, o relatório mostra
`Undefined`.
