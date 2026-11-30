# Memories — API

API do app **Memories** (memórias do casal). Fastify 5 + TypeScript (ESM) + Drizzle/PostgreSQL + sharp.
O contrato completo (rotas, tipos, erros, eventos SSE) está em `PROMPT-BACKEND.md`, seção "Contrato da API".

```
src/
  server.ts            # entrypoint: lê env, conecta no Postgres, sobe o Fastify
  app.ts               # buildApp({ db, mediaDir, ... }) — usado também nos testes
  env.ts               # validação das variáveis de ambiente (zod)
  errors.ts            # AppError + conversão de qualquer erro para { error: { code, message, fields? } }
  validation.ts        # schemas zod com mensagens em português
  serializers.ts       # linha do banco → tipos do contrato
  context.ts
  auth/session.ts      # sessão por cookie memories_session (sha256 do token no banco, renovação)
  auth/password.ts     # argon2id
  db/schema.ts db/index.ts db/migrate.ts db/seed.ts
  routes/auth.ts couple.ts memories.ts media.ts events.ts
  services/couples.ts memories.ts
  media/pipeline.ts    # sharp: magic bytes, EXIF, sem metadados, full 1600 / thumb 480 webp
  media/upload.ts      # leitura do multipart
  realtime/bus.ts      # pub/sub em memória por casal (SSE)
drizzle/               # migrations versionadas (0000_init.sql + meta/)
test/                  # vitest + fastify.inject, com PGlite (não precisa de Postgres)
deploy/                # memories-api.service (systemd) e Caddyfile.snippet
scripts/backup.sh      # pg_dump + tar das fotos, 14 dias
seed-photos/           # fotos de exemplo usadas pelo `npm run seed`
```

## Desenvolvimento local

```bash
cp .env.example .env          # ajuste DATABASE_URL e MEDIA_DIR=./media
npm install
npm run db:migrate
npm run seed                  # opcional: mau@memories.local / amor@memories.local, senha "senha1234"
npm run dev                   # http://localhost:3333
npm test                      # roda sem Postgres (PGlite em memória)
```

Scripts: `dev` (tsx watch), `build` (tsc → `dist/`), `start` (node dist/server.js), `test` (vitest run),
`typecheck`, `db:generate` (drizzle-kit, gera novas migrations a partir de `src/db/schema.ts`),
`db:migrate` (aplica `drizzle/`), `seed`.

## Subindo na VM (Ubuntu ARM64, Node 22)

Todos os comandos como um usuário com `sudo`.

### 1. PostgreSQL

Se ainda não houver Postgres:

```bash
sudo apt update
sudo apt install -y postgresql-16 postgresql-contrib-16   # ou: sudo apt install -y postgresql postgresql-contrib
```

(No Ubuntu 24.04 o pacote padrão já é o 16. No 22.04 use o repositório oficial do PostgreSQL — https://www.postgresql.org/download/linux/ubuntu/ — ou o 14 do próprio Ubuntu, que também funciona.)

Banco e usuário só para o Memories (troque a senha):

```bash
sudo -u postgres psql <<'SQL'
CREATE ROLE memories LOGIN PASSWORD 'TROQUE_ESTA_SENHA';
CREATE DATABASE memories OWNER memories;
SQL
```

O usuário `memories` é dono do banco, então a migration consegue rodar `create extension citext/pgcrypto`
(são extensões "trusted" no PG ≥ 13). Se der erro de permissão, crie-as uma vez como superusuário:

```bash
sudo -u postgres psql -d memories -c 'create extension if not exists citext; create extension if not exists pgcrypto;'
```

### 2. Usuário do serviço, diretórios e código

```bash
sudo useradd --system --home /opt/memories --shell /usr/sbin/nologin memories
sudo mkdir -p /opt/memories /var/lib/memories/media /var/backups/memories
sudo chown -R memories:memories /opt/memories /var/lib/memories
sudo chmod 750 /var/lib/memories /var/lib/memories/media

# clone do monorepo (ajuste a URL)
sudo -u memories git clone <URL-DO-REPO> /opt/memories/repo
sudo ln -s /opt/memories/repo/api /opt/memories/api     # o serviço usa /opt/memories/api
```

### 3. Configuração

```bash
sudo -u memories cp /opt/memories/api/.env.example /opt/memories/api/.env
sudo -u memories nano /opt/memories/api/.env
sudo chmod 600 /opt/memories/api/.env
```

Valores de produção:

```
NODE_ENV=production
DATABASE_URL=postgres://memories:TROQUE_ESTA_SENHA@localhost:5432/memories
PORT=3333
HOST=127.0.0.1
PUBLIC_URL=https://memories-api.mauriciosts.com
CORS_ORIGINS=https://memories.mauriciosts.com,http://localhost:5173
COOKIE_DOMAIN=.mauriciosts.com
MEDIA_DIR=/var/lib/memories/media
LOG_LEVEL=info
```

### 4. Dependências, build e migrations

```bash
cd /opt/memories/api
sudo -u memories npm install        # 1ª vez (gera o package-lock.json; faça commit dele). Depois: npm ci
sudo -u memories node -e "require('sharp'); console.log('sharp ok', process.arch)"   # confere o binário ARM64
sudo -u memories node -e "require('argon2'); console.log('argon2 ok')"
sudo -u memories npm test           # opcional, roda sem Postgres
sudo -u memories npm run build
sudo -u memories npm run db:migrate
```

> `npm ci`/`npm install` instala as devDependencies (TypeScript, tsx, drizzle-kit), necessárias para o build
> e para `db:migrate`. Não use `--omit=dev` aqui.

### 5. systemd

```bash
sudo cp /opt/memories/api/deploy/memories-api.service /etc/systemd/system/memories-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now memories-api
sudo systemctl status memories-api
journalctl -u memories-api -f        # logs (pino, JSON)
curl -s http://127.0.0.1:3333/health
```

### 6. Caddy

Acrescente o conteúdo de `deploy/Caddyfile.snippet` ao final do `/etc/caddy/Caddyfile`
(**sem mexer** no bloco de `api.mauriciosts.com`) e recarregue:

```bash
sudo nano /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

### 7. DNS (lembrete!)

No painel da **Vercel** → Domains → `mauriciosts.com` → DNS Records, crie:

| Tipo | Nome      | Valor                    |
|------|-----------|--------------------------|
| A    | `memories-api` | IP público da VM da OCI  |

Libere as portas 80 e 443 na Security List/NSG da OCI (e no `iptables`/`ufw` da VM, se houver) — provavelmente
já estão abertas por causa do `api.mauriciosts.com`. Depois que o DNS propagar, o Caddy emite o certificado sozinho:

```bash
curl -s https://memories-api.mauriciosts.com/health   # {"ok":true}
```

### 8. Backup diário (03:30, guarda 14 dias)

```bash
sudo chmod +x /opt/memories/api/scripts/backup.sh
sudo crontab -e
# adicione:
30 3 * * * /opt/memories/api/scripts/backup.sh >> /var/log/memories-backup.log 2>&1
```

Restaurar: `sudo -u postgres pg_restore -d memories --clean /var/backups/memories/memories-db-AAAA-MM-DD_HHMM.dump`
e `sudo tar -xzf /var/backups/memories/memories-media-....tar.gz -C /var/lib/memories`.

### Atualizações

```bash
cd /opt/memories/repo && sudo -u memories git pull
cd /opt/memories/api && sudo -u memories npm ci && sudo -u memories npm run build && sudo -u memories npm run db:migrate
sudo systemctl restart memories-api
```

## Exemplos com curl

Use um "cookie jar" para guardar a sessão (`-c` grava, `-b` envia). Troque `API` por
`http://localhost:3333` em dev.

```bash
API=https://memories-api.mauriciosts.com
J=/tmp/memories-cookies.txt

# GET /health
curl -s $API/health

# POST /auth/register  → 202 { pending, email } (sem sessão; manda código de 6 dígitos por e-mail)
curl -s -X POST $API/auth/register -H 'content-type: application/json' \
  -d '{"name":"Mau","email":"mau@exemplo.com","password":"uma-senha-boa"}'

# POST /auth/verify  → 200 Me + cookie (422 com fields.code se errado/expirado; 5 tentativas por código)
curl -s -c $J -X POST $API/auth/verify -H 'content-type: application/json' \
  -d '{"email":"mau@exemplo.com","code":"123456"}'

# POST /auth/resend  → 204 sempre (manda outro código no máximo 1x por minuto)
curl -s -X POST $API/auth/resend -H 'content-type: application/json' -d '{"email":"mau@exemplo.com"}'

# POST /auth/login  → 200 Me + cookie · 403 EMAIL_NOT_VERIFIED (e manda código) se não confirmou o e-mail
curl -s -c $J -X POST $API/auth/login -H 'content-type: application/json' \
  -d '{"email":"mau@exemplo.com","password":"uma-senha-boa"}'

# GET /me
curl -s -b $J $API/me

# POST /couple  → 201 Me (lado a, com inviteCode)
curl -s -b $J -X POST $API/couple -H 'content-type: application/json' \
  -d '{"nameB":"Amor","since":"2024-06-12"}'

# POST /couple/join  (com a sessão da outra pessoa; aceita minúsculas/espaços/hífen)
curl -s -b /tmp/memories-cookies-b.txt -X POST $API/couple/join -H 'content-type: application/json' \
  -d '{"code":"k7q 2mx"}'

# PATCH /couple  → Couple
curl -s -b $J -X PATCH $API/couple -H 'content-type: application/json' \
  -d '{"nameA":"Mau","nameB":"Amor","since":"2024-06-12"}'

# GET /memories?year=2026  → { memories: Memory[] }
curl -s -b $J "$API/memories?year=2026"

# POST /memories  (multipart; campos de texto antes dos arquivos)  → 201 Memory
curl -s -b $J -X POST $API/memories \
  -F title='Pôr do sol em Pipa' -F date=2026-01-18 -F place='Chapadão, Pipa' \
  -F category=viagem -F score=10 -F note='O céu ficou rosa' \
  -F photos=@pipa.jpg -F photos=@ceu.jpg

MEM=<id-da-memoria>; PHOTO=<id-da-foto>

# GET /memories/:id
curl -s -b $J $API/memories/$MEM

# PATCH /memories/:id
curl -s -b $J -X PATCH $API/memories/$MEM -H 'content-type: application/json' \
  -d '{"favorite":true,"title":"Pipa ❤"}'

# PUT /memories/:id/rating  (sempre no seu lado)
curl -s -b $J -X PUT $API/memories/$MEM/rating -H 'content-type: application/json' \
  -d '{"score":9,"note":"Quero voltar"}'

# POST /memories/:id/photos  (multipart)  → Memory · 409 se passar de 10
curl -s -b $J -X POST $API/memories/$MEM/photos -F photos=@outra.jpg

# PATCH /memories/:id/photos/order
curl -s -b $J -X PATCH $API/memories/$MEM/photos/order -H 'content-type: application/json' \
  -d '{"photoIds":["<id1>","<id2>"]}'

# DELETE /memories/:id/photos/:photoId  → Memory · 409 se for a última
curl -s -b $J -X DELETE $API/memories/$MEM/photos/$PHOTO

# GET /media/:photoId/:variant  (full | thumb)
curl -s -b $J -o foto.webp "$API/media/$PHOTO/full"

# GET /events  (SSE; -N desliga o buffer do curl)
curl -N -b $J $API/events

# DELETE /memories/:id  → 204
curl -s -b $J -X DELETE $API/memories/$MEM -i

# POST /auth/logout  → 204
curl -s -b $J -c $J -X POST $API/auth/logout -i
```

## Notas de implementação

- Erros sempre em `{ "error": { "code", "message", "fields"? } }`, em português, inclusive 404 de rota,
  413, JSON inválido, validação e rate limit. Erros 400 do Fastify (ex.: JSON malformado) saem como `422 VALIDATION`.
- Corpo vazio com `content-type: application/json` é aceito (útil para `DELETE`/`POST /auth/logout`).
- Usuário logado **sem casal** recebe `403 FORBIDDEN` nas rotas de memórias/mídia.
- `invite_code` continua guardado no banco depois que o lado b entra (para o 3º usuário receber `409 casal cheio`
  em vez de `404`), mas a API devolve `inviteCode: null` assim que o casal tem 2 membros.
- `PUT /memories/:id/rating`: `note` omitido mantém o comentário atual; `""` ou `null` apaga. `score` omitido mantém
  a nota atual. Se ambos ficarem nulos, a linha é apagada.
- Rate limit: login/registro 10/min por IP; uploads 30/min por usuário; demais 300/min por usuário.
  `GET /media/...` fica fora do limite geral (uma retrospectiva carrega centenas de miniaturas; elas têm cache imutável).
- HEIC: os binários do sharp não decodificam HEVC; nesses casos a API converte com `heic-convert` (libheif em wasm)
  antes de passar pelo sharp. É mais lento, mas funciona.
- Fotos são processadas com no máximo 2 em paralelo no processo inteiro (`sharp.concurrency(2)` + fila).
- Helmet com `Cross-Origin-Resource-Policy: same-site` (o front em `memories.` carrega imagens de `memories-api.`).
- O SSE envia `retry: 3000`, `: connected` ao abrir e `: ping` a cada 25 s.
