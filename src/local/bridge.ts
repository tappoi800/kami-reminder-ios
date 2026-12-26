export type NotificationPermissionState = 'granted' | 'denied' | 'notDetermined';

export interface NativeStatus {
  permission: NotificationPermissionState;
  /** Notifications iOS holds for this app now (at most 64, an iOS limit). */
  reserved: number;
  /** Why the last reservation did not fully work. */
  problem: string | null;
  /** When the shortcut「通知を補充」last ran. */
  shortcutRefilledAt: string | null;
}

/** What the iOS app (ios/KamiReminder/Bridge.swift) does for the page. */
export interface NativeBridge {
  load(): Promise<string | null>;
  /** Writes the data file, then makes the notifications iOS holds match it. */
  save(json: string): Promise<void>;
  status(): Promise<NativeStatus>;
  requestPermission(): Promise<boolean>;
  sendTest(): Promise<void>;
  openSettings(): Promise<void>;
  /** The page a tapped notification asks for, once. */
  takeOpenPath(): Promise<string | null>;
}

interface MessageHandler {
  postMessage(message: { method: string; json?: string }): Promise<unknown>;
}

function messageHandler(): MessageHandler | undefined {
  return (window as unknown as { webkit?: { messageHandlers?: { kami?: MessageHandler } } }).webkit?.messageHandlers?.kami;
}

function iosBridge(handler: MessageHandler): NativeBridge {
  const call = async <T>(method: string, json?: string): Promise<T> => {
    try {
      return await handler.postMessage(json === undefined ? { method } : { method, json }) as T;
    } catch (error) {
      throw new Error(error instanceof Error && error.message ? error.message : '端末の処理に失敗しました', { cause: error });
    }
  };
  return {
    load: () => call('load'),
    save: async (json) => { await call('save', json); },
    status: () => call('status'),
    requestPermission: () => call('requestPermission'),
    sendTest: async () => { await call('sendTest'); },
    openSettings: async () => { await call('openSettings'); },
    takeOpenPath: () => call('takeOpenPath'),
  };
}

const BROWSER_KEY = 'kami-reminder';

/** For `npm run dev` and the screen tests: data in localStorage, no notifications. */
const browserBridge: NativeBridge = {
  load: async () => localStorage.getItem(BROWSER_KEY),
  save: async (json) => localStorage.setItem(BROWSER_KEY, json),
  status: async () => ({ permission: 'denied', reserved: 0, problem: null, shortcutRefilledAt: null }),
  requestPermission: async () => false,
  sendTest: async () => { throw new Error('通知はiOSアプリでだけ使えます'); },
  openSettings: async () => undefined,
  takeOpenPath: async () => null,
};

export function currentBridge(): NativeBridge {
  const handler = messageHandler();
  return handler ? iosBridge(handler) : browserBridge;
}
