import { currentBridge, type NativeStatus } from './local/bridge';
import { ReminderStore } from './local/reminderStore';

export const api = new ReminderStore(currentBridge);

export interface NotificationStatus extends NativeStatus {
  /** Allowed in iOS and not turned off in this app. */
  active: boolean;
}

export const notifications = {
  async status(): Promise<NotificationStatus> {
    const [status, enabled] = await Promise.all([currentBridge().status(), api.notificationsEnabled()]);
    return { ...status, active: enabled && status.permission === 'granted' };
  },
  /** Asks iOS for permission if it was never asked; true when notifications will arrive. */
  async enable(): Promise<boolean> {
    const granted = await currentBridge().requestPermission();
    // Saving also reserves the notifications of the reminders already there.
    if (granted) await api.setNotificationsEnabled(true);
    return granted;
  },
  /** After a reminder is added: asks for permission the first time only. */
  async askOnce(): Promise<void> {
    if ((await currentBridge().status()).permission === 'notDetermined') await notifications.enable();
  },
  disable: () => api.setNotificationsEnabled(false),
  sendTest: () => currentBridge().sendTest(),
  openSettings: () => currentBridge().openSettings(),
};
