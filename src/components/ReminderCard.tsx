import type { Reminder } from '../domain/types';
import { formatTokyoListDateTime } from '../domain/time';
import { navigate } from '../router';

export function ReminderCard({ reminder }: { reminder: Reminder }) {
  return (
    <button className="reminder-card" onClick={() => navigate(`/reminders/${encodeURIComponent(reminder.id)}`)}>
      <span className="reminder-date">{formatTokyoListDateTime(reminder.scheduledAt)}</span>
      <strong className="reminder-content">{reminder.content}</strong>
    </button>
  );
}

