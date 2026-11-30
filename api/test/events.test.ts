import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FRONT_ORIGIN, createCouple, createMemory, createTestApp, register, type TestCtx } from './helpers.js';

let t: TestCtx;
let base: string;

beforeAll(async () => {
  t = await createTestApp();
  await t.app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = t.app.server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});
afterAll(async () => {
  await t.close();
});

interface SseEvent {
  event: string;
  data: unknown;
}

/** Abre um EventSource "na mão" (fetch + leitura do stream). */
async function openStream(token: string) {
  const controller = new AbortController();
  const res = await fetch(`${base}/events`, {
    headers: { cookie: `memories_session=${token}`, origin: FRONT_ORIGIN, accept: 'text/event-stream' },
    signal: controller.signal,
  });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const events: SseEvent[] = [];

  async function pump(until: () => boolean, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (!until()) {
      if (Date.now() > deadline) throw new Error(`timeout esperando SSE; recebido até agora:\n${buffer}`);
      const { value, done } = await reader.read();
      if (done) throw new Error('stream SSE terminou');
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const lines = block.split('\n');
        const ev = lines.find((l) => l.startsWith('event: '));
        const data = lines.find((l) => l.startsWith('data: '));
        if (ev && data) events.push({ event: ev.slice(7), data: JSON.parse(data.slice(6)) });
        if (block.startsWith(': connected')) events.push({ event: ':connected', data: null });
      }
    }
  }

  return {
    res,
    events,
    pump,
    close: () => {
      controller.abort();
      reader.cancel().catch(() => {});
    },
  };
}

describe('SSE /events', () => {
  it('sem sessão → 401 em JSON', async () => {
    const res = await fetch(`${base}/events`);
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('UNAUTHORIZED');
  });

  it('recebe memory.updated quando o outro lado dá nota (e só o próprio casal recebe)', async () => {
    const c1 = await createCouple(t.app);
    const c2 = await createCouple(t.app);
    const memory = (await createMemory(t.app, c1.a)).json();

    const streamA = await openStream(c1.a);
    const streamOther = await openStream(c2.a);
    try {
      expect(streamA.res.status).toBe(200);
      expect(streamA.res.headers.get('content-type')).toContain('text/event-stream');
      expect(streamA.res.headers.get('cache-control')).toContain('no-cache');
      expect(streamA.res.headers.get('x-accel-buffering')).toBe('no');
      expect(streamA.res.headers.get('access-control-allow-origin')).toBe(FRONT_ORIGIN);
      expect(streamA.res.headers.get('access-control-allow-credentials')).toBe('true');

      await streamA.pump(() => streamA.events.some((e) => e.event === ':connected'));
      await streamOther.pump(() => streamOther.events.some((e) => e.event === ':connected'));

      const put = await t.app.inject({
        method: 'PUT',
        url: `/memories/${memory.id}/rating`,
        cookies: { memories_session: c1.b },
        payload: { score: 9, note: 'que dia!' },
      });
      expect(put.statusCode).toBe(200);

      await streamA.pump(() => streamA.events.some((e) => e.event === 'memory.updated'));
      const ev = streamA.events.find((e) => e.event === 'memory.updated')!;
      expect(ev.data).toMatchObject({ id: memory.id, ratings: { b: 9 }, notes: { b: 'que dia!' } });

      // Outro casal não recebeu nada além do "connected"
      expect(streamOther.events.filter((e) => e.event !== ':connected')).toEqual([]);
    } finally {
      streamA.close();
      streamOther.close();
    }
  });

  it('member.joined chega para quem criou o casal (conectado antes de criar)', async () => {
    const a = await register(t.app, 'Antes');
    const stream = await openStream(a.token);
    try {
      await stream.pump(() => stream.events.some((e) => e.event === ':connected'));
      const created = await t.app.inject({
        method: 'POST',
        url: '/couple',
        cookies: { memories_session: a.token },
        payload: { nameB: 'Depois', since: '2025-01-01' },
      });
      const b = await register(t.app, 'Depois');
      await t.app.inject({
        method: 'POST',
        url: '/couple/join',
        cookies: { memories_session: b.token },
        payload: { code: created.json().couple.inviteCode },
      });
      await stream.pump(() => stream.events.some((e) => e.event === 'member.joined'));
      const ev = stream.events.find((e) => e.event === 'member.joined')!;
      expect(ev.data).toMatchObject({ inviteCode: null, members: [{ side: 'a' }, { side: 'b' }] });
    } finally {
      stream.close();
    }
  });

  it('memory.created e memory.deleted', async () => {
    const c = await createCouple(t.app);
    const stream = await openStream(c.b);
    try {
      await stream.pump(() => stream.events.some((e) => e.event === ':connected'));
      const m = (await createMemory(t.app, c.a)).json();
      await stream.pump(() => stream.events.some((e) => e.event === 'memory.created'));
      await t.app.inject({ method: 'DELETE', url: `/memories/${m.id}`, cookies: { memories_session: c.a } });
      await stream.pump(() => stream.events.some((e) => e.event === 'memory.deleted'));
      expect(stream.events.find((e) => e.event === 'memory.deleted')!.data).toEqual({ id: m.id });
    } finally {
      stream.close();
    }
  });
});
