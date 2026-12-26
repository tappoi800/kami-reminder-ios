import { useEffect, useState } from 'react';
import { APP_NAME } from '../config';
import { navigate } from '../router';

type HeaderView = 'upcoming' | 'history';

export function Header({ simple = false, activeView }: { simple?: boolean; activeView?: HeaderView }) {
  const [notificationReady, setNotificationReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (simple) return;
    const refresh = async () => {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) {
        setNotificationReady(false);
        return;
      }
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      setNotificationReady(Notification.permission === 'granted' && Boolean(subscription));
    };
    const onVisibilityChange = () => { if (document.visibilityState === 'visible') void refresh(); };
    void refresh();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [simple]);

  return (
    <header className="app-header">
      <button className="brand-button" onClick={() => navigate('/')} aria-label="ホームへ戻る">{APP_NAME}</button>
      {!simple && (
        <nav className="header-actions" aria-label="メインナビゲーション">
          {notificationReady === false && (
            <button className="notification-warning-button" onClick={() => navigate('/diagnostics')} aria-label="この端末の通知が無効です。通知設定を開く">⚠ 通知OFF</button>
          )}
          {activeView && (
            <div className="view-switch" aria-label="予定と履歴の切り替え">
              <button className={activeView === 'upcoming' ? 'active' : ''} onClick={() => navigate('/')} aria-current={activeView === 'upcoming' ? 'page' : undefined}>予定</button>
              <button className={activeView === 'history' ? 'active' : ''} onClick={() => navigate('/history')} aria-current={activeView === 'history' ? 'page' : undefined}>履歴</button>
            </div>
          )}
          <button className="icon-button" onClick={() => navigate('/diagnostics')} aria-label="通知設定・診断">⚙</button>
        </nav>
      )}
    </header>
  );
}
