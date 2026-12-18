---
title: Como funciona
description:
  Entenda o que o SearchUnit CLI busca para uma página auditada, como interpreta o HTML estático
  para SEO e GEO e quais URLs registra como evidência.
head:
  - tag: title
    content: Como o SearchUnit CLI Audita HTML | SearchUnit CLI
sidebar:
  order: 1
---

Você executa um comando com uma URL. O SearchUnit lê as flags, carrega `.searchunit.yaml` (exceto em
`config`, `--help` e `--version`) e busca a página. Depois, lê o HTML estático, calcula as
pontuações e mostra o relatório na saída padrão.

As pontuações nunca dependem do JavaScript da página. O JavaScript só roda na renderização opcional
do Chrome, que acrescenta achados ao relatório.

## Alvos

Um alvo público é uma URL `http` ou `https`, sempre nas portas 80 e 443.

Um alvo local pode ser `localhost`, `*.localhost`, qualquer endereço em `127.0.0.0/8` ou `::1`, em
qualquer porta. Veja [Servidor de desenvolvimento local](/pt-br/guides/local-dev-server/).

## O que ele busca

Para `audit`, `geo-check` e `seo-check` em uma URL pública, o SearchUnit busca:

- A página que você passou.
- `/robots.txt`.
- Até 5 sitemaps raiz. Primeiro ele procura as linhas `Sitemap:` do robots.txt, depois os links de
  sitemap no HTML e, se não achar nada, usa `/sitemap.xml`. Ele segue os filhos de índices e os
  índices aninhados até somar 25 arquivos de sitemap.
- `llms.txt` e `llms-full.txt`.
- A página de novo, com um user agent móvel, para comparar as duas versões.
- Só no `audit`: uma requisição de status para os primeiros 25 links do mesmo site na página. O
  SearchUnit conta os links externos, mas nunca os requisita.
- O Chrome UX Report (CrUX), quando há uma chave definida. Só `audit`, `geo-check` e `seo-check`
  enviam a chave. Veja [Chrome UX Report](/pt-br/guides/chrome-ux-report/).

A auditoria avalia apenas a página que você informou, e as outras URLs são evidência para ela. O
sitemap, por exemplo, mostra se a página está listada, e o robots.txt mostra se ela está bloqueada.

Comandos de verificação específicos buscam só a página ou os arquivos que inspecionam.
`google-profile` não faz requisições, e `gsc` chama a API do Google Search Console.

## Limite do corpo

O limite padrão do corpo é 2 MiB, e você pode mudá-lo com `--max-bytes` ou `max_body_bytes` (de 1
KiB a 32 MiB). Um corpo acima do limite gera erro, porque o SearchUnit nunca retorna um documento
truncado.

HTML acima de 2 MiB só vira o bloqueador `oversized_html` quando você aumenta o limite e o
SearchUnit baixa a página completa. Além disso, o canonical, o meta robots, o JSON-LD ou o conteúdo
principal precisam estar depois do corte de 2 MiB. O Googlebot indexa apenas os primeiros 2 MiB da
resposta, com os cabeçalhos, então o SearchUnit corta o corpo em 2 MiB menos os bytes dos
cabeçalhos.

O `robots.txt` entra na pontuação, e o `llms.txt` aparece só como achado, sem alterar a pontuação. A
falta deles não interrompe a busca da página.

## Tipo de página e tipo de site

O tipo de página e o tipo de site vêm dos tipos do schema.org, de `og:type` e dos sinais de
conteúdo. A página só é `home` quando o caminho é `/` sem query string e nenhum tipo mais específico
(`product`, `article`, `profile` ou `listing`) casa antes. O SearchUnit também classifica como
`listing` uma página fora da raiz com padrão de listagem (`listingPattern`). Se esses sinais não
identificarem a página, o relatório mostra `Undefined`.
