import { useEffect, useState } from 'react';
import { api } from '../api';
import { Header } from '../components/Header';
import { ErrorState, LoadingState } from '../components/States';
import { formatTokyoDateTime } from '../domain/time';
import { useAsync } from '../hooks/useAsync';

const USER_DISABLED_PUSH_ERROR = 'ユーザー操作によりこの端末の通知を無効化しました';

function installedAsPwa(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
}

function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

export function DiagnosticsPage({ notify }: { notify: (message: string) => void }) {
  const diagnostics = useAsync(() => api.diagnostics(), []);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => 'Notification' in window ? Notification.permission : 'unsupported');
  const [subscribed, setSubscribed] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    void navigator.serviceWorker.ready.then(async (registration) => {
      setSubscribed(Boolean(await registration.pushManager.getSubscription()));
      setUpdateReady(Boolean(registration.waiting));
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) setUpdateReady(true); });
      });
    });
  }, []);

  async function enableNotifications() {
    setWorking(true);
    setActionError(null);
    try {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) throw new Error('このブラウザはWeb Pushに対応していません');
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== 'granted') throw new Error('通知が許可されませんでした。iPhoneの設定から許可してください。');
      if (!diagnostics.data?.vapidPublicKey) throw new Error('サーバーにVAPID公開鍵が設定されていません');
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription = existing ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(diagnostics.data.vapidPublicKey),
      });
      await api.subscribe(subscription.toJSON());
      setSubscribed(true);
      await diagnostics.reload();
      notify('この端末の通知を有効にしました');
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : '通知を有効にできませんでした');
    } finally {
      setWorking(false);
    }
  }

  async function disableNotifications() {
    if (!window.confirm('この端末への通知を停止します。ほかの端末の通知は停止しません。よろしいですか？')) return;
    setWorking(true);
    setActionError(null);
    try {
      if (!('serviceWorker' in navigator)) throw new Error('このブラウザはWeb Pushに対応していません');
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await api.unsubscribe(subscription.endpoint);
        const removed = await subscription.unsubscribe();
        if (!removed) throw new Error('端末側のPush購読を解除できませんでした');
      }
      setSubscribed(false);
      await diagnostics.reload();
      notify('この端末の通知を無効にしました');
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : '通知を無効にできませんでした');
    } finally {
      setWorking(false);
    }
  }

  async function sendTest() {
    setWorking(true);
    setActionError(null);
    try {
      const result = await api.testPush();
      notify(`テスト通知を${result.successCount}件送信しました`);
      await diagnostics.reload();
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : 'テスト通知を送信できませんでした');
    } finally {
      setWorking(false);
    }
  }

  async function applyUpdate() {
    const registration = await navigator.serviceWorker.getRegistration();
    registration?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  }

  const data = diagnostics.data;
  const visibleLastError = data?.lastError === USER_DISABLED_PUSH_ERROR ? null : (data?.lastError ?? null);

  return (
    <>
      <Header simple />
      <main className="page diagnostics-page">
        <div className="page-heading"><div><span className="eyebrow">NOTIFICATIONS</span><h1>通知設定・診断</h1><p>iPhoneへの通知が届く状態か確認できます。</p></div></div>
        {diagnostics.loading ? <LoadingState /> : diagnostics.error ? <ErrorState message={diagnostics.error} retry={diagnostics.reload} /> : data && (
          <>
            {actionError && <div className="inline-alert" role="alert">{actionError}</div>}
            {updateReady && <div className="update-banner"><span>新しいバージョンがあります</span><button onClick={() => void applyUpdate()}>再読み込み</button></div>}
            <section className="diagnostic-grid">
              <Status label="通知許可" value={permission === 'granted' ? '許可済み' : permission === 'denied' ? '拒否' : permission === 'unsupported' ? '非対応' : '未設定'} good={permission === 'granted'} />
              <Status label="Push購読" value={subscribed && data.activeSubscriptionCount > 0 ? '有効' : '未登録'} good={subscribed && data.activeSubscriptionCount > 0} />
              <Status label="PWAインストール" value={installedAsPwa() ? 'インストール済み' : 'ブラウザで表示中'} good={installedAsPwa()} />
              <Status label="停止・失効した購読" value={`${data.inactiveSubscriptionCount}件`} good={data.inactiveSubscriptionCount === 0} />
            </section>
            <section className="detail-section diagnostic-actions">
              <h2>この端末の通知</h2>
              <button className="primary-button" onClick={() => void enableNotifications()} disabled={working}>{working ? '処理中...' : 'この端末の通知を有効化'}</button>
              <button className="secondary-button" onClick={() => void sendTest()} disabled={working || !subscribed}>テスト通知を送信</button>
              <button className="danger-outline-button" onClick={() => void disableNotifications()} disabled={working || !subscribed}>この端末の通知を無効化</button>
              <p className="muted">無効化しても、同じアカウントのほかの端末への通知は継続します。</p>
            </section>
            <section className="detail-section">
              <h2>直近の配信状態</h2>
              <dl className="diagnostic-details">
                <div><dt>最終送信成功</dt><dd>{data.lastSuccessAt ? formatTokyoDateTime(data.lastSuccessAt) : 'まだありません'}</dd></div>
                <div><dt>最終送信エラー</dt><dd className={visibleLastError ? 'error-text' : ''}>{visibleLastError ?? 'ありません'}</dd></div>
              </dl>
              {data.inactiveSubscriptionCount > 0 && subscribed && <p className="inline-alert">停止または失効したPush購読があります。現在の端末でテスト通知が届く場合は、そのまま利用できます。</p>}
            </section>
            <section className="detail-section instructions">
              <h2>iPhoneで通知を有効にする手順</h2>
              <ol><li>Safariの共有ボタンから「ホーム画面に追加」します。</li><li>ホーム画面の「神リマインダー」を開きます。</li><li>この画面で「この端末の通知を有効化」を押し、「許可」を選びます。</li><li>届かない場合は「設定」→「通知」→「神リマインダー」を確認します。</li></ol>
            </section>
          </>
        )}
      </main>
    </>
  );
}

function Status({ label, value, good }: { label: string; value: string; good: boolean }) {
  return <div className="status-card"><span>{label}</span><strong><i className={good ? 'status-dot good' : 'status-dot'} />{value}</strong></div>;
}
