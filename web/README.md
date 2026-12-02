# Memories — frontend (React na Vercel)

Vite + React 19 + TypeScript, TanStack Query v5, react-router v7, vite-plugin-pwa.
O visual vem 1:1 do protótipo (`../prototipo/`, abra `referencia.html` em 390×844 pra comparar).

## Rodar em dev

```bash
cp .env.example .env        # VITE_API_URL=http://localhost:3333
npm install
npm run dev                 # http://localhost:5173
```

A API precisa estar rodando em `http://localhost:3333` (ver `../api`). Em dev o cookie
`memories_session` vai sem `Domain`/`Secure`, e `localhost:5173` ↔ `localhost:3333` contam como o mesmo site.

## Build

```bash
npm run build   # tsc --noEmit + vite build → dist/
npm run preview
```

## Deploy na Vercel

1. Importe o repositório na Vercel com **Root Directory = `web`** (framework: Vite).
2. Variável de ambiente: `VITE_API_URL=https://memoriesapi.mauriciosts.com`.
3. Domínio: `memories.mauriciosts.com` (o DNS de `mauriciosts.com` já está na Vercel).
4. `vercel.json` já faz o rewrite de tudo para `/index.html`.

## Estrutura

```
src/
  api/types.ts     tipos do contrato (cópia literal)
  api/client.ts    fetch com credentials + ApiError + upload com progresso (XHR)
  api/hooks.ts     useMe, useMemories, useCreateMemory, useRate… (otimista em favorito/nota/comentário)
  api/events.ts    SSE (EventSource withCredentials) → cache do TanStack Query
  App.tsx          rotas, guarda de sessão/casal, shell com tab bar e sheets
  ui.tsx           Sheet, Avatars, Spark, tema/vidro (localStorage só guarda isso), skeletons, toast
  data.ts          avg, fmtScore, fmtDate, categorias (lógica do protótipo)
  screens/         Início, Memórias, Galeria (esfera e calendário), Retrô, Detalhe, Nova/Editar, Ajustes, Stories, Auth
  rb/              componentes React Bits do protótipo (inalterados, exceto
                   CircularGallery: crossOrigin = 'use-credentials' pras fotos autenticadas)
```

## Notas

- O ingresso da retrospectiva diz "VALE 2" em vez de "ADMIT 2" (critério: nenhum texto em inglês).
- Os ícones PWA em `public/` foram gerados com Georgia itálico; se quiser o "&" exato em
  Instrument Serif, gere de novo a partir de `public/icon.svg` com a fonte instalada.
