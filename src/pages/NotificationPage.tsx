import { useEffect } from 'react';
import { api } from '../api';
import { Header } from '../components/Header';
import { LoadingState } from '../components/States';
import { useAsync } from '../hooks/useAsync';
import { navigate } from '../router';

export function NotificationPage({ id }: { id: string }) {
  const target = useAsync(() => api.getNotificationTarget(id), [id]);

  useEffect(() => {
    if (target.data) navigate(target.data.path, true);
  }, [target.data]);

  return (
    <>
      <Header simple />
      <main className="page notification-page">
        {target.loading || target.data ? <LoadingState /> : (
          <div className="state-panel">
            <strong>{target.error ?? 'この予定を表示できません'}</strong>
            <button className="secondary-button" onClick={() => navigate('/')}>予定一覧へ</button>
          </div>
        )}
      </main>
    </>
  );
}
