import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api';
import { parseReminderDateTime, toDateTimeTextInput } from '../domain/dateTimeParser';
import type { Reminder } from '../domain/types';
import type { ReminderInput } from '../domain/validation';
import { Modal } from './Modal';

interface Props {
  reminder?: Reminder;
  onCancel: () => void;
  onSave: (input: ReminderInput) => Promise<void>;
}

function initialValue(reminder?: Reminder): ReminderInput {
  return {
    content: reminder?.content ?? '',
    scheduledAtText: reminder ? toDateTimeTextInput(reminder.scheduledAt) : '',
  };
}

export function ReminderFormModal({ reminder, onCancel, onSave }: Props) {
  const [value, setValue] = useState(() => initialValue(reminder));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const nowRef = useRef(new Date());
  const interpretation = useMemo(() => {
    if (!value.scheduledAtText.trim()) return null;
    try {
      return parseReminderDateTime(value.scheduledAtText, nowRef.current).interpretation;
    } catch {
      return null;
    }
  }, [value.scheduledAtText]);
  useEffect(() => contentRef.current?.focus(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      await onSave(value);
    } catch (caught) {
      if (caught instanceof ApiError) setErrors(caught.fields);
      setError(caught instanceof Error ? caught.message : '保存できませんでした');
      setSaving(false);
    }
  }

  const update = (field: keyof ReminderInput, text: string) => setValue((current) => ({ ...current, [field]: text }));
  return (
    <Modal title={reminder ? '予定を編集' : '予定を追加'} labelledBy="reminder-form-title">
      <form className="reminder-form" onSubmit={submit} noValidate>
        {error && <div className="inline-alert" role="alert">{error}</div>}
        <label>予定内容<span className="required">必須</span>
          <textarea ref={contentRef} value={value.content} onChange={(event) => update('content', event.target.value)} maxLength={1101} rows={4} aria-invalid={Boolean(errors.content)} />
          {errors.content && <small className="field-error">{errors.content}</small>}
        </label>
        <label>予定日時<span className="required">必須</span>
          <input
            type="text"
            value={value.scheduledAtText}
            onChange={(event) => update('scheduledAtText', event.target.value)}
            placeholder=""
            autoComplete="off"
            aria-invalid={Boolean(errors.scheduledAtText)}
            aria-describedby="scheduled-at-help"
          />
          {errors.scheduledAtText && <small className="field-error">{errors.scheduledAtText}</small>}
          {interpretation && <small id="scheduled-at-help" className="interpretation">解釈結果: {interpretation}</small>}
          {!interpretation && <small id="scheduled-at-help" className="input-help">例: 2026/8/23 15:10、明日、金曜 15:10</small>}
        </label>
        <div className="modal-actions">
          <button type="button" className="secondary-button" onClick={onCancel} disabled={saving}>キャンセル</button>
          <button type="submit" className="primary-button" disabled={saving}>{saving ? '保存中...' : reminder ? '変更を保存' : '予定を追加'}</button>
        </div>
      </form>
    </Modal>
  );
}

