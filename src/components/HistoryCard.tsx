import type { ReminderHistoryEntry } from '../domain/types';
import { formatTokyoListDateTime } from '../domain/time';
import { navigate } from '../router';

export function HistoryCard({ history }: { history: ReminderHistoryEntry }) {
  return (
    <button className="reminder-card history-card" onClick={() => navigate(`/history/${encodeURIComponent(history.id)}`)}>
      <div className="history-card-meta">
        <span className="reminder-date">{formatTokyoListDateTime(history.scheduledAt)}</span>
        <span className="history-status">{history.status === 'completed' ? '完了済み' : '時刻経過'}</span>
      </div>
      <strong className="reminder-content">{history.content}</strong>
    </button>
  );
}
