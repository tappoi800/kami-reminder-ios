import { useEffect, useState } from 'react';
import { notifications } from '../api';
import { APP_ACTIVE_EVENT, APP_NAME } from '../config';
import { navigate } from '../router';

type HeaderView = 'upcoming' | 'history';

export function Header({ simple = false, activeView }: { simple?: boolean; activeView?: HeaderView }) {
  const [notificationReady, setNotificationReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (simple) return;
    const refresh = () => {
      void notifications.status().then((status) => setNotificationReady(status.active && !status.problem), () => setNotificationReady(null));
    };
    refresh();
    window.addEventListener(APP_ACTIVE_EVENT, refresh);
    return () => window.removeEventListener(APP_ACTIVE_EVENT, refresh);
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
