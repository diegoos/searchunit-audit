---
title: Servidor de desenvolvimento local
description:
  Audite uma página rodando em localhost antes do deploy em produção, mantenha redes privadas
  bloqueadas e leia os achados de prontidão HTTPS.
head:
  - tag: title
    content: Auditar Servidor Localhost | SearchUnit CLI Docs
sidebar:
  order: 3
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

- Redirecionamentos, robots.txt, sitemap e llms.txt podem estar na mesma porta de loopback.
- A CLI recusa outros hosts privados, link-local e de metadados, assim como uma URL pública que
  redireciona para o loopback.
- A CLI não chama o CrUX para uma URL de loopback e pontua os fundamentos técnicos sem Core Web
  Vitals de campo. Veja [Pontuações](/pt-br/guides/scores/).
- Uma origem de loopback conta como contexto seguro, então as verificações de E-E-A-T e de HTTPS
  técnico a tratam como HTTPS. Como os navegadores ignoram o HSTS em loopback, a CLI não conta esse
  cabeçalho.

## Resolução de nomes

Um nome de loopback pode resolver para mais de um endereço. O SearchUnit fixa o primeiro endereço,
na ordem de consulta, que aceita uma conexão TCP na porta. Ele espera até 300 ms por endereço. Se
nenhum aceitar, ele fica com o primeiro registro. Assim, você pode auditar como
`http://localhost:<port>` um servidor de desenvolvimento que escuta só em `127.0.0.1`.

## Prontidão HTTPS

Em um alvo de loopback, `discovery.httpsReadiness` lista o que vai quebrar na URL HTTPS de produção:

- `insecureSubresources`: recursos `http:` na página.
- `insecureUrls`: valores `http:` no canonical, em `og:url`, no hreflang ou nas URLs do JSON-LD.
- `devHostUrls`: valores de canonical, `og:url`, hreflang e `url` ou `@id` do JSON-LD que apontam
  para um host de loopback ou porta de desenvolvimento. A lista também inclui os subrecursos do
  mesmo host que caem nesse critério.

O achado `discovery:https` informa `pass`, `info` ou `warn` com base nessas listas, e cada lista
guarda até 10 entradas. Em uma URL pública, o campo é `null`.
