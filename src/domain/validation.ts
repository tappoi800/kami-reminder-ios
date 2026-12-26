import { parseReminderDateTime } from './dateTimeParser';

export interface ReminderInput {
  content: string;
  scheduledAtText: string;
}

export interface ValidatedReminderInput {
  content: string;
  scheduledAt: string;
}

export class ValidationError extends Error {
  readonly fields: Record<string, string>;

  constructor(fields: Record<string, string>) {
    super('入力内容を確認してください');
    this.name = 'ValidationError';
    this.fields = fields;
  }
}

export function validateReminderInput(input: ReminderInput, now = new Date()): ValidatedReminderInput {
  const fields: Record<string, string> = {};
  const content = typeof input.content === 'string' ? input.content.replace(/\r\n?/g, '\n').trim() : '';
  if (!content) fields.content = '予定内容を入力してください';
  if (content.length > 1101) fields.content = '予定内容は1101文字以内で入力してください';

  let scheduledAt = '';
  const scheduledAtText = typeof input.scheduledAtText === 'string' ? input.scheduledAtText : '';
  if (!scheduledAtText.trim()) {
    fields.scheduledAtText = '予定日時を入力してください';
  } else {
    try {
      scheduledAt = parseReminderDateTime(scheduledAtText, now).scheduledAt;
    } catch (error) {
      fields.scheduledAtText = error instanceof Error ? error.message : '予定日時が正しくありません';
    }
  }
  if (Object.keys(fields).length > 0) throw new ValidationError(fields);
  return { content, scheduledAt };
}

