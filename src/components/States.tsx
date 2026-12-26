export function LoadingState() {
  return <div className="state-panel" role="status"><span className="spinner" />読み込み中...</div>;
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="state-panel error-panel" role="alert">
      <strong>読み込めませんでした</strong>
      <span>{message}</span>
      {retry && <button className="secondary-button" onClick={retry}>再試行</button>}
    </div>
  );
}

export function EmptyState({ children }: { children: string }) {
  return <div className="state-panel empty-panel">{children}</div>;
}

