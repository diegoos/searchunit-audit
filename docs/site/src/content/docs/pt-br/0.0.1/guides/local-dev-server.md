---
title: Servidor de desenvolvimento local
description: Audite uma página em localhost antes de publicar e leia os achados
  de prontidão HTTPS.
sidebar:
  order: 3
slug: pt-br/0.0.1/guides/local-dev-server
---

Um alvo local pode ser `localhost`, `*.localhost`, qualquer endereço em `127.0.0.0/8` (como
`127.0.0.1`) ou `::1`, em qualquer porta. Use-o para auditar o servidor de desenvolvimento antes de
a página ir ao ar.

```bash
searchunit audit localhost:3000
searchunit audit http://127.0.0.1:8080/blog/post
```

Em loopback, um alvo sem esquema usa `http://`.

## O que muda no loopback

* Redirecionamentos, robots.txt, sitemap e llms.txt podem ficar na mesma porta de loopback.
* Outros hosts privados, link-local e de metadados são recusados, assim como uma URL pública que
  redireciona para o loopback.
* A CLI não chama o CrUX para uma URL de loopback, por isso os fundamentos técnicos ficam `N/A`.
  Veja [Pontuações](/pt-br/0.0.1/guides/scores/).
* Uma origem de loopback conta como contexto seguro, então as verificações de E-E-A-T e de HTTPS
  técnico a tratam como HTTPS. Como os navegadores ignoram o HSTS em loopback, ele não é contado.

## Resolução de nomes

Um nome de loopback pode resolver para vários endereços. O SearchUnit fixa o primeiro deles, na
ordem de consulta, que aceita uma conexão TCP na porta, esperando até 300 ms por endereço. Se nenhum
aceitar, ele fica com o primeiro registro. Assim, um servidor de desenvolvimento que escuta só em
`127.0.0.1` pode ser auditado como `http://localhost:<port>`.

## Prontidão HTTPS

Em um alvo de loopback, `discovery.httpsReadiness` lista o que vai quebrar na URL HTTPS de produção:

* `insecureSubresources`: recursos `http:` na página.
* `insecureUrls`: valores `http:` no canonical, em `og:url`, no hreflang ou nas URLs do JSON-LD.
* `devHostUrls`: URLs que usam um host de loopback ou a porta da página, em qualquer host. A
  verificação olha o canonical, `og:url`, hreflang e os valores `url` e `@id` do JSON-LD (em
  qualquer profundidade), além das URLs de script e de folha de estilo da origem da página
  (`sameHostResources`).

O achado `discovery:https` informa `pass`, `info` ou `warn` com base nessas listas, e cada lista
guarda até 10 entradas. Em uma URL pública, o campo é `null`.
