import { useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Header } from '../components/Header';
import { ReminderFormModal } from '../components/ReminderFormModal';
import { ErrorState, LoadingState } from '../components/States';
import { formatTokyoDateTime } from '../domain/time';
import type { NotificationKind } from '../domain/types';
import type { ReminderInput } from '../domain/validation';
import { useAsync } from '../hooks/useAsync';
import { navigate } from '../router';

const kindLabels: Record<NotificationKind, string> = {
  day_7: '7日前', day_3: '3日前', day_2: '2日前', day_1: '1日前', same_day_6: '当日 6:00',
  hours_3: '3時間前', hours_2: '2時間前', hour_1: '1時間前', minutes_30: '30分前',
  minutes_10: '10分前', minutes_5: '5分前', at_time: '予定時刻',
};

export function ReminderDetailPage({ id, notify }: { id: string; notify: (message: string) => void }) {
  const detail = useAsync(() => api.getReminder(id), [id]);
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'complete' | 'delete' | null>(null);

  useEffect(() => {
    if (detail.data && detail.data.scheduledAt < new Date().toISOString()) {
      navigate(`/history/${encodeURIComponent(id)}`, true);
    }
  }, [detail.data, id]);

  async function update(input: ReminderInput) {
    detail.setData(await api.updateReminder(id, input));
    setEditing(false);
    notify('予定を更新しました');
  }
  async function complete() {
    const result = await api.completeReminder(id);
    navigate('/');
    notify(`完了しました。${result.stoppedCount}件の通知を停止しました`);
  }
  async function remove() {
    await api.deleteReminder(id);
    navigate('/');
    notify('予定を削除しました');
  }

  return (
    <>
      <Header simple />
      <main className="page detail-page">
        {detail.loading ? <LoadingState /> : detail.error ? <ErrorState message={detail.error} retry={detail.reload} /> : detail.data && (
          <>
            <div className="detail-hero">
              <span className="eyebrow">REMINDER</span>
              <h1 className="reminder-content-full">{detail.data.content}</h1>
              <time>{formatTokyoDateTime(detail.data.scheduledAt)}</time>
            </div>
            <section className="detail-section">
              <div className="section-heading"><h2>今後の通知</h2><span>{detail.data.remainingNotificationCount}件</span></div>
              {detail.data.notifications.length ? (
                <ol className="notification-list">
                  {detail.data.notifications.map((item) => <li key={item.id}><span>{kindLabels[item.kind]}</span><time>{formatTokyoDateTime(item.scheduledAt)}</time></li>)}
                </ol>
              ) : <p className="muted">今後の通知はありません</p>}
            </section>
            <div className="detail-actions">
              <button className="secondary-button" onClick={() => setEditing(true)}>編集</button>
              <button className="danger-outline-button" onClick={() => setConfirm('delete')}>削除</button>
            </div>
            <button className="complete-button" onClick={() => setConfirm('complete')}>完了して残りの通知をすべて停止</button>
          </>
        )}
      </main>
      {editing && detail.data && <ReminderFormModal reminder={detail.data} onCancel={() => setEditing(false)} onSave={update} />}
      {confirm === 'complete' && <ConfirmDialog title="予定を完了" message="この予定を完了し、残りの通知をすべて停止しますか？" confirmLabel="完了する" onCancel={() => setConfirm(null)} onConfirm={complete} />}
      {confirm === 'delete' && <ConfirmDialog title="予定を削除" message="この予定を削除しますか？ 残りの通知もすべて停止します。" confirmLabel="削除する" destructive onCancel={() => setConfirm(null)} onConfirm={remove} />}
    </>
  );
}
