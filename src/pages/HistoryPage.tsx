import { api } from '../api';
import { Header } from '../components/Header';
import { HistoryCard } from '../components/HistoryCard';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAsync } from '../hooks/useAsync';

export function HistoryPage() {
  const history = useAsync(() => api.listHistory(), []);
  return (
    <>
      <Header activeView="history" />
      <main className="page history-page">
        <div className="page-heading"><div><span className="eyebrow">PAST SCHEDULES</span><h1>予定履歴</h1><p>過去30日・最大100件を、予定日時が新しい順に表示します。</p></div></div>
        {history.loading ? <LoadingState /> : history.error ? <ErrorState message={history.error} retry={history.reload} /> :
          history.data?.length ? <div className="card-list">{history.data.map((item) => <HistoryCard key={item.id} history={item} />)}</div> :
          <EmptyState>表示できる予定履歴はありません</EmptyState>}
      </main>
    </>
  );
}
