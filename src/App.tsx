import { useEffect, useState } from 'react';
import { api } from './api';
import { Toast } from './components/Toast';
import { DiagnosticsPage } from './pages/DiagnosticsPage';
import { HistoryDetailPage } from './pages/HistoryDetailPage';
import { HistoryPage } from './pages/HistoryPage';
import { HomePage } from './pages/HomePage';
import { NotificationPage } from './pages/NotificationPage';
import { ReminderDetailPage } from './pages/ReminderDetailPage';
import { navigate, usePath } from './router';

const initialPath = window.location.pathname;
const openedFromNotification = /^\/notification\/[^/]+$/.test(initialPath);
if (!openedFromNotification && initialPath !== '/') window.history.replaceState(null, '', '/');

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
    if (path === '/reminders') navigate('/', true);
  }, [path]);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const timer = window.setTimeout(() => {
      void navigator.serviceWorker.ready
        .then((registration) => registration.pushManager.getSubscription())
        .then((subscription) => subscription ? api.subscribe(subscription.toJSON()) : undefined)
        .catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  let page;
  if (path === '/') page = <HomePage notify={notify} />;
  else if (path === '/reminders') page = <HomePage notify={notify} />;
  else if (path === '/history') page = <HistoryPage />;
  else if (path === '/diagnostics') page = <DiagnosticsPage notify={notify} />;
  else if (/^\/reminders\/[^/]+$/.test(path)) page = <ReminderDetailPage id={decodeURIComponent(path.split('/')[2])} notify={notify} />;
  else if (/^\/history\/[^/]+$/.test(path)) page = <HistoryDetailPage id={decodeURIComponent(path.split('/')[2])} notify={notify} />;
  else if (/^\/notification\/[^/]+$/.test(path)) page = <NotificationPage id={decodeURIComponent(path.split('/')[2])} />;
  else page = <main className="page state-panel"><h1>ページが見つかりません</h1><button className="primary-button" onClick={() => navigate('/')}>予定一覧へ</button></main>;

  return <>{page}<Toast message={toast} /></>;
}
