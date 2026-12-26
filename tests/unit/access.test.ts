import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCAL_ACCESS_SUBJECT, verifyAccess } from '../../worker/access';
import type { Env } from '../../worker/env';

const request = new Request('https://example.com/api/health');

describe('Cloudflare Access identity resolution', () => {
  it('returns a deterministic local identity when Access verification is disabled', async () => {
    const identity = await verifyAccess(request, { REQUIRE_ACCESS_JWT: 'false' } as Env);
    expect(identity).toEqual({
      subject: DEFAULT_LOCAL_ACCESS_SUBJECT,
      email: 'local@example.invalid',
      displayName: 'Local User',
    });
  });

  it('uses configured local identity values for development and tests', async () => {
    const identity = await verifyAccess(request, {
      REQUIRE_ACCESS_JWT: 'false',
      LOCAL_USER_ID: 'developer-subject',
      LOCAL_USER_EMAIL: 'Developer@Example.COM ',
      LOCAL_USER_NAME: ' Developer ',
    } as Env);
    expect(identity).toEqual({
      subject: 'developer-subject',
      email: 'developer@example.com',
      displayName: 'Developer',
    });
  });

  it('rejects production requests when Access configuration is incomplete', async () => {
    expect(await verifyAccess(request, { REQUIRE_ACCESS_JWT: 'true' } as Env)).toBeNull();
    expect(await verifyAccess(request, {
      REQUIRE_ACCESS_JWT: 'true',
      ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
    } as Env)).toBeNull();
  });
});
