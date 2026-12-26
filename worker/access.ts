import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './env';

export const DEFAULT_LOCAL_ACCESS_SUBJECT = 'local-access-subject';

export interface AccessIdentity {
  subject: string;
  email: string;
  displayName: string | null;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

export async function verifyAccess(request: Request, env: Env): Promise<AccessIdentity | null> {
  if (env.REQUIRE_ACCESS_JWT !== 'true') {
    return {
      subject: env.LOCAL_USER_ID ?? DEFAULT_LOCAL_ACCESS_SUBJECT,
      email: (env.LOCAL_USER_EMAIL ?? 'local@example.invalid').trim().toLowerCase(),
      displayName: env.LOCAL_USER_NAME?.trim() || 'Local User',
    };
  }
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const token = request.headers.get('Cf-Access-Jwt-Assertion') ?? readCookie(request.headers.get('Cookie'), 'CF_Authorization');
  if (!token) return null;
  try {
    const domain = env.ACCESS_TEAM_DOMAIN.replace(/\/$/, '');
    let jwks = jwksCache.get(domain);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(`${domain}/cdn-cgi/access/certs`));
      jwksCache.set(domain, jwks);
    }
    const { payload } = await jwtVerify(token, jwks, { issuer: domain, audience: env.ACCESS_AUD });
    const subject = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!subject || !email) return null;
    return {
      subject,
      email,
      displayName: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null,
    };
  } catch {
    return null;
  }
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return null;
}
