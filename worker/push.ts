import { buildPushPayload, type PushSubscription as WebPushSubscription } from '@block65/webcrypto-web-push';
import type { PushSubscriptionRecord } from '../src/domain/types';

export interface PushResult {
  ok: boolean;
  invalid: boolean;
  httpStatus: number | null;
  error: string | null;
}

export interface PushGateway {
  send(subscription: PushSubscriptionRecord, payload: unknown): Promise<PushResult>;
}

export class WebPushGateway implements PushGateway {
  constructor(
    private readonly vapid: { subject: string; publicKey: string; privateKey: string },
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async send(subscription: PushSubscriptionRecord, payload: unknown): Promise<PushResult> {
    try {
      const webSubscription: WebPushSubscription = {
        endpoint: subscription.endpoint,
        expirationTime: null,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      };
      const request = await buildPushPayload(
        { data: JSON.stringify(payload), options: { ttl: 60 * 60 } },
        webSubscription,
        this.vapid,
      );
      // Cloudflare Workers validates the receiver of platform functions such as
      // fetch. Calling a stored function as `this.fetcher()` changes its `this`
      // value to this gateway instance and causes an "Illegal invocation".
      const fetcher = this.fetcher;
      const response = await fetcher(subscription.endpoint, {
        ...request,
        body: new Uint8Array(request.body).buffer,
      });
      if (response.ok) return { ok: true, invalid: false, httpStatus: response.status, error: null };
      const invalid = response.status === 404 || response.status === 410;
      return { ok: false, invalid, httpStatus: response.status, error: `Push API HTTP ${response.status}` };
    } catch (error) {
      return {
        ok: false,
        invalid: false,
        httpStatus: null,
        error: error instanceof Error ? error.message : 'Push送信に失敗しました',
      };
    }
  }
}
