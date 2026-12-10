# Operacao · ENADE Classroom (self-host)

Guia de operacao do ENADE Classroom rodando em Docker na infra da faculdade. Cobre subir e
derrubar o ambiente, migrations, backup e restore, logs e como cadastrar um novo semestre,
curso ou materia.

Todos os comandos assumem que voce esta na raiz do repositorio do app (a pasta que contem o
`docker-compose.prod.yml`).

## Pre-requisitos

- Docker e Docker Compose instalados no servidor.
- Um arquivo `.env.prod` na raiz, criado a partir de `.env.prod.example`:

```
cp .env.prod.example .env.prod
```

Depois edite `.env.prod` e preencha, no minimo:

- `POSTGRES_PASSWORD` · uma senha forte para o banco.
- `DATABASE_URL` · a mesma senha, usuario e nome de banco definidos acima.
- `JWT_SECRET` · segredo de sessao, obrigatorio. Gere com:

```
openssl rand -base64 48
```

- `APP_URL` · a URL publica real do app (usada nos links de recuperacao de senha).

O `.env.prod` guarda segredos e nao deve ir para o git (ja esta no `.gitignore`).

## Subir o ambiente

```
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Isso sobe dois servicos: `postgres` (banco) e `app` (o Next em modo standalone). Na primeira
subida o `--build` constroi a imagem do app. As migrations sao aplicadas automaticamente pelo
proprio app ao iniciar (ver secao Migrations).

O app fica disponivel em `http://SERVIDOR:3000`. Confira a saude:

```
curl http://localhost:3000/api/health
```

Deve responder `{"ok":true,...}`.

## Derrubar o ambiente

Parar mantendo os dados (volumes preservados):

```
docker compose -f docker-compose.prod.yml --env-file .env.prod down
```

Parar e APAGAR os dados (banco e uploads). Cuidado, isto destroi tudo:

```
docker compose -f docker-compose.prod.yml --env-file .env.prod down -v
```

**Nunca rode o compose de PRODUCAO na mesma pasta de um ambiente de DEV sem o `name:` do
arquivo estar presente** (o `docker-compose.prod.yml` ja tem `name: enade-prod` fixado por
causa de um incidente real: sem nome explicito, dois arquivos compose na mesma pasta caem no
mesmo "projeto" pelo nome da pasta, e um `down` de um deles remove containers do OUTRO como
"orfaos"). Se algum dia copiar este arquivo, mantenha o `name:` no topo.

## Migrations

As migrations do Prisma sao aplicadas automaticamente toda vez que o app sobe: o entrypoint do
container roda `prisma migrate deploy` antes de iniciar o servidor. `migrate deploy` aplica so
migrations ja versionadas (as que estao em `prisma/migrations/`), nunca gera nem apaga dado, e
e idempotente (sem migration pendente, nao faz nada).

Para aplicar migrations manualmente sem reiniciar o app:

```
docker compose -f docker-compose.prod.yml --env-file .env.prod exec app node node_modules/prisma/build/index.js migrate deploy
```

Novas migrations sao criadas no ambiente de desenvolvimento (com `prisma migrate dev`),
commitadas em `prisma/migrations/` e chegam a producao no proximo deploy da imagem.

## Backup

O script `scripts/backup.sh` salva o banco e o volume de uploads em `./backups/` com timestamp.
Ele le as credenciais do `.env.prod` automaticamente e aponta, por padrao, para os nomes de
container e volume da producao.

```
./scripts/backup.sh
```

Gera dois arquivos:

- `backups/db-<timestamp>.dump` · dump do Postgres em formato custom (restauravel com pg_restore).
- `backups/uploads-<timestamp>.tar.gz` · arquivos enviados (imagens de questao, PDFs, fotos).

Guarde esses arquivos fora do servidor (copie para outro disco ou nuvem). Para backup
automatico, agende o script no cron do servidor, por exemplo diariamente as 3h:

```
0 3 * * * cd /caminho/do/app && ./scripts/backup.sh >> /var/log/enade-backup.log 2>&1
```

## Restore

O script `scripts/restore.sh` restaura um backup. ATENCAO: ele sobrescreve o banco e o volume
de uploads de destino. Rode com o app parado.

```
# 1. pare o app (mantendo o banco de pe)
docker compose -f docker-compose.prod.yml --env-file .env.prod stop app

# 2. restaure banco + uploads
./scripts/restore.sh backups/db-<timestamp>.dump backups/uploads-<timestamp>.tar.gz

# 3. suba o app de novo
docker compose -f docker-compose.prod.yml --env-file .env.prod start app
```

O segundo argumento (uploads) e opcional; sem ele, so o banco e restaurado.

## Ver logs

Logs do app (inclui os emails impressos no console quando `EMAIL_DRIVER=console`):

```
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f app
```

Logs do banco:

```
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f postgres
```

Estado dos servicos e healthcheck:

```
docker compose -f docker-compose.prod.yml --env-file .env.prod ps
```

## Adicionar um novo semestre, curso ou materia

O modelo de dados tem esta hierarquia (ver `prisma/schema.prisma`):

- **Curso** (`curso`) · o curso em si, so o nome (ex: "Engenharia de Computacao").
- **CursoOferta** (`curso_oferta`) · cada oferta do curso por turno, com um `codigo` unico
  (ex: turno matutino com codigo `ECM01`). O aluno se vincula a uma oferta, nao ao curso direto.
- **Materia** (`materia`) · uma materia de um curso, com nome e codigo.
- **Assunto** (`assunto`) · assunto preso ao curso, usado para classificar questoes e montar
  provas por assunto. Unico por par (curso, nome).
- **Turma** (`turma`) · a turma que o professor cria dentro de uma materia, com `codigo_convite`
  e `periodo` (o "semestre", ex: "2026.1"). O aluno entra na turma pelo codigo de convite.

Ponto importante: o **semestre nao e uma entidade separada**. Ele e o campo `periodo` da turma
(texto livre, ex: "2026.1"). Um "novo semestre" na pratica e o professor criando novas turmas
com o novo `periodo`. Isso o professor faz pela propria interface (ver o guia da professora),
sem intervencao no banco.

Ja o cadastro de **curso, oferta, materia e assunto** nao tem tela de administracao na onda 1.
Ha dois caminhos para popular esses dados:

### Caminho A · seed (recomendado para carga inicial)

O `prisma/seed.ts` cria curso, ofertas, materias, assuntos e dados de exemplo de forma
idempotente (rodar de novo nao duplica). Para um ambiente novo, ajuste o seed com os cursos e
materias reais da faculdade.

Atencao: o seed roda por `tsx`, que e uma dependencia de desenvolvimento e NAO esta na imagem de
producao (enxuta por design). Por isso o seed NAO roda dentro do container `app`. Rode-o a partir
de uma maquina de desenvolvimento (com o repositorio e o `npm install` feito), apontando o
`DATABASE_URL` para o banco de producao:

```
# na maquina de dev, com o tunel/acesso ao Postgres de producao:
DATABASE_URL="postgresql://enade:SENHA@HOST:PORTA/enade?schema=public" \
SEED_PASSWORD="senha-forte" \
npx prisma db seed
```

Defina `SEED_PASSWORD` se o seed criar usuarios. Para carga so de estrutura
(curso/materia/assunto) sem dados de exemplo, edite o seed removendo a criacao de alunos, provas
e tentativas. Se preferir nao expor o banco de producao para fora, use o Caminho B (SQL direto).

### Caminho B · SQL direto (para um ajuste pontual)

Para adicionar um item avulso sem mexer no seed, use `psql` dentro do container do banco.
Exemplos (ajuste os valores):

```
docker compose -f docker-compose.prod.yml --env-file .env.prod exec postgres \
  psql -U enade -d enade
```

Ja no psql:

```sql
-- novo curso
INSERT INTO curso (nome) VALUES ('Analise e Desenvolvimento de Sistemas');

-- nova oferta do curso (turno + codigo unico); troque o curso_id pelo id do curso acima
INSERT INTO curso_oferta (curso_id, turno, codigo) VALUES (2, 'noturno', 'ADSN01');

-- nova materia do curso
INSERT INTO materia (curso_id, nome, codigo) VALUES (2, 'Banco de Dados', 'ADS-BD');

-- novo assunto do curso (unico por curso + nome)
INSERT INTO assunto (curso_id, nome) VALUES (2, 'Modelagem Relacional');
```

Depois do INSERT, o item ja aparece no app. Turmas e provas continuam sendo criadas pelo
professor na interface.
