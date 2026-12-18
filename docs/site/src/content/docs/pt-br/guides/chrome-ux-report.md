---
title: Chrome UX Report
description:
  Adicione uma chave da API do CrUX para incluir Core Web Vitals reais de campo (LCP, INP e CLS) na
  pontuação de fundamentos técnicos do SearchUnit CLI.
head:
  - tag: title
    content: Chrome UX Report (CrUX) em Campo | SearchUnit CLI
sidebar:
  order: 6
---

O Chrome UX Report (CrUX) traz dados de campo de usuários reais do Chrome. A chave é opcional, e
você pode defini-la no ambiente ou salvá-la no arquivo de configuração da sua home:

```bash
export CRUX_API_KEY=YOUR_KEY

# ou, uma vez, em $HOME/.searchunit.yaml
searchunit config set -g crux_api_key YOUR_KEY
```

`CRUX_API_KEY` tem prioridade sobre `crux_api_key`, e a CLI não imprime a chave. Os relatórios de
`audit`, `geo-check` e `seo-check` e o JSON dos comandos de verificação (por exemplo `meta-check` e
`schema-check`) trazem `cruxApiKeyAvailable`. O campo fica `true` quando há uma chave definida.

## O que a chave muda

Só `audit`, `geo-check` e `seo-check` enviam a chave para a API do CrUX. Com ela, a pontuação de
fundamentos técnicos passa a incluir dados de campo de:

- Largest Contentful Paint (LCP)
- Interaction to Next Paint (INP)
- Cumulative Layout Shift (CLS)

Quando o Google retorna uma classificação, essas três métricas valem um quarto do componente. Um LCP
ou INP `poor` limita o componente a 50 (`poor_core_web_vitals`), mas só quando o registro é da URL
auditada (evidência `direct`). Um CLS `poor` baixa a pontuação, sem aplicar esse limite. Os dados da
origem (o site inteiro) entram na pontuação, definem a evidência dos fundamentos técnicos como
`mixed` e nunca limitam o componente. Como os dados de campo mudam com o tempo, a mesma URL pode ter
outra pontuação numa execução posterior.

## Sem dados de campo

Faltam dados de campo quando não há chave ou quando a URL é de loopback. Eles também faltam quando o
CrUX não tem registro da URL nem da origem. Nesses casos, os fundamentos técnicos distribuem o peso
dos Core Web Vitals entre as outras partes, com evidência `mixed`. Os Core Web Vitals passam a ser
uma estimativa de risco, e não uma medição.

`schema-check`, `robots-check`, `meta-check`, `llms-txt-check`, `security-headers` e
`google-profile` não chamam o CrUX, então as pontuações deles ignoram a chave.
