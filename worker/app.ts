import { PRODUCT_TIME_ZONE } from '../src/config';
import type { PushSubscriptionRecord } from '../src/domain/types';
import { nowIso } from '../src/domain/time';
import { ValidationError, type ReminderInput } from '../src/domain/validation';
import { DEFAULT_LOCAL_ACCESS_SUBJECT, type AccessIdentity, verifyAccess } from './access';
import { DeliveryService } from './deliveryService';
import type { Env } from './env';
import type { ReminderRepository } from './repository';
import { ReminderService } from './reminderService';

export interface AppDependencies {
  repository: ReminderRepository;
  reminderService: ReminderService;
  deliveryService: DeliveryService | null;
  now?: () => Date;
  createId?: () => string;
  createUserId?: () => string;
  resolveIdentity?: (request: Request, env: Env) => Promise<AccessIdentity | null>;
  verifyRequest?: (request: Request, env: Env) => Promise<boolean>;
}

const fallbackTestIdentity: AccessIdentity = {
  subject: DEFAULT_LOCAL_ACCESS_SUBJECT,
  email: 'local@example.invalid',
  displayName: 'Local User',
};

const USER_DISABLED_PUSH_ERROR = 'ユーザー操作によりこの端末の通知を無効化しました';
const SLOW_API_STAGE_MS = 1_000;

export function createApp(dependencies: AppDependencies) {
  const now = dependencies.now ?? (() => new Date());
  const createId = dependencies.createId ?? (() => crypto.randomUUID());
  const createUserId = dependencies.createUserId ?? (() => crypto.randomUUID());

  return async (request: Request, env: Env): Promise<Response> => {
    const url = new URL(request.url);
    const isApiRequest = url.pathname.startsWith('/api/');
    const accessStartedAt = performance.now();
    const identity = dependencies.resolveIdentity
      ? await dependencies.resolveIdentity(request, env)
      : dependencies.verifyRequest
        ? (await dependencies.verifyRequest(request, env) ? fallbackTestIdentity : null)
        : await verifyAccess(request, env);
    const accessMs = performance.now() - accessStartedAt;

    if (!identity) {
      if (isApiRequest) logSlowApiBootstrap(request, url, accessMs);
      return isApiRequest
        ? json({ error: '認証セッションが無効です。再ログインしてください。' }, 401)
        : new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    if (!isApiRequest) return env.ASSETS.fetch(request);

    const requestNow = now();
    const timestamp = nowIso(requestNow);

    try {
      const userStartedAt = performance.now();
      const userId = await dependencies.repository.resolveUser({
        subject: identity.subject,
        email: identity.email,
        displayName: identity.displayName,
      }, timestamp, createUserId);
      const resolveUserMs = performance.now() - userStartedAt;
      logSlowApiBootstrap(request, url, accessMs, resolveUserMs);

      if (request.method === 'GET' && url.pathname === '/api/health') {
        return json({ ok: true, timeZone: PRODUCT_TIME_ZONE });
      }
      if (request.method === 'GET' && url.pathname === '/api/reminders') {
        return json({ reminders: await dependencies.reminderService.list(requestNow, userId) });
      }
      if (request.method === 'GET' && url.pathname === '/api/history') {
        return json({ history: await dependencies.reminderService.listHistory(requestNow, userId) });
      }
      if (request.method === 'POST' && url.pathname === '/api/reminders') {
        const idempotencyKey = request.headers.get('Idempotency-Key');
        if (!idempotencyKey || idempotencyKey.length > 100) return json({ error: 'Idempotency-Keyが必要です' }, 400);
        const saved = await dependencies.repository.findIdempotentResponse(idempotencyKey, userId);
        if (saved) return new Response(saved.body, { status: saved.status, headers: jsonHeaders });
        const reminder = await dependencies.reminderService.create(
          await readJson<ReminderInput>(request),
          requestNow,
          userId,
        );
        const body = JSON.stringify({ reminder });
        await dependencies.repository.saveIdempotentResponse(
          idempotencyKey,
          { status: 201, body },
          timestamp,
          userId,
        );
        return new Response(body, { status: 201, headers: jsonHeaders });
      }

      const notificationTargetMatch = url.pathname.match(/^\/api\/notification-target\/([^/]+)$/);
      if (request.method === 'GET' && notificationTargetMatch) {
        const target = await dependencies.reminderService.resolveNotificationTarget(
          decodeURIComponent(notificationTargetMatch[1]),
          requestNow,
          userId,
        );
        return target ? json({ target }) : json({ error: 'この予定の表示期間は終了しました' }, 404);
      }

      const historyMatch = url.pathname.match(/^\/api\/history\/([^/]+)$/);
      if (request.method === 'GET' && historyMatch) {
        const history = await dependencies.reminderService.getHistory(
          decodeURIComponent(historyMatch[1]),
          requestNow,
          userId,
        );
        return history ? json({ history }) : json({ error: 'この予定履歴は削除済みまたは保存期間を過ぎています' }, 404);
      }

      const reminderMatch = url.pathname.match(/^\/api\/reminders\/([^/]+)$/);
      if (reminderMatch) {
        const id = decodeURIComponent(reminderMatch[1]);
        if (request.method === 'GET') {
          const reminder = await dependencies.reminderService.get(id, userId);
          return reminder ? json({ reminder }) : json({ error: 'この予定は完了済みまたは削除済みです' }, 404);
        }
        if (request.method === 'PUT') {
          const reminder = await dependencies.reminderService.update(
            id,
            await readJson<ReminderInput>(request),
            requestNow,
            userId,
          );
          return reminder ? json({ reminder }) : json({ error: 'この予定は完了済みまたは削除済みです' }, 404);
        }
        if (request.method === 'DELETE') {
          const removed = await dependencies.reminderService.remove(id, userId);
          return removed.found ? json(removed) : json({ error: 'この予定は完了済みまたは削除済みです' }, 404);
        }
      }

      const completeMatch = url.pathname.match(/^\/api\/reminders\/([^/]+)\/complete$/);
      if (request.method === 'POST' && completeMatch) {
        const completed = await dependencies.reminderService.complete(
          decodeURIComponent(completeMatch[1]),
          requestNow,
          userId,
        );
        return completed.found ? json(completed) : json({ error: 'この予定は完了済みまたは削除済みです' }, 404);
      }

      if (request.method === 'GET' && url.pathname === '/api/diagnostics') {
        return json({ diagnostics: await dependencies.repository.getDiagnostics(userId) });
      }
      if (request.method === 'POST' && url.pathname === '/api/push/subscriptions') {
        const body = await readJson<{ endpoint?: string; keys?: { p256dh?: string; auth?: string } }>(request);
        if (!body.endpoint || !body.keys?.p256dh || !body.keys.auth) return json({ error: 'Push購読データが不正です' }, 400);
        const subscription: PushSubscriptionRecord = {
          id: createId(),
          endpoint: body.endpoint,
          p256dh: body.keys.p256dh,
          auth: body.keys.auth,
          isActive: true,
          lastSuccessAt: null,
          lastFailureAt: null,
          lastError: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await dependencies.repository.upsertPushSubscription(subscription, userId);
        return json({ ok: true }, 201);
      }
      if (request.method === 'DELETE' && url.pathname === '/api/push/subscriptions') {
        const body = await readJson<{ endpoint?: string }>(request);
        if (!body.endpoint) return json({ error: 'Push購読の送信先が必要です' }, 400);
        const subscriptions = await dependencies.repository.listActivePushSubscriptions(userId);
        const matches = subscriptions.filter((subscription) => subscription.endpoint === body.endpoint);
        await Promise.all(matches.map((subscription) => dependencies.repository.deactivatePushSubscription(
          subscription.id,
          USER_DISABLED_PUSH_ERROR,
          timestamp,
        )));
        return json({ ok: true, disabledCount: matches.length });
      }
      if (request.method === 'POST' && url.pathname === '/api/push/test') {
        if (!dependencies.deliveryService) return json({ error: 'VAPID秘密鍵が設定されていません' }, 503);
        const result = await dependencies.deliveryService.sendTest(requestNow, userId);
        return result.successCount > 0 ? json(result) : json({ ...result, error: result.error ?? '有効なPush購読がありません' }, 503);
      }
      return json({ error: 'APIが見つかりません' }, 404);
    } catch (error) {
      if (error instanceof ValidationError) return json({ error: error.message, fields: error.fields }, 422);
      if (error instanceof SyntaxError) return json({ error: 'JSONリクエストが不正です' }, 400);
      console.error(error);
      return json({ error: 'サーバーエラーが発生しました' }, 500);
    }
  };
}

const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

function json(value: unknown, status = 200): Response {
  return Response.json(value, { status, headers: jsonHeaders });
}

function logSlowApiBootstrap(
  request: Request,
  url: URL,
  accessMs: number,
  resolveUserMs?: number,
): void {
  if (accessMs < SLOW_API_STAGE_MS && (resolveUserMs ?? 0) < SLOW_API_STAGE_MS) return;
  console.warn(JSON.stringify({
    source: 'worker-api',
    event: 'slow-bootstrap',
    method: request.method,
    path: url.pathname,
    accessMs: Math.round(accessMs),
    resolveUserMs: resolveUserMs === undefined ? null : Math.round(resolveUserMs),
  }));
}

async function readJson<T>(request: Request): Promise<T> {
  if (!request.headers.get('Content-Type')?.includes('application/json')) throw new SyntaxError('JSON required');
  return request.json<T>();
}
