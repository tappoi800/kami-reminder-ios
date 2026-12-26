import { useState } from 'react';
import { Modal } from './Modal';

interface Props {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDialog({ title, message, confirmLabel, destructive, onCancel, onConfirm }: Props) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm() {
    if (working) return;
    setWorking(true);
    setError(null);
    try {
      await onConfirm();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '操作に失敗しました');
      setWorking(false);
    }
  }
  return (
    <Modal title={title} labelledBy="confirm-title">
      <p>{message}</p>
      {error && <div className="inline-alert" role="alert">{error}</div>}
      <div className="modal-actions">
        <button className="secondary-button" onClick={onCancel} disabled={working}>キャンセル</button>
        <button className={destructive ? 'danger-button' : 'primary-button'} onClick={() => void confirm()} disabled={working}>
          {working ? '処理中...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

