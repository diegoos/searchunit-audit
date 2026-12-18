---
title: Config
description:
  Chaves de configuração, regras de precedência e variáveis de ambiente para .searchunit.yaml e
  segredos em $HOME/.searchunit.yaml no SearchUnit CLI.
head:
  - tag: title
    content: Configuração YAML e Variáveis | SearchUnit CLI
sidebar:
  order: 3
---

As configurações locais estão em `.searchunit.yaml`, no diretório atual, e as globais estão em
`$HOME/.searchunit.yaml`. `searchunit config set -g` grava no arquivo global. Sem `-g`, grava no
local.

## Precedência

A CLI lê primeiro `$HOME/.searchunit.yaml` e depois o `.searchunit.yaml` do diretório atual. O
arquivo local sobrepõe o da home, inclusive em `output` e `max_body_bytes`, mas não nas chaves
exclusivas da home.

As flags têm prioridade sobre o YAML, e estas variáveis de ambiente definem ou sobrescrevem uma
chave:

| Variável de ambiente             | Chave que define                                                               |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `CRUX_API_KEY`                   | `crux_api_key`                                                                 |
| `GSC_ACCESS_TOKEN`               | `gsc_access_token`                                                             |
| `GSC_QUOTA_PROJECT`              | `gsc_quota_project`                                                            |
| `GSC_CREDENTIALS`                | `gsc_credentials`                                                              |
| `GOOGLE_CLOUD_QUOTA_PROJECT`     | Nenhuma. Alternativa quando `GSC_QUOTA_PROJECT` não está definida              |
| `GOOGLE_APPLICATION_CREDENTIALS` | Arquivo da conta de serviço, usado somente quando o `type` é `service_account` |

## Chaves

Para começar, copie
[`.searchunit.yaml.example`](https://github.com/diegoos/searchunit-audit/blob/main/.searchunit.yaml.example):

```bash
cp .searchunit.yaml.example .searchunit.yaml
```

```yaml
crux_api_key: ''
gsc_access_token: ''
gsc_quota_project: ''
gsc_credentials: ''
output: table
max_body_bytes: 2mb
```

| Chave               | Uso                     | Valores                                                                                                                                                                          |
| ------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crux_api_key`      | CrUX opcional           | String. Uma chave ausente não é falha.                                                                                                                                           |
| `gsc_access_token`  | Search Console opcional | Token de acesso OAuth. Somente no arquivo da home ou no ambiente.                                                                                                                |
| `gsc_quota_project` | Search Console opcional | ID ou número do projeto no Google Cloud. Somente no arquivo da home ou no ambiente.                                                                                              |
| `gsc_credentials`   | Search Console opcional | Caminho para o JSON da chave de conta de serviço. Somente no arquivo da home ou no ambiente.                                                                                     |
| `output`            | `--format`              | `table`, `json`, `html` ou `markdown`. `html` e `markdown` valem para `audit`, `geo-check` e `seo-check`. Os outros comandos voltam para `table`, e `config` sempre usa `table`. |
| `max_body_bytes`    | `--max-bytes`           | Bytes, ou `kb` ou `mb`. Padrão `2mb`.                                                                                                                                            |

## Chaves exclusivas da home

`crux_api_key`, `gsc_access_token`, `gsc_quota_project` e `gsc_credentials` estão no arquivo da
home, e um `.searchunit.yaml` de projeto não pode defini-las. Sem `-g`, `config set` e
`config remove` recusam essas chaves e não alteram o arquivo local.

Mantenha tokens e chaves fora do repositório. Não faça commit de `.searchunit.yaml`.

## Comandos

```bash
searchunit config                     # todas as chaves: colunas Local, Global, Default e Effective
searchunit config list                # chaves do arquivo local
searchunit config list -g             # chaves do arquivo da home
searchunit config output              # uma chave
searchunit config set output json
searchunit config remove output
searchunit config set -g crux_api_key YOUR_KEY
searchunit config remove -g crux_api_key
```

`config list` e `config list -g` imprimem só o caminho do arquivo selecionado. `config`,
`config <key>`, `config set` e `config remove` imprimem os dois caminhos de arquivo. Um valor
ausente aparece como `not set`. Quando você define ou remove uma chave, a CLI imprime a tabela de
novo e escreve `Created` ou `Updated` com o caminho do arquivo no stderr. O `config` não grava
arquivos de relatório.

Para `crux_api_key` e `gsc_access_token`, o `config` mostra `[redacted]` no lugar do valor definido,
tanto na tabela quanto na saída JSON.
