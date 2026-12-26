import { createApp } from './app';
import { D1ReminderRepository } from './d1Repository';
import { DeliveryService } from './deliveryService';
import type { Env } from './env';
import { WebPushGateway } from './push';
import { ReminderService } from './reminderService';

function dependencies(env: Env) {
  const repository = new D1ReminderRepository(env.DB, env.VAPID_PUBLIC_KEY ?? null);
  const reminderService = new ReminderService(repository);
  const deliveryService = env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? new DeliveryService(
        repository,
        new WebPushGateway({
          subject: env.VAPID_SUBJECT,
          publicKey: env.VAPID_PUBLIC_KEY,
          privateKey: env.VAPID_PRIVATE_KEY,
        }),
      )
    : null;
  return { repository, reminderService, deliveryService };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return createApp(dependencies(env))(request, env);
  },
  async scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext): Promise<void> {
    const { deliveryService } = dependencies(env);
    if (!deliveryService) {
      console.error('VAPID keys are not configured; scheduled notifications cannot be delivered.');
      return;
    }
    context.waitUntil(deliveryService.processDue().then((result) => console.log(JSON.stringify(result))));
  },
};
