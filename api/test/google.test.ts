import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GoogleProfile } from '../src/auth/google.js';
import { users } from '../src/db/schema.js';
import { createTestApp, register, sessionCookie, uniqueEmail, type TestCtx } from './helpers.js';

// Verificador falso: o "credential" é um JSON com o perfil; "invalido..." simula assinatura ruim.
const fakeVerifier = async (credential: string): Promise<GoogleProfile> => {
  if (credential.startsWith('invalido')) throw new Error('assinatura inválida');
  return JSON.parse(credential) as GoogleProfile;
};
const cred = (p: Partial<GoogleProfile> & { sub: string; email: string }) =>
  JSON.stringify({ emailVerified: true, name: 'Pessoa Google', ...p });

let t: TestCtx;
beforeAll(async () => {
  t = await createTestApp({ googleVerifier: fakeVerifier });
});
afterAll(async () => {
  await t.close();
});

const google = (credential: string) => t.app.inject({ method: 'POST', url: '/auth/google', payload: { credential } });

describe('login com Google', () => {
  it('primeiro acesso cria conta sem senha (201) e abre sessão', async () => {
    const email = uniqueEmail('G');
    const res = await google(cred({ sub: 'sub-novo-1', email, name: 'Maurício' }));
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      user: { id: expect.any(String), email: email.toLowerCase(), name: 'Maurício' },
      couple: null,
      side: null,
    });
    const me = await t.app.inject({ method: 'GET', url: '/me', cookies: { nos_session: sessionCookie(res) } });
    expect(me.statusCode).toBe(200);
    const [row] = await t.db.select().from(users).where(eq(users.email, email.toLowerCase()));
    expect(row?.passwordHash).toBeNull();
    expect(row?.googleSub).toBe('sub-novo-1');
  });

  it('segundo acesso com o mesmo sub entra na mesma conta (200), mesmo se o e-mail mudou', async () => {
    const email = uniqueEmail('G2');
    const first = await google(cred({ sub: 'sub-2', email }));
    const again = await google(cred({ sub: 'sub-2', email: uniqueEmail('outro') }));
    expect(again.statusCode).toBe(200);
    expect(again.json().user.id).toBe(first.json().user.id);
  });

  it('vincula a conta de e-mail/senha existente com o mesmo e-mail', async () => {
    const r = await register(t.app, 'Senha');
    const res = await google(cred({ sub: 'sub-vinc', email: r.email.toUpperCase() }));
    expect(res.statusCode).toBe(200);
    expect(res.json().user.id).toBe(r.me.user.id);
    expect(res.json().user.name).toBe('Senha'); // não sobrescreve o nome
    // a senha continua funcionando
    const login = await t.app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: r.email, password: 'senha-segura-123' },
    });
    expect(login.statusCode).toBe(200);
  });

  it('e-mail já ligado a outra conta Google → 409', async () => {
    const email = uniqueEmail('G3');
    await google(cred({ sub: 'sub-a', email }));
    const res = await google(cred({ sub: 'sub-b', email }));
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('CONFLICT');
  });

  it('e-mail não verificado → 401', async () => {
    const res = await google(cred({ sub: 'sub-nv', email: uniqueEmail('nv'), emailVerified: false }));
    expect(res.statusCode).toBe(401);
  });

  it('token inválido → 401; sem token → 422', async () => {
    const bad = await google('invalido-xxxxxxxxxxxxxxxxxxxxxxxx');
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error.code).toBe('UNAUTHORIZED');
    const none = await t.app.inject({ method: 'POST', url: '/auth/google', payload: {} });
    expect(none.statusCode).toBe(422);
  });

  it('conta só-Google não entra por senha (401 genérico)', async () => {
    const email = uniqueEmail('G4');
    await google(cred({ sub: 'sub-4', email }));
    const res = await t.app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'qualquer-coisa' } });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.message).toBe('E-mail ou senha incorretos.');
  });

  it('nome longo do Google é cortado em 40 caracteres', async () => {
    const res = await google(cred({ sub: 'sub-5', email: uniqueEmail('G5'), name: 'A'.repeat(60) }));
    expect(res.statusCode).toBe(201);
    expect(res.json().user.name).toHaveLength(40);
  });
});

describe('login com Google desligado', () => {
  it('sem GOOGLE_CLIENT_ID → 404', async () => {
    const off = await createTestApp();
    const res = await off.app.inject({ method: 'POST', url: '/auth/google', payload: { credential: 'x'.repeat(30) } });
    expect(res.statusCode).toBe(404);
    await off.close();
  });
});
