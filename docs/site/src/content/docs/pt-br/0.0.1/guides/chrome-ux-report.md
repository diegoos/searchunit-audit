---
title: Chrome UX Report
description: Adicione uma chave da API do CrUX para incluir Core Web Vitals de
  campo na pontuação de fundamentos técnicos.
sidebar:
  order: 6
slug: pt-br/0.0.1/guides/chrome-ux-report
---

O Chrome UX Report (CrUX) traz dados de campo de usuários reais do Chrome. A chave é opcional, e
você pode defini-la no ambiente ou salvá-la no arquivo de configuração da sua home:

```bash
export CRUX_API_KEY=YOUR_KEY

# ou, uma vez, em $HOME/.searchunit.yaml
searchunit config set -g crux_api_key YOUR_KEY
```

`CRUX_API_KEY` tem prioridade sobre `crux_api_key`, e a CLI não imprime a chave. Os relatórios de
`audit`, `geo-check` e `seo-check`, assim como o JSON dos comandos de verificação (por exemplo
`meta-check` e `schema-check`), trazem `cruxApiKeyAvailable`, que fica `true` quando há uma chave
definida.

## O que a chave muda

`audit`, `geo-check` e `seo-check` enviam a chave para a API do CrUX, e a pontuação de fundamentos
técnicos passa a incluir dados de campo de:

* Largest Contentful Paint (LCP)
* Interaction to Next Paint (INP)
* Cumulative Layout Shift (CLS)

Quando o Google retorna uma classificação, essas três métricas valem um quarto do componente. Uma
classificação `poor` em qualquer uma delas limita o componente a 50 (`poor_core_web_vitals`), mas só
os dados em nível de URL aplicam esse limite. Se a URL não tiver classificação para essas métricas,
a pontuação usa os dados em nível de origem (o site inteiro), que contam como evidência `indirect` e
nunca limitam a página. Como os dados de campo mudam com o tempo, a mesma URL pode ter outra
pontuação numa execução posterior.

## Sem dados de campo

Faltam dados de campo quando não há chave, quando a URL é de loopback ou quando o CrUX não tem
registro para a URL. Nesses casos, os fundamentos técnicos ficam `N/A` com evidência `insufficient`,
e a pontuação geral usa os outros quatro componentes. Mesmo assim, os bloqueadores
`noindex_or_error`, `no_https` e `oversized_html` continuam contando para `--fail-on`.

`schema-check`, `robots-check`, `meta-check`, `llms-txt-check`, `security-headers` e
`google-profile` não chamam o CrUX, então as pontuações deles ignoram a chave.
