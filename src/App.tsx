import { useEffect, useState } from 'react';
import { api } from './api';
import { Toast } from './components/Toast';
import { APP_OPEN_EVENT } from './config';
import { currentBridge } from './local/bridge';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { HistoryDetailPage } from './pages/HistoryDetailPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { ReminderDetailPage } from './pages/ReminderDetailPage';
import { navigate, usePath } from './router';

if (window.location.pathname !== '/') window.history.replaceState(null, '', '/');

export default function App() {
  const path = usePath();
  const [toast, setToast] = useState<string | null>(null);
  const notify = (message: string) => setToast(message);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const open = () => { void openTappedNotification(notify); };
    open();
    window.addEventListener(APP_OPEN_EVENT, open);
    return () => window.removeEventListener(APP_OPEN_EVENT, open);
  }, []);

  let page;
  if (path === '/') page = <HomePage notify={notify} />;
  else if (path === '/history') page = <HistoryPage />;
  else if (path === '/diagnostics') page = <DiagnosticsPage notify={notify} />;
  else if (/^\/reminders\/[^/]+$/.test(path)) page = <ReminderDetailPage id={decodeURIComponent(path.split('/')[2])} notify={notify} />;
  else if (/^\/history\/[^/]+$/.test(path)) page = <HistoryDetailPage id={decodeURIComponent(path.split('/')[2])} notify={notify} />;
  else page = <main className="page state-panel"><h1>ページが見つかりません</h1><button className="primary-button" onClick={() => navigate('/')}>予定一覧へ</button></main>;

  return <>{page}<Toast message={toast} /></>;
}

async function openTappedNotification(notify: (message: string) => void): Promise<void> {
  try {
    const path = await currentBridge().takeOpenPath();
    if (!path) return;
    const id = path.match(/^\/notification\/([^/]+)$/)?.[1];
    const target = id ? await api.getNotificationPath(decodeURIComponent(id)) : path;
    navigate(target ?? '/');
    if (!target) notify('この予定は削除済みか、保存期間を過ぎています');
  } catch {
    notify('通知の予定を開けませんでした');
  }
}
