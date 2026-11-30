// Login com Google: o front recebe um ID token (Google Identity Services) e a API confere
// assinatura, emissor, validade e audience (= nosso Client ID) antes de abrir sessão.
import { OAuth2Client } from 'google-auth-library';

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

/** Recebe o `credential` (JWT) do Google e devolve o perfil, ou lança se o token for inválido. */
export type GoogleVerifier = (credential: string) => Promise<GoogleProfile>;

export function createGoogleVerifier(clientId: string): GoogleVerifier {
  const client = new OAuth2Client(clientId);
  return async (credential) => {
    const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
    const p = ticket.getPayload();
    if (!p?.sub || !p.email) throw new Error('ID token sem sub/email');
    return {
      sub: p.sub,
      email: p.email,
      emailVerified: p.email_verified === true,
      name: p.given_name || p.name || p.email.split('@')[0] || 'Você',
    };
  };
}
