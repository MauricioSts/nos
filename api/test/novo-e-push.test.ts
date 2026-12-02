import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PushSender } from '../src/push/service.js';
import { createCouple, createMemory, createTestApp, jpegFiles, multipart, type TestCtx } from './helpers.js';

const sent: { endpoint: string; payload: { title: string; body: string; url: string } }[] = [];
const gone = new Set<string>();
const sender: PushSender = {
  async send(sub, payload) {
    if (gone.has(sub.endpoint)) throw Object.assign(new Error('gone'), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
  },
};

const comments = () => sent.filter((s) => s.payload.title.includes('comentou'));

let t: TestCtx;
let c: Awaited<ReturnType<typeof createCouple>>;

beforeAll(async () => {
  t = await createTestApp({ pushSender: sender, commentDebounceMs: 60_000 });
  c = await createCouple(t.app);
});
afterAll(async () => {
  await t.close();
});

const auth = (token: string) => ({ cookies: { memories_session: token } });

const subscribe = (token: string, endpoint: string) =>
  t.app.inject({
    method: 'POST',
    url: '/push/subscriptions',
    ...auth(token),
    payload: { endpoint, keys: { p256dh: 'chave', auth: 'segredo' } },
  });

describe('selo "novo"', () => {
  it('quem criou já viu; a outra pessoa não, até abrir', async () => {
    const m = (await createMemory(t.app, c.a)).json();
    expect(m.seenBy).toEqual(['a']);

    const seen = await t.app.inject({ method: 'POST', url: `/memories/${m.id}/seen`, ...auth(c.b) });
    expect(seen.statusCode).toBe(200);
    expect(seen.json().seenBy).toEqual(['a', 'b']);

    // idempotente
    const again = await t.app.inject({ method: 'POST', url: `/memories/${m.id}/seen`, ...auth(c.b) });
    expect(again.json().seenBy).toEqual(['a', 'b']);
  });

  it('comentar conta como visto', async () => {
    const m = (await createMemory(t.app, c.a)).json();
    const res = await t.app.inject({ method: 'PUT', url: `/memories/${m.id}/rating`, ...auth(c.b), payload: { score: 8 } });
    expect(res.json().seenBy).toEqual(['a', 'b']);
  });

  it('não marca memória de outro casal', async () => {
    const other = await createCouple(t.app);
    const m = (await createMemory(t.app, other.a)).json();
    const res = await t.app.inject({ method: 'POST', url: `/memories/${m.id}/seen`, ...auth(c.b) });
    expect(res.statusCode).toBe(404);
  });
});

describe('aviso de comentário', () => {
  it('valida a inscrição', async () => {
    const bad = await t.app.inject({ method: 'POST', url: '/push/subscriptions', ...auth(c.a), payload: { endpoint: 'http://x' } });
    expect(bad.statusCode).toBe(422);
    const key = await t.app.inject({ method: 'GET', url: '/push/key', ...auth(c.a) });
    expect(key.json().publicKey).toBeTruthy();
  });

  it('avisa só quem criou, uma vez com o texto final', async () => {
    sent.length = 0;
    expect((await subscribe(c.a, 'https://push.test/ana')).statusCode).toBe(204);
    expect((await subscribe(c.b, 'https://push.test/bia')).statusCode).toBe(204);
    const m = (await createMemory(t.app, c.a, { title: 'Cinema' })).json();

    // a Bia digitando (o front salva várias vezes)
    for (const note of ['Amei', 'Amei o filme', 'Amei o filme!']) {
      await t.app.inject({ method: 'PUT', url: `/memories/${m.id}/rating`, ...auth(c.b), payload: { note } });
    }
    await t.push.flush();
    expect(comments()).toHaveLength(1);
    expect(comments()[0].endpoint).toBe('https://push.test/ana');
    expect(comments()[0].payload).toMatchObject({ title: 'Bia comentou em “Cinema”', body: 'Amei o filme!' });
    expect(comments()[0].payload.url).toContain(m.id);
  });

  it('não avisa quando quem criou comenta na própria memória, nem quando só muda a nota', async () => {
    sent.length = 0;
    const m = (await createMemory(t.app, c.a)).json();
    await t.app.inject({ method: 'PUT', url: `/memories/${m.id}/rating`, ...auth(c.a), payload: { note: 'meu' } });
    await t.app.inject({ method: 'PUT', url: `/memories/${m.id}/rating`, ...auth(c.b), payload: { score: 7 } });
    await t.push.flush();
    expect(comments()).toHaveLength(0);
  });

  it('não avisa se o comentário foi apagado antes de disparar', async () => {
    sent.length = 0;
    const m = (await createMemory(t.app, c.a)).json();
    await t.app.inject({ method: 'PUT', url: `/memories/${m.id}/rating`, ...auth(c.b), payload: { note: 'ops' } });
    await t.app.inject({ method: 'PUT', url: `/memories/${m.id}/rating`, ...auth(c.b), payload: { note: null } });
    await t.push.flush();
    expect(comments()).toHaveLength(0);
  });

  it('inscrição expirada é apagada', async () => {
    sent.length = 0;
    gone.add('https://push.test/ana');
    const m = (await createMemory(t.app, c.a)).json();
    await t.app.inject({ method: 'PUT', url: `/memories/${m.id}/rating`, ...auth(c.b), payload: { note: 'oi' } });
    await t.push.flush();
    expect(comments()).toHaveLength(0);
    const rows = await t.client.query(`select endpoint from push_subscriptions`);
    expect(rows.rows.map((r) => (r as { endpoint: string }).endpoint)).toEqual(['https://push.test/bia']);
  });
});

describe('aviso de memória nova', () => {
  it('avisa só a outra pessoa quando sai memória nova', async () => {
    const fresh = await createCouple(t.app);
    await subscribe(fresh.a, 'https://push.test/nova-a');
    await subscribe(fresh.b, 'https://push.test/nova-b');
    sent.length = 0;
    const m = (await createMemory(t.app, fresh.a, { title: 'Praia' })).json();
    await new Promise((r) => setTimeout(r, 200));
    expect(sent).toHaveLength(1);
    expect(sent[0].endpoint).toBe('https://push.test/nova-b');
    expect(sent[0].payload.title).toContain('criou uma memória nova');
    expect(sent[0].payload.body).toContain('Praia');
    expect(sent[0].payload.url).toContain(m.id);
  });
});

describe('aviso de fotos novas', () => {
  it('avisa só a outra pessoa, seja de quem for a memória', async () => {
    const fresh = await createCouple(t.app);
    await subscribe(fresh.a, 'https://push.test/fotos-a');
    await subscribe(fresh.b, 'https://push.test/fotos-b');
    const m = (await createMemory(t.app, fresh.a, { title: 'Praia' })).json();
    await new Promise((r) => setTimeout(r, 200)); // deixa sair o aviso de memória nova

    const add = async (token: string, n: number) => {
      sent.length = 0;
      const body = multipart({}, await jpegFiles(n));
      const res = await t.app.inject({ method: 'POST', url: `/memories/${m.id}/photos`, ...auth(token), ...body });
      expect(res.statusCode).toBe(200);
      await new Promise((r) => setTimeout(r, 200));
      expect(sent).toHaveLength(1);
      return sent[0];
    };

    // a Bia põe fotos na memória da Ana
    const toOwner = await add(fresh.b, 2);
    expect(toOwner.endpoint).toBe('https://push.test/fotos-a');
    expect(toOwner.payload).toMatchObject({ title: 'Bia adicionou 2 fotos', body: '“Praia” · Pipa' });
    expect(toOwner.payload.url).toContain(m.id);

    // a Ana põe foto na própria memória
    const toPartner = await add(fresh.a, 1);
    expect(toPartner.endpoint).toBe('https://push.test/fotos-b');
    expect(toPartner.payload.title).toBe('Ana adicionou 1 foto');
  });
});
