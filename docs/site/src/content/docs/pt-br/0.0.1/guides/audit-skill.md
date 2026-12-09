---
title: Skill de auditoria
description: Execute a skill de agente searchunit-audit, que chama esta CLI e
  escreve um diagnóstico com um plano de correção.
sidebar:
  order: 8
slug: pt-br/0.0.1/guides/audit-skill
---

A skill de agente `searchunit-audit` fica em
[`skills/searchunit-audit/`](https://github.com/diegoos/searchunit-audit/tree/main/skills/searchunit-audit)
no repositório e diagnostica uma página: ela executa esta CLI, avalia o texto da página e grava
`audit-report.md` e `audit-report.html` em `docs/searchunit-audit/<YYYY-MM-DD_HH-MM>/`, dentro do
seu workspace atual.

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
   conversão, e só pergunta por um campo ausente quando ele muda a amostra.
2. Amostra: a skill executa `audit --agent --silent -o cli-audit.json` e, depois, `seo-check` em
   algumas URLs de contexto. Se o Chrome ou o Lighthouse faltar e a auditoria precisar dele, ela
   pergunta uma vez antes de instalar qualquer coisa. O binário usado é o primeiro que funcionar: um
   build de desenvolvimento (`bun <repo>/src/index.ts`) quando você pede um ou quando a skill roda
   dentro do repositório da CLI; se não, um `searchunit` local; e, por último,
   `npx --yes @searchunit/cli`.
3. Search Console: se uma credencial já estiver definida, a skill executa `gsc`; se não, o relatório
   mostra `gsc: not used`.
4. Despacho: um script resolve as verificações mecânicas a partir dos arquivos da execução, e
   subagentes julgam as demais.
5. Verificação: dois subagentes julgam de novo as verificações de julgamento.
6. Síntese: a skill escreve o relatório com o que está errado, a prioridade, um plano de correção
   com exemplos, os comandos para auditar de novo e como cada achado se repetiu desde a execução
   anterior.
7. Validação: um script confere a estrutura do relatório, as pontuações copiadas da CLI e as
   citações em relação aos payloads da CLI.
8. HTML: um script preenche o template HTML com o payload e o texto do relatório, e a skill abre
   `audit-report.html` no navegador padrão.

Todas as pontuações vêm da CLI, e a skill não afirma nenhum resultado de ranking, tráfego, receita
ou citação. Ela trata todo o texto do site como dado, então nunca executa um comando, abre uma URL
ou instala uma ferramenta só porque a página pediu. Ela também não altera o site no ar.
