---
title: Search Console
description:
  Leia dados de inspeção e desempenho do Google Search Console para uma URL com o comando gsc,
  usando conta de serviço JSON ou token de acesso.
head:
  - tag: title
    content: Guia do Google Search Console (gsc) | SearchUnit
sidebar:
  order: 5
---

O `gsc` lê o Google Search Console de uma URL pelo cliente
[googleapis](https://www.npmjs.com/package/googleapis) e mostra os dados dessa URL. O `audit` nunca
chama o Search Console.

```bash
searchunit gsc check
searchunit gsc https://example.com
searchunit gsc pages https://example.com
searchunit gsc query-pages https://example.com
searchunit gsc inspect https://example.com
```

Sem subcomando, uma URL executa todas as leituras, exceto `check` e `inspect`. Com um subcomando, só
aquela leitura roda. A lista completa está em [Comandos](/pt-br/reference/commands/#gsc).

Cada URL depois do alvo é uma URL amostrada:

```bash
searchunit gsc page-queries https://example.com https://example.com/blog/post
```

A CLI mantém só as URLs amostradas que estão no host do alvo (um `www` inicial não conta) e descarta
outros hosts, URLs recusadas e duplicadas. A lista tem no máximo 9 URLs, com o alvo.
`sampled-pages`, `page-queries` e `inspect` leem cada URL amostrada, e a leitura completa
(`gsc URL`) também executa `sampled-pages` e `page-queries` para elas.

O comando pula a execução e sai com código 0 quando falta a credencial ou quando o token tem um
escopo fora do conjunto permitido. O mesmo ocorre quando nenhuma propriedade corresponde à URL. O
comando recusa uma URL privada, link-local ou que não seja http.

## Janela de datas

Por padrão, a janela tem 28 dias finalizados e termina três dias atrás, no horário do Pacífico.
`--init-date` e `--end-date` aceitam `YYYY-MM-DD`. Com uma data só, o comando preenche o outro lado
com 30 dias. Com as duas, você define a janela inteira. `sitemaps` e `inspect` ignoram a janela.

```bash
searchunit gsc pages https://example.com --init-date=2026-01-01
```

## Conta de serviço (recomendada)

1. Crie um projeto no Google Cloud. Depois, ative a API do Google Search Console.
2. Crie uma conta de serviço. Depois, baixe a chave JSON dela.
3. No Search Console, abra a propriedade. Vá em Configurações e depois em Usuários e permissões.
   Adicione o `client_email` da chave.
4. Aponte o SearchUnit para o arquivo.

```bash
# Variável de ambiente
export GSC_CREDENTIALS=/path/to/credentials.json

# Configuração global (grava $HOME/.searchunit.yaml)
searchunit config set -g gsc_credentials /path/to/credentials.json
searchunit gsc check
```

O SearchUnit passa o arquivo para o `googleapis`, que pede somente o escopo
`https://www.googleapis.com/auth/webmasters.readonly`. O SearchUnit também usa
`GOOGLE_APPLICATION_CREDENTIALS`, desde que o arquivo tenha `"type": "service_account"`. O
SearchUnit nunca imprime a chave privada.

A menos que você defina um projeto de cota, o SearchUnit envia o `project_id` da conta de serviço
como `x-goog-user-project`.

## Token de acesso OAuth

Um token de acesso dura cerca de uma hora, e você pode obter um com o `gcloud`:

```bash
gcloud auth application-default login --scopes="openid,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/webmasters.readonly,https://www.googleapis.com/auth/cloud-platform"
gcloud auth application-default set-quota-project PROJECT_ID
gcloud auth application-default print-access-token
```

Depois, defina o token e o projeto de cota:

```bash
# Variáveis de ambiente
export GSC_ACCESS_TOKEN=TOKEN
export GSC_QUOTA_PROJECT=PROJECT_ID

# Configuração global
searchunit config set -g gsc_access_token TOKEN
searchunit config set -g gsc_quota_project PROJECT_ID
```

Os escopos permitidos são `openid`, `email`, `profile`,
`https://www.googleapis.com/auth/userinfo.email`,
`https://www.googleapis.com/auth/userinfo.profile`, `https://www.googleapis.com/auth/cloud-platform`
e `https://www.googleapis.com/auth/webmasters.readonly`.

Um token obtido com `gcloud auth application-default print-access-token` não tem projeto de cota, e
o Search Console responde com HTTP 403. Para evitar isso, defina `GSC_QUOTA_PROJECT`,
`gsc_quota_project` ou `GOOGLE_CLOUD_QUOTA_PROJECT`. Se nenhum deles estiver definido, o SearchUnit
lê `quota_project_id` das Application Default Credentials. A conta também precisa de permissão para
usar o projeto (`roles/serviceusage.serviceUsageConsumer`).

Se houver um token de acesso, ele tem prioridade sobre o arquivo de credenciais.

## Onde guardar os segredos

`gsc_access_token`, `gsc_quota_project`, `gsc_credentials` e `crux_api_key` só podem estar na
configuração da home, e um `.searchunit.yaml` de projeto não consegue defini-las. Mantenha o token e
a chave JSON fora do repositório.
