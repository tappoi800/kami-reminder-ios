import { useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Header } from '../components/Header';
import { ErrorState, LoadingState } from '../components/States';
import { formatTokyoDateTime } from '../domain/time';
import { useAsync } from '../hooks/useAsync';
import { navigate } from '../router';

export function HistoryDetailPage({ id, notify }: { id: string; notify: (message: string) => void }) {
  const detail = useAsync(() => api.getHistory(id), [id]);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function remove() {
    await api.deleteReminder(id);
    navigate('/history');
    notify('予定履歴を削除しました');
  }

  return (
    <>
      <Header simple />
      <main className="page detail-page history-detail-page">
        {detail.loading ? <LoadingState /> : detail.error ? <ErrorState message={detail.error} retry={detail.reload} /> : detail.data && (
          <>
            <div className="detail-hero">
              <div className="history-detail-heading">
                <span className="eyebrow">SCHEDULE HISTORY</span>
                <span className="history-status">{detail.data.status === 'completed' ? '完了済み' : '時刻経過'}</span>
              </div>
              <h1 className="reminder-content-full">{detail.data.content}</h1>
              <time>{formatTokyoDateTime(detail.data.scheduledAt)}</time>
            </div>
            <section className="detail-section">
              <h2>履歴の状態</h2>
              <dl className="diagnostic-details">
                <div><dt>予定日時</dt><dd>{formatTokyoDateTime(detail.data.scheduledAt)}</dd></div>
                <div><dt>状態</dt><dd>{detail.data.status === 'completed' ? '完了済み' : '予定時刻を経過'}</dd></div>
                {detail.data.completedAt && <div><dt>完了日時</dt><dd>{formatTokyoDateTime(detail.data.completedAt)}</dd></div>}
                <div><dt>自動削除</dt><dd>予定日時または完了日時から30日後、または100件を超えた時点</dd></div>
              </dl>
            </section>
            <div className="detail-actions">
              <button className="secondary-button" onClick={() => navigate('/history')}>履歴一覧へ</button>
              <button className="danger-outline-button" onClick={() => setConfirmDelete(true)}>完全に削除</button>
            </div>
          </>
        )}
      </main>
      {confirmDelete && <ConfirmDialog title="予定履歴を削除" message="この予定履歴を完全に削除しますか？ 元に戻せません。" confirmLabel="削除する" destructive onCancel={() => setConfirmDelete(false)} onConfirm={remove} />}
    </>
  );
}
