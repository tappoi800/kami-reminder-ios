import { describe, expect, it } from 'vitest';
import { buildNotificationContent } from '../../src/domain/notificationContent';

describe('notification content', () => {
  it('uses an empty title, preserves content lines, and appends the reason with Tokyo time', () => {
    expect(buildNotificationContent({
      id: 'reminder / 1',
      content: '通院\n  診察券を持つ',
      scheduledAt: '2026-07-13T06:10:00.000Z',
      createdAt: '2026-07-12T00:00:00.000Z',
      updatedAt: '2026-07-12T00:00:00.000Z',
    }, 'minutes_30', 'schedule-1', '2026-07-13T05:40:00.000Z')).toEqual({
      title: '',
      body: '通院\n診察券を持つ\n\n予定まであと30分です。（7月13日 15:10）',
      data: {
        url: '/notification/reminder%20%2F%201',
        reminderId: 'reminder / 1',
        notificationScheduleId: 'schedule-1',
        scheduledAt: '2026-07-13T05:40:00.000Z',
        reminderScheduledAt: '2026-07-13T06:10:00.000Z',
      },
    });
  });

  it('never includes the iOS source label in the payload', () => {
    const payload = buildNotificationContent({
      id: 'r1', content: 'テスト', scheduledAt: '2026-07-13T06:10:00.000Z',
      createdAt: '2026-07-12T00:00:00.000Z', updatedAt: '2026-07-12T00:00:00.000Z',
    }, 'at_time', 'n1', '2026-07-13T06:10:00.000Z');
    expect(payload.title).toBe('');
    expect(payload.body).toBe('テスト\n\n予定時刻になりました。（7月13日 15:10）');
    expect(JSON.stringify(payload)).not.toContain('from 神リマインダー');
  });
});
