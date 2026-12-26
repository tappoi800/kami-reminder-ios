import { useState } from 'react';
import { api, notifications } from '../api';
import { Header } from '../components/Header';
import { ReminderCard } from '../components/ReminderCard';
import { ReminderFormModal } from '../components/ReminderFormModal';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAsync } from '../hooks/useAsync';
import type { ReminderInput } from '../domain/validation';

export function HomePage({ notify }: { notify: (message: string) => void }) {
  const [adding, setAdding] = useState(false);
  const reminders = useAsync(() => api.listReminders(), []);
  async function add(input: ReminderInput) {
    await api.createReminder(input);
    setAdding(false);
    await reminders.reload();
    notify('予定を追加しました');
    await notifications.askOnce().catch(() => undefined);
  }
  return (
    <>
      <Header activeView="upcoming" />
      <main className="page home-page">
        <div className="page-heading"><div><span className="eyebrow">ALL REMINDERS</span><h1>予定一覧</h1><p>これからの予定を日時順に表示します。</p></div></div>
        {reminders.loading ? <LoadingState /> : reminders.error ? <ErrorState message={reminders.error} retry={reminders.reload} /> :
          reminders.data?.length ? <div className="card-list">{reminders.data.map((item) => <ReminderCard key={item.id} reminder={item} />)}</div> :
          <EmptyState>これからの予定はありません</EmptyState>}
      </main>
      <button className="floating-add" aria-label="予定を追加" onClick={() => setAdding(true)}>＋</button>
      {adding && <ReminderFormModal onCancel={() => setAdding(false)} onSave={add} />}
    </>
  );
}
