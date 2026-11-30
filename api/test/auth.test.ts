import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../src/auth/session.js';
import { emailCodes, sessions } from '../src/db/schema.js';
import { createTestApp, register, sessionCookie, uniqueEmail, type TestCtx } from './helpers.js';

let t: TestCtx;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t.close();
});

describe('auth', () => {
  it('GET /health responde sem sessão', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('registro manda código (202, sem sessão); código certo confirma, abre sessão e devolve Me', async () => {
    const email = uniqueEmail('Reg');
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { name: '  Mau ', email, password: 'senha-segura' },
    });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ pending: true, email: email.toLowerCase() });
    expect(res.cookies.find((c) => c.name === 'memories_session')).toBeUndefined();
    const sent = t.mail.sent.at(-1);
    expect(sent?.to).toBe(email.toLowerCase());
    expect(sent?.html).toContain('Mau');

    // antes de confirmar, login com a senha certa → 403 EMAIL_NOT_VERIFIED
    const early = await t.app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'senha-segura' } });
    expect(early.statusCode).toBe(403);
    expect(early.json().error.code).toBe('EMAIL_NOT_VERIFIED');

    const wrong = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: '000000' === t.mail.lastCode(email) ? '111111' : '000000' } });
    expect(wrong.statusCode).toBe(422);
    expect(wrong.json().error.fields.code).toBe('Código incorreto.');

    const ok = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: t.mail.lastCode(email).replace(/(\d{3})/, '$1 ') } });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({
      user: { id: expect.any(String), email: email.toLowerCase(), name: 'Mau' },
      couple: null,
      side: null,
    });
    const cookie = ok.cookies.find((c) => c.name === 'memories_session');
    expect(cookie).toBeDefined();
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.path).toBe('/');
    expect(cookie?.domain).toBeUndefined();
    expect(cookie?.secure).toBeFalsy();
    expect(String(cookie?.sameSite).toLowerCase()).toBe('lax');
    expect(cookie?.maxAge).toBe(60 * 24 * 60 * 60);

    const again = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: '123456' } });
    expect(again.statusCode).toBe(409);
    const login = await t.app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'senha-segura' } });
    expect(login.statusCode).toBe(200);
  });

  it('5 códigos errados travam o código; reenviar respeita 1 minuto', async () => {
    const email = uniqueEmail('Trava');
    await t.app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'T', email, password: 'senha-segura' } });
    const right = t.mail.lastCode(email);
    const bad = right === '999999' ? '000000' : '999999';
    for (let i = 0; i < 4; i++) {
      const r = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: bad } });
      expect(r.json().error.fields.code).toBe('Código incorreto.');
    }
    const fifth = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: bad } });
    expect(fifth.json().error.fields.code).toMatch(/Tentativas demais/);
    const locked = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: right } });
    expect(locked.statusCode).toBe(422);

    const count = t.mail.sent.length;
    const resend = await t.app.inject({ method: 'POST', url: '/auth/resend', payload: { email } });
    expect(resend.statusCode).toBe(204);
    expect(t.mail.sent.length).toBe(count); // ainda dentro do minuto
    // e-mail inexistente também 204, sem mandar nada
    const ghost = await t.app.inject({ method: 'POST', url: '/auth/resend', payload: { email: uniqueEmail('x') } });
    expect(ghost.statusCode).toBe(204);
    expect(t.mail.sent.length).toBe(count);
  });

  it('falha no envio do e-mail → 502 e dá pra tentar de novo na hora', async () => {
    const failing = await createTestApp({ mailer: { send: async () => { throw new Error('smtp fora'); } } });
    try {
      const email = uniqueEmail('Smtp');
      const payload = { name: 'S', email, password: 'senha-segura' };
      const first = await failing.app.inject({ method: 'POST', url: '/auth/register', payload });
      expect(first.statusCode).toBe(502);
      expect(first.json().error.message).toMatch(/Não deu pra mandar o e-mail/);
      const rows = await failing.db.select().from(emailCodes);
      expect(rows).toHaveLength(0);
    } finally {
      await failing.close();
    }
  });

  it('código expirado → 422 pedindo outro', async () => {
    const email = uniqueEmail('Exp');
    await t.app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'E', email, password: 'senha-segura' } });
    await t.db.update(emailCodes).set({ expiresAt: new Date(Date.now() - 1000) });
    const r = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: t.mail.lastCode(email) } });
    expect(r.statusCode).toBe(422);
    expect(r.json().error.fields.code).toMatch(/expirou/);
  });

  it('cadastrar de novo um e-mail não confirmado troca nome/senha e manda outro código', async () => {
    const email = uniqueEmail('Redo');
    await t.app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'Errado', email, password: 'senha-velha-1' } });
    await t.db.update(emailCodes).set({ sentAt: new Date(Date.now() - 120_000) });
    const res = await t.app.inject({ method: 'POST', url: '/auth/register', payload: { name: 'Certo', email, password: 'senha-nova-1' } });
    expect(res.statusCode).toBe(202);
    const ok = await t.app.inject({ method: 'POST', url: '/auth/verify', payload: { email, code: t.mail.lastCode(email) } });
    expect(ok.json().user.name).toBe('Certo');
    const login = await t.app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'senha-nova-1' } });
    expect(login.statusCode).toBe(200);
  });

  it('409 para e-mail repetido (sem diferenciar maiúsculas)', async () => {
    const email = uniqueEmail('dup');
    await register(t.app, 'A', email);
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { name: 'B', email: email.toUpperCase(), password: 'outra-senha-1' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('CONFLICT');
  });

  it('422 com fields em português para dados inválidos', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: { name: '', email: 'nao-e-email', password: '123' },
    });
    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.error.code).toBe('VALIDATION');
    expect(body.error.fields).toMatchObject({
      name: expect.any(String),
      email: 'E-mail inválido.',
      password: 'A senha precisa ter pelo menos 8 caracteres.',
    });
  });

  it('login ok, senha errada e e-mail inexistente → 401', async () => {
    const { email } = await register(t.app, 'Login');
    const ok = await t.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: email.toUpperCase(), password: 'senha-segura-123' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.email).toBe(email);
    expect(sessionCookie(ok)).toBeTruthy();

    const wrong = await t.app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'errada-123' } });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json()).toEqual({ error: { code: 'UNAUTHORIZED', message: 'E-mail ou senha incorretos.' } });

    const unknown = await t.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: uniqueEmail('ninguem'), password: 'qualquer-123' },
    });
    expect(unknown.statusCode).toBe(401);
  });

  it('/me exige sessão e devolve o usuário', async () => {
    const anon = await t.app.inject({ method: 'GET', url: '/me' });
    expect(anon.statusCode).toBe(401);
    expect(anon.json().error.code).toBe('UNAUTHORIZED');

    const { token } = await register(t.app, 'Eu');
    const res = await t.app.inject({ method: 'GET', url: '/me', cookies: { memories_session: token } });
    expect(res.statusCode).toBe(200);
    expect(res.json().user.name).toBe('Eu');
  });

  it('logout apaga a sessão e limpa o cookie', async () => {
    const { token } = await register(t.app, 'Sai');
    const out = await t.app.inject({ method: 'POST', url: '/auth/logout', cookies: { memories_session: token } });
    expect(out.statusCode).toBe(204);
    const cleared = out.cookies.find((c) => c.name === 'memories_session');
    expect(cleared?.value ?? '').toBe('');

    const after = await t.app.inject({ method: 'GET', url: '/me', cookies: { memories_session: token } });
    expect(after.statusCode).toBe(401);
  });

  it('sessão expirada → 401', async () => {
    const { token } = await register(t.app, 'Expira');
    await t.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.tokenHash, hashToken(token)));
    const res = await t.app.inject({ method: 'GET', url: '/me', cookies: { memories_session: token } });
    expect(res.statusCode).toBe(401);
  });

  it('renova a sessão quando faltam menos de 30 dias', async () => {
    const { token } = await register(t.app, 'Renova');
    await t.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() + 5 * 24 * 3600 * 1000) })
      .where(eq(sessions.tokenHash, hashToken(token)));
    const res = await t.app.inject({ method: 'GET', url: '/me', cookies: { memories_session: token } });
    expect(res.statusCode).toBe(200);
    expect(sessionCookie(res)).toBe(token);
    const [row] = await t.db.select().from(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    expect(new Date(row!.expiresAt).getTime()).toBeGreaterThan(Date.now() + 59 * 24 * 3600 * 1000);
  });

  it('guarda só o sha256 do token no banco', async () => {
    const { token } = await register(t.app, 'Hash');
    const rows = await t.db.select().from(sessions).where(eq(sessions.tokenHash, token));
    expect(rows).toHaveLength(0);
    const hashed = await t.db.select().from(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    expect(hashed).toHaveLength(1);
  });

  it('rota inexistente → 404 no formato do contrato', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/nao-existe' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Rota não encontrada.' } });
  });

  it('JSON inválido → 422', async () => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{nope',
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('VALIDATION');
  });

  it('CORS com credentials só para as origens permitidas', async () => {
    const ok = await t.app.inject({
      method: 'OPTIONS',
      url: '/auth/login',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');

    const bad = await t.app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://malicioso.com' } });
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('rate limit', () => {
  it('login: 429 RATE_LIMITED depois do limite por IP', async () => {
    const limited = await createTestApp({ rateLimits: { auth: 2 } });
    try {
      const payload = { email: uniqueEmail('rl'), password: 'qualquer-123' };
      await limited.app.inject({ method: 'POST', url: '/auth/login', payload });
      await limited.app.inject({ method: 'POST', url: '/auth/login', payload });
      const third = await limited.app.inject({ method: 'POST', url: '/auth/login', payload });
      expect(third.statusCode).toBe(429);
      expect(third.json().error.code).toBe('RATE_LIMITED');
    } finally {
      await limited.close();
    }
  });
});
