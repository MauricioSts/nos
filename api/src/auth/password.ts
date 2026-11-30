import argon2 from 'argon2';

const OPTIONS = { type: argon2.argon2id } as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;

/** Roda um verify "de mentira" para o tempo de resposta não revelar se o e-mail existe. */
export async function fakeVerify(password: string): Promise<void> {
  dummyHash ??= argon2.hash('memories-dummy-password-para-tempo-constante', OPTIONS);
  await verifyPassword(await dummyHash, password);
}
