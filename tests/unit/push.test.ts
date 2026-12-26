import { describe, expect, it, vi } from 'vitest';
import type { PushSubscriptionRecord } from '../../src/domain/types';
import { WebPushGateway } from '../../worker/push';

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function pushFixture() {
  const vapidPair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  ) as CryptoKeyPair;
  const vapidPublic = await crypto.subtle.exportKey('raw', vapidPair.publicKey);
  const vapidPrivate = await crypto.subtle.exportKey('jwk', vapidPair.privateKey);

  const subscriberPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  ) as CryptoKeyPair;
  const subscriberPublic = await crypto.subtle.exportKey('raw', subscriberPair.publicKey);

  const subscription: PushSubscriptionRecord = {
    id: 'subscription-1',
    endpoint: 'https://push.example.test/delivery',
    p256dh: base64Url(new Uint8Array(subscriberPublic)),
    auth: base64Url(new Uint8Array(16).fill(7)),
    isActive: true,
    lastSuccessAt: null,
    lastFailureAt: null,
    lastError: null,
    createdAt: '2026-07-12T00:00:00.000Z',
    updatedAt: '2026-07-12T00:00:00.000Z',
  };

  return {
    subscription,
    vapid: {
      subject: 'mailto:test@example.com',
      publicKey: base64Url(new Uint8Array(vapidPublic)),
      privateKey: vapidPrivate.d!,
    },
  };
}

describe('WebPushGateway', () => {
  it('calls a Workers-style fetch function without changing its this reference', async () => {
    const { subscription, vapid } = await pushFixture();
    const workersFetch = vi.fn(function (this: unknown) {
      if (this !== undefined) {
        throw new TypeError('Illegal invocation: function called with incorrect `this` reference');
      }
      return Promise.resolve(new Response(null, { status: 201 }));
    }) as unknown as typeof fetch;
    const gateway = new WebPushGateway(vapid, workersFetch);

    await expect(gateway.send(subscription, { title: 'テスト通知' })).resolves.toEqual({
      ok: true,
      invalid: false,
      httpStatus: 201,
      error: null,
    });
    expect(workersFetch).toHaveBeenCalledOnce();
  });
});
