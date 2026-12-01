import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FRONT_ORIGIN,
  PUBLIC_URL,
  createCouple,
  createMemory,
  createTestApp,
  jpegFiles,
  makeImage,
  multipart,
  register,
  type TestCtx,
} from './helpers.js';

let t: TestCtx;
let couple1: Awaited<ReturnType<typeof createCouple>>;
let couple2: Awaited<ReturnType<typeof createCouple>>;

beforeAll(async () => {
  t = await createTestApp();
  couple1 = await createCouple(t.app);
  couple2 = await createCouple(t.app);
});
afterAll(async () => {
  await t.close();
});

const auth = (token: string) => ({ cookies: { memories_session: token } });

describe('memórias', () => {
  it('cria memória (multipart) com nota/comentário no lado de quem criou', async () => {
    const res = await createMemory(t.app, couple1.a, {
      title: 'Pôr do sol',
      date: '2026-01-18',
      place: 'Pipa',
      category: 'viagem',
      score: '9',
      note: 'Lindo demais',
    }, 2);
    expect(res.statusCode).toBe(201);
    const m = res.json();
    expect(m).toMatchObject({
      title: 'Pôr do sol',
      date: '2026-01-18',
      place: 'Pipa',
      category: 'viagem',
      favorite: false,
      ratings: { a: 9 },
      notes: { a: 'Lindo demais' },
      createdBy: 'a',
    });
    // lado sem valor é omitido (não vem null)
    expect('b' in m.ratings).toBe(false);
    expect('b' in m.notes).toBe(false);
    expect(m.photos).toHaveLength(2);
    const p = m.photos[0];
    expect(p.position).toBe(0);
    expect(m.photos[1].position).toBe(1);
    expect(p.url).toMatch(new RegExp(`^${PUBLIC_URL}/media/${p.id}/full\\?v=[0-9a-f]{10}$`));
    expect(p.thumbUrl).toMatch(new RegExp(`^${PUBLIC_URL}/media/${p.id}/thumb\\?v=[0-9a-f]{10}$`));
    expect(p.width).toBeGreaterThan(0);
    expect(p.height).toBeGreaterThan(0);
    expect(new Date(m.createdAt).toISOString()).toBe(m.createdAt);
    expect(existsSync(join(t.mediaDir, couple1.coupleId, `${p.id}-full.avif`))).toBe(true);
    expect(p).toMatchObject({ kind: 'photo', status: 'ready', videoUrl: null });
    expect(existsSync(join(t.mediaDir, couple1.coupleId, `${p.id}-thumb.webp`))).toBe(true);
  });

  it('sem score/note não cria nota; place vazio é aceito', async () => {
    const res = await createMemory(t.app, couple1.b, { place: '', score: '', note: '' });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ ratings: {}, notes: {}, place: '', createdBy: 'b' });
  });

  it('valida os campos do multipart (422 com fields)', async () => {
    const res = await createMemory(t.app, couple1.a, { title: '', date: '2026-13-01', category: 'praia', score: '11' });
    expect(res.statusCode).toBe(422);
    const fields = res.json().error.fields;
    expect(Object.keys(fields).sort()).toEqual(['category', 'date', 'score', 'title']);
  });

  it('lista ordenada por data desc e filtra por ano', async () => {
    await createMemory(t.app, couple1.a, { title: 'Velha', date: '2025-05-01' });
    await createMemory(t.app, couple1.a, { title: 'Nova', date: '2026-12-01' });
    const all = await t.app.inject({ method: 'GET', url: '/memories', ...auth(couple1.b) });
    expect(all.statusCode).toBe(200);
    const dates: string[] = all.json().memories.map((m: { date: string }) => m.date);
    expect([...dates].sort().reverse()).toEqual(dates);

    const y2025 = await t.app.inject({ method: 'GET', url: '/memories?year=2025', ...auth(couple1.a) });
    expect(y2025.json().memories.map((m: { title: string }) => m.title)).toEqual(['Velha']);

    const bad = await t.app.inject({ method: 'GET', url: '/memories?year=abc', ...auth(couple1.a) });
    expect(bad.statusCode).toBe(422);
  });

  it('PATCH edita campos e favorito (compartilhado)', async () => {
    const created = (await createMemory(t.app, couple1.a)).json();
    const res = await t.app.inject({
      method: 'PATCH',
      url: `/memories/${created.id}`,
      ...auth(couple1.b),
      payload: { title: 'Editada', favorite: true, category: 'date' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ title: 'Editada', favorite: true, category: 'date' });
    const get = await t.app.inject({ method: 'GET', url: `/memories/${created.id}`, ...auth(couple1.a) });
    expect(get.json().favorite).toBe(true);
  });

  it('cada um só altera a própria nota; o outro lado continua igual', async () => {
    const created = (await createMemory(t.app, couple1.a, { score: '8', note: 'nota da A' })).json();
    const resB = await t.app.inject({
      method: 'PUT',
      url: `/memories/${created.id}/rating`,
      ...auth(couple1.b),
      payload: { score: 10, note: 'nota da B' },
    });
    expect(resB.statusCode).toBe(200);
    expect(resB.json().ratings).toEqual({ a: 8, b: 10 });
    expect(resB.json().notes).toEqual({ a: 'nota da A', b: 'nota da B' });

    // A muda só a nota; o comentário da A continua (note omitido) e o lado B fica igual
    const resA = await t.app.inject({
      method: 'PUT',
      url: `/memories/${created.id}/rating`,
      ...auth(couple1.a),
      payload: { score: 6 },
    });
    expect(resA.json().ratings).toEqual({ a: 6, b: 10 });
    expect(resA.json().notes).toEqual({ a: 'nota da A', b: 'nota da B' });

    // Mesmo tentando mandar campos "do outro lado", grava só no próprio
    const sneaky = await t.app.inject({
      method: 'PUT',
      url: `/memories/${created.id}/rating`,
      ...auth(couple1.b),
      payload: { score: 1, note: null, side: 'a', b: 3 },
    });
    expect(sneaky.json().ratings).toEqual({ a: 6, b: 1 });
    expect(sneaky.json().notes).toEqual({ a: 'nota da A' });

    // score e note nulos → apaga a linha daquele lado
    const cleared = await t.app.inject({
      method: 'PUT',
      url: `/memories/${created.id}/rating`,
      ...auth(couple1.b),
      payload: { score: null, note: null },
    });
    expect(cleared.json().ratings).toEqual({ a: 6 });
    expect(cleared.json().notes).toEqual({ a: 'nota da A' });

    const invalid = await t.app.inject({
      method: 'PUT',
      url: `/memories/${created.id}/rating`,
      ...auth(couple1.b),
      payload: { score: 11 },
    });
    expect(invalid.statusCode).toBe(422);
    expect(invalid.json().error.fields.score).toBeDefined();
  });

  it('DELETE apaga a memória e os arquivos', async () => {
    const created = (await createMemory(t.app, couple1.a)).json();
    const photoId = created.photos[0].id;
    const file = join(t.mediaDir, couple1.coupleId, `${photoId}-full.avif`);
    expect(existsSync(file)).toBe(true);
    const res = await t.app.inject({ method: 'DELETE', url: `/memories/${created.id}`, ...auth(couple1.b) });
    expect(res.statusCode).toBe(204);
    expect(existsSync(file)).toBe(false);
    const get = await t.app.inject({ method: 'GET', url: `/memories/${created.id}`, ...auth(couple1.a) });
    expect(get.statusCode).toBe(404);
  });

  it('DELETE com content-type json e corpo vazio também funciona', async () => {
    const created = (await createMemory(t.app, couple1.a)).json();
    const res = await t.app.inject({
      method: 'DELETE',
      url: `/memories/${created.id}`,
      headers: { 'content-type': 'application/json' },
      ...auth(couple1.a),
    });
    expect(res.statusCode).toBe(204);
  });

  it('usuário sem casal recebe 403', async () => {
    const solo = await register(t.app, 'Solo');
    const res = await t.app.inject({ method: 'GET', url: '/memories', ...auth(solo.token) });
    expect(res.statusCode).toBe(403);
  });
});

describe('fotos', () => {
  it('arquivo que não é imagem → 422', async () => {
    const body = multipart(
      { title: 'X', date: '2026-01-01', place: '', category: 'casa' },
      [{ filename: 'foto.jpg', contentType: 'image/jpeg', data: Buffer.from('isto não é uma imagem, é texto') }],
    );
    const res = await t.app.inject({ method: 'POST', url: '/memories', ...auth(couple1.a), payload: body.payload, headers: body.headers });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('VALIDATION');
    expect(res.json().error.fields.photos).toBeDefined();
  });

  it('sem fotos → 422', async () => {
    const body = multipart({ title: 'X', date: '2026-01-01', place: '', category: 'casa' }, []);
    const res = await t.app.inject({ method: 'POST', url: '/memories', ...auth(couple1.a), payload: body.payload, headers: body.headers });
    expect(res.statusCode).toBe(422);
  });

  it('aceita PNG e WebP (detectados pelo conteúdo, mesmo com mime errado)', async () => {
    const body = multipart({ title: 'Formatos', date: '2026-02-02', place: '', category: 'casa' }, [
      { filename: 'a.png', contentType: 'application/octet-stream', data: await makeImage(40, 30, 'png') },
      { filename: 'b.webp', contentType: 'image/jpeg', data: await makeImage(30, 40, 'webp') },
    ]);
    const res = await t.app.inject({ method: 'POST', url: '/memories', ...auth(couple1.a), payload: body.payload, headers: body.headers });
    expect(res.statusCode).toBe(201);
    expect(res.json().photos.map((p: { width: number }) => p.width)).toEqual([40, 30]);
  });

  it('redimensiona para no máximo 1600px (full, avif) e 480px (thumb, webp), sem metadados', async () => {
    const big = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#336699' } })
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'teste' } } })
      .toBuffer();
    const body = multipart({ title: 'Grande', date: '2026-02-03', place: '', category: 'casa' }, [
      { filename: 'big.jpg', contentType: 'image/jpeg', data: big },
    ]);
    const res = await t.app.inject({ method: 'POST', url: '/memories', ...auth(couple1.a), payload: body.payload, headers: body.headers });
    expect(res.statusCode).toBe(201);
    const p = res.json().photos[0];
    expect(p.width).toBe(1600);
    expect(p.height).toBe(800);
    const full = await sharp(join(t.mediaDir, couple1.coupleId, `${p.id}-full.avif`)).metadata();
    expect(full.format).toBe('heif');
    expect(full.compression).toBe('av1');
    expect(full.exif).toBeUndefined();
    const thumb = await sharp(join(t.mediaDir, couple1.coupleId, `${p.id}-thumb.webp`)).metadata();
    expect(thumb.width).toBe(480);
  });

  it('11ª foto → 409; criar com 11 → 422', async () => {
    const created = await createMemory(t.app, couple1.a, {}, 10);
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    expect(created.json().photos).toHaveLength(10);

    const body = multipart({}, await jpegFiles(1));
    const res = await t.app.inject({
      method: 'POST',
      url: `/memories/${id}/photos`,
      ...auth(couple1.b),
      payload: body.payload,
      headers: body.headers,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('CONFLICT');

    const tooMany = await createMemory(t.app, couple1.a, {}, 11);
    expect(tooMany.statusCode).toBe(422);
  });

  it('adiciona fotos ao fim, reordena e apaga; apagar a última → 409', async () => {
    const m = (await createMemory(t.app, couple1.a, {}, 1)).json();
    const body = multipart({}, await jpegFiles(2));
    const added = await t.app.inject({
      method: 'POST',
      url: `/memories/${m.id}/photos`,
      ...auth(couple1.b),
      payload: body.payload,
      headers: body.headers,
    });
    expect(added.statusCode).toBe(200);
    const ids: string[] = added.json().photos.map((p: { id: string }) => p.id);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe(m.photos[0].id);

    const reversed = [...ids].reverse();
    const ordered = await t.app.inject({
      method: 'PATCH',
      url: `/memories/${m.id}/photos/order`,
      ...auth(couple1.a),
      payload: { photoIds: reversed },
    });
    expect(ordered.statusCode).toBe(200);
    expect(ordered.json().photos.map((p: { id: string }) => p.id)).toEqual(reversed);
    expect(ordered.json().photos.map((p: { position: number }) => p.position)).toEqual([0, 1, 2]);

    const badOrder = await t.app.inject({
      method: 'PATCH',
      url: `/memories/${m.id}/photos/order`,
      ...auth(couple1.a),
      payload: { photoIds: reversed.slice(0, 2) },
    });
    expect(badOrder.statusCode).toBe(422);

    const del1 = await t.app.inject({ method: 'DELETE', url: `/memories/${m.id}/photos/${reversed[0]}`, ...auth(couple1.a) });
    expect(del1.statusCode).toBe(200);
    expect(del1.json().photos.map((p: { position: number }) => p.position)).toEqual([0, 1]);
    expect(existsSync(join(t.mediaDir, couple1.coupleId, `${reversed[0]}-full.webp`))).toBe(false);

    const del2 = await t.app.inject({ method: 'DELETE', url: `/memories/${m.id}/photos/${reversed[1]}`, ...auth(couple1.a) });
    expect(del2.statusCode).toBe(200);

    const last = await t.app.inject({ method: 'DELETE', url: `/memories/${m.id}/photos/${reversed[2]}`, ...auth(couple1.a) });
    expect(last.statusCode).toBe(409);
    expect(last.json().error.code).toBe('CONFLICT');
  });

  it('GET /media devolve webp com cache imutável e CORS com credentials', async () => {
    const m = (await createMemory(t.app, couple1.a)).json();
    const p = m.photos[0];
    const path = new URL(p.url).pathname + new URL(p.url).search;
    const res = await t.app.inject({
      method: 'GET',
      url: path,
      headers: { origin: FRONT_ORIGIN },
      ...auth(couple1.b),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/avif');
    expect(res.headers['cache-control']).toBe('private, max-age=31536000, immutable');
    expect(res.headers['access-control-allow-origin']).toBe(FRONT_ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(String(res.headers['vary'])).toMatch(/origin/i);
    expect(res.headers['cross-origin-resource-policy']).toBe('same-site');
    expect(res.rawPayload.subarray(4, 12).toString('ascii')).toBe('ftypavif');

    const thumb = await t.app.inject({ method: 'GET', url: `/media/${p.id}/thumb`, ...auth(couple1.a) });
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers['content-type']).toBe('image/webp');
    // segunda leitura vem do cache em RAM, igual
    const again = await t.app.inject({ method: 'GET', url: `/media/${p.id}/thumb`, ...auth(couple1.a) });
    expect(again.rawPayload.equals(thumb.rawPayload)).toBe(true);

    const badVariant = await t.app.inject({ method: 'GET', url: `/media/${p.id}/original`, ...auth(couple1.a) });
    expect(badVariant.statusCode).toBe(404);
    const anon = await t.app.inject({ method: 'GET', url: `/media/${p.id}/full` });
    expect(anon.statusCode).toBe(401);
  });
});

describe('isolamento entre casais', () => {
  it('outro casal recebe 404 em memória, foto, nota e mídia', async () => {
    const m = (await createMemory(t.app, couple1.a, {}, 2)).json();
    const photoId = m.photos[0].id;
    const other = auth(couple2.a);

    const cases = [
      { method: 'GET' as const, url: `/memories/${m.id}` },
      { method: 'PATCH' as const, url: `/memories/${m.id}`, payload: { title: 'hack' } },
      { method: 'PUT' as const, url: `/memories/${m.id}/rating`, payload: { score: 1 } },
      { method: 'DELETE' as const, url: `/memories/${m.id}/photos/${photoId}` },
      { method: 'PATCH' as const, url: `/memories/${m.id}/photos/order`, payload: { photoIds: m.photos.map((p: { id: string }) => p.id) } },
      { method: 'GET' as const, url: `/media/${photoId}/full` },
      { method: 'GET' as const, url: `/media/${photoId}/thumb` },
      { method: 'DELETE' as const, url: `/memories/${m.id}` },
    ];
    for (const c of cases) {
      const res = await t.app.inject({ ...c, ...other });
      expect(res.statusCode, `${c.method} ${c.url}`).toBe(404);
      expect(res.json().error.code).toBe('NOT_FOUND');
    }

    const body = multipart({}, await jpegFiles(1));
    const upload = await t.app.inject({
      method: 'POST',
      url: `/memories/${m.id}/photos`,
      ...other,
      payload: body.payload,
      headers: body.headers,
    });
    expect(upload.statusCode).toBe(404);

    const list = await t.app.inject({ method: 'GET', url: '/memories', ...other });
    expect(list.json().memories.find((x: { id: string }) => x.id === m.id)).toBeUndefined();

    // Nada mudou para o dono
    const still = await t.app.inject({ method: 'GET', url: `/memories/${m.id}`, ...auth(couple1.a) });
    expect(still.statusCode).toBe(200);
    expect(still.json().title).toBe(m.title);
    expect(still.json().ratings).toEqual({});
    expect(still.json().photos).toHaveLength(2);
  });

  it('IDs malformados → 404', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/memories/123', ...auth(couple1.a) });
    expect(res.statusCode).toBe(404);
  });
});
