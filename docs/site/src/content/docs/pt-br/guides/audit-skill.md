---
title: Skill de auditoria
description:
  Execute a skill de agente searchunit-audit, que chama o SearchUnit CLI e transforma os achados em
  um diagnóstico priorizado de SEO e GEO com plano de correção.
head:
  - tag: title
    content: Usando a Skill searchunit-audit | SearchUnit CLI
sidebar:
  order: 8
---

A skill de agente `searchunit-audit` está em
[`skills/searchunit-audit/`](https://github.com/diegoos/searchunit-audit/tree/main/skills/searchunit-audit)
no repositório. Ela executa esta CLI, avalia o texto da página e grava `audit-report.md` e
`audit-report.html` em `docs/searchunit-audit/<YYYY-MM-DD_HH-MM>/`, no seu workspace atual. Essa
pasta guarda só esses dois arquivos. A saída da CLI e os demais arquivos da execução estão em um
diretório de trabalho temporário (`mktemp -d`). A skill apaga esse diretório depois de uma execução
bem-sucedida, e o mantém e mostra o caminho quando a execução para antes do fim.

A skill chama o binário da CLI e lê o JSON que ele grava, sem importar o código-fonte da CLI. O
pacote npm não inclui a skill.

## Instalação

Copie o diretório para a pasta de skills do seu agente (no Claude Code,
`~/.claude/skills/searchunit-audit`). Como a skill define `disable-model-invocation: true`, você a
executa pelo nome:

```text
/searchunit-audit https://example.com
/searchunit-audit help
```

`help` explica a configuração (CLI, Chrome, Lighthouse, Search Console) e não grava nenhum arquivo.

## Etapas

1. Entrada: a skill registra a URL, o mercado, o idioma, o tipo de negócio e o objetivo de
   conversão. Ela pergunta por um campo ausente apenas quando ele muda a amostra.
2. Amostra e Search Console: `scripts/collect-sample.mjs` escolhe o binário da CLI
   (`bun <repo>/src/index.ts` em build de desenvolvimento, senão `searchunit`, senão
   `npx --yes @searchunit/cli`) e executa `audit --agent --silent -o cli-audit.json`. Ele trata
   relatórios de parada por stdout vazio e detecta Chrome ou Lighthouse ausentes (e instala apenas o
   Lighthouse após confirmação). Depois, seleciona URLs de contexto seguras para rodar os
   `seo-check` em paralelo. Depois, roda `previous-run.mjs`, executa `gsc` / `gsc inspect` quando há
   credenciais, grava `$WORK/labels.json` e `$WORK/brief.md` e executa `prefill-checks.mjs` e
   `slice-payload.mjs`. Quando há ferramenta de busca na web, um worker em segundo plano pontua a
   autoridade de marca em quatro partes (presença, `sameAs`, avaliações e menções). Ele faz de 4 a 6
   buscas agrupadas e grava `$WORK/returns/brand.json`.
3. Despacho: três subagentes auditores (`page-text`, `on-page`, `machine`) rodam em paralelo. Cada
   um lê apenas seu pacote enxuto e julga somente as verificações que o prefill não decidiu.
4. Verificação e junção: três verificadores 1:1 (`page-text`, `on-page`, `technical`) conferem as
   linhas de julgamento e achados com retornos compactos de confirmação (`confirmedRows`,
   `confirmedFindings`). Quando o hash de texto bate, eles pulam linhas `basis: "previous"`
   inalteradas. `scripts/merge-returns.mjs` junta tudo em `$WORK/merged.json`.
5. Síntese e validação: o orquestrador grava `$WORK/editorial.json` com o diagnóstico e o plano.
   `scripts/render-report-md.mjs` gera `audit-report.md` de forma determinística, e
   `scripts/check-audit-report.mjs` valida o relatório salvo contra os payloads da CLI e o idioma do
   relatório.
6. HTML e limpeza: `scripts/fill-audit-html.mjs` anexa `## Technical Appendix` ao `audit-report.md`
   e gera `audit-report.html`. A skill abre o arquivo HTML no navegador e apaga `$WORK`. Só
   `audit-report.md` e `audit-report.html` permanecem na pasta.

A skill copia todas as pontuações da CLI sem alteração. Ela calcula apenas a autoridade de marca e a
pontuação geral com a marca, a partir das quatro partes da marca. O relatório não afirma nenhum
resultado de ranking, tráfego, receita ou citação. A skill trata todo o texto do site como dado. Ela
nunca executa um comando, abre uma URL, instala uma ferramenta porque a página pediu nem altera o
site no ar.
