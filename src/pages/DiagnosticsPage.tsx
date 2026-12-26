import { useState } from 'react';
import { notifications } from '../api';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Header } from '../components/Header';
import { ErrorState, LoadingState } from '../components/States';
import { formatTokyoDateTime } from '../domain/time';
import { useAsync } from '../hooks/useAsync';

const permissionLabels = { granted: '許可済み', denied: '拒否', notDetermined: '未設定' };

export function DiagnosticsPage({ notify }: { notify: (message: string) => void }) {
  const status = useAsync(() => notifications.status(), []);
  const [working, setWorking] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function act(action: () => Promise<string>) {
    setWorking(true);
    setActionError(null);
    try {
      const message = await action();
      status.setData(await notifications.status());
      notify(message);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : '操作に失敗しました');
    } finally {
      setWorking(false);
    }
  }

  const enable = () => act(async () => {
    if (!await notifications.enable()) throw new Error('通知が許可されていません。「iPhoneの設定を開く」から許可してください。');
    return '通知を有効にしました';
  });
  const sendTest = () => act(async () => {
    await notifications.sendTest();
    return 'テスト通知を5秒後に送ります';
  });
  async function disable() {
    await notifications.disable();
    status.setData(await notifications.status());
    setConfirmDisable(false);
    notify('通知を無効にしました');
  }

  const data = status.data;
  return (
    <>
      <Header simple />
      <main className="page diagnostics-page">
        <div className="page-heading"><div><span className="eyebrow">NOTIFICATIONS</span><h1>通知設定・診断</h1><p>通知が届く状態か確認できます。</p></div></div>
        {status.loading ? <LoadingState /> : status.error ? <ErrorState message={status.error} retry={status.reload} /> : data && (
          <>
            {actionError && <div className="inline-alert" role="alert">{actionError}</div>}
            {data.problem && <div className="inline-alert" role="alert">通知を予約できませんでした: {data.problem}</div>}
            <section className="diagnostic-grid">
              <Status label="iPhoneの通知許可" value={permissionLabels[data.permission]} good={data.permission === 'granted'} />
              <Status label="このアプリの通知" value={data.active ? '有効' : '無効'} good={data.active} />
              <Status label="予約済みの通知" value={`${data.reserved}件`} good={data.active} />
              <Status label="ショートカットでの補充" value={data.shortcutRefilledAt ? formatTokyoDateTime(data.shortcutRefilledAt, false) : 'まだありません'} good={Boolean(data.shortcutRefilledAt)} />
            </section>
            <section className="detail-section diagnostic-actions">
              <h2>通知の操作</h2>
              {!data.active && <button className="primary-button" onClick={() => void enable()} disabled={working}>通知を有効化</button>}
              <button className="secondary-button" onClick={() => void sendTest()} disabled={working || !data.active}>テスト通知を送信</button>
              <button className="secondary-button" onClick={() => void notifications.openSettings()}>iPhoneの設定を開く</button>
              {data.active && <button className="danger-outline-button" onClick={() => setConfirmDisable(true)} disabled={working}>通知を無効化</button>}
            </section>
            <section className="detail-section">
              <h2>通知の予約について</h2>
              <p className="muted">iOSが予約できる通知は1つのアプリにつき64件までです。各予定の「予定時刻」の通知を優先し、残りは近い順に予約します。入りきらない通知は、アプリを開いたときや、「ショートカット」アプリで「通知を補充」を実行したときに補充します。補充が必要になる前に、お知らせも届きます。</p>
            </section>
          </>
        )}
      </main>
      {confirmDisable && <ConfirmDialog title="通知を無効化" message="すべての予定の通知を止めます。予定は消えません。よろしいですか？" confirmLabel="無効にする" destructive onCancel={() => setConfirmDisable(false)} onConfirm={disable} />}
    </>
  );
}

function Status({ label, value, good }: { label: string; value: string; good: boolean }) {
  return <div className="status-card"><span>{label}</span><strong><i className={good ? 'status-dot good' : 'status-dot'} />{value}</strong></div>;
}
