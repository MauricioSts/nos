import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INVITE_RE } from '../src/services/couples.js';
import { createTestApp, register, type TestCtx } from './helpers.js';

let t: TestCtx;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('casal e convite', () => {
  it('cria casal (lado a, nameA padrão = nome do usuário) e entra com código em minúsculas e espaços', async () => {
    const a = await register(t.app, 'Mau');
    const created = await t.app.inject({
      method: 'POST',
      url: '/couple',
      cookies: { memories_session: a.token },
      payload: { nameB: 'Amor', since: '2024-06-12' },
    });
    expect(created.statusCode).toBe(201);
    const me = created.json();
    expect(me.side).toBe('a');
    expect(me.couple).toMatchObject({
      nameA: 'Mau',
      nameB: 'Amor',
      since: '2024-06-12',
      members: [{ userId: a.me.user.id, side: 'a', name: 'Mau' }],
    });
    const code: string = me.couple.inviteCode;
    expect(code).toMatch(INVITE_RE);

    // /me reflete o casal
    const meAgain = await t.app.inject({ method: 'GET', url: '/me', cookies: { memories_session: a.token } });
    expect(meAgain.json().couple.inviteCode).toBe(code);

    const b = await register(t.app, 'Bia');
    const messy = `  ${code.slice(0, 3).toLowerCase()} - ${code.slice(3).toLowerCase()}  `;
    const joined = await t.app.inject({
      method: 'POST',
      url: '/couple/join',
      cookies: { memories_session: b.token },
      payload: { code: messy },
    });
    expect(joined.statusCode).toBe(200);
    const meB = joined.json();
    expect(meB.side).toBe('b');
    expect(meB.couple.inviteCode).toBeNull();
    expect(meB.couple.members).toEqual([
      { userId: a.me.user.id, side: 'a', name: 'Mau' },
      { userId: b.me.user.id, side: 'b', name: 'Bia' },
    ]);

    // Terceiro usuário com o mesmo código → 409 (casal cheio)
    const c = await register(t.app, 'Cris');
    const third = await t.app.inject({
      method: 'POST',
      url: '/couple/join',
      cookies: { memories_session: c.token },
      payload: { code },
    });
    expect(third.statusCode).toBe(409);
    expect(third.json().error.code).toBe('CONFLICT');
  });

  it('código inválido → 404', async () => {
    const u = await register(t.app, 'Zé');
    const res = await t.app.inject({
      method: 'POST',
      url: '/couple/join',
      cookies: { memories_session: u.token },
      payload: { code: 'ZZZZZZ' },
    });
    expect(res.statusCode).toBe(404);
    const bad = await t.app.inject({
      method: 'POST',
      url: '/couple/join',
      cookies: { memories_session: u.token },
      payload: { code: '0OIL1' },
    });
    expect(bad.statusCode).toBe(404);
  });

  it('quem já tem casal recebe 409 ao criar ou entrar em outro', async () => {
    const a = await register(t.app, 'Um');
    const created = await t.app.inject({
      method: 'POST',
      url: '/couple',
      cookies: { memories_session: a.token },
      payload: { nameA: 'Primeiro', nameB: 'Dois', since: '2023-01-01' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().couple.nameA).toBe('Primeiro');

    const again = await t.app.inject({
      method: 'POST',
      url: '/couple',
      cookies: { memories_session: a.token },
      payload: { nameB: 'Outro', since: '2023-01-01' },
    });
    expect(again.statusCode).toBe(409);

    const other = await register(t.app, 'Outra');
    const otherCouple = await t.app.inject({
      method: 'POST',
      url: '/couple',
      cookies: { memories_session: other.token },
      payload: { nameB: 'X', since: '2023-01-01' },
    });
    const join = await t.app.inject({
      method: 'POST',
      url: '/couple/join',
      cookies: { memories_session: a.token },
      payload: { code: otherCouple.json().couple.inviteCode },
    });
    expect(join.statusCode).toBe(409);
  });

  it('valida data e nomes', async () => {
    const a = await register(t.app, 'Val');
    const res = await t.app.inject({
      method: 'POST',
      url: '/couple',
      cookies: { memories_session: a.token },
      payload: { nameB: '', since: '2024-02-30' },
    });
    expect(res.statusCode).toBe(422);
    expect(Object.keys(res.json().error.fields).sort()).toEqual(['nameB', 'since']);
  });

  it('PATCH /couple atualiza e devolve Couple; sem casal → 403', async () => {
    const a = await register(t.app, 'Pat');
    const none = await t.app.inject({
      method: 'PATCH',
      url: '/couple',
      cookies: { memories_session: a.token },
      payload: { nameB: 'X' },
    });
    expect(none.statusCode).toBe(403);
    expect(none.json().error.code).toBe('FORBIDDEN');

    await t.app.inject({
      method: 'POST',
      url: '/couple',
      cookies: { memories_session: a.token },
      payload: { nameB: 'Bê', since: '2024-01-01' },
    });
    const res = await t.app.inject({
      method: 'PATCH',
      url: '/couple',
      cookies: { memories_session: a.token },
      payload: { nameB: 'Amor', since: '2024-06-12' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ nameA: 'Pat', nameB: 'Amor', since: '2024-06-12' });
    expect(res.json().inviteCode).toMatch(INVITE_RE);
  });
});
