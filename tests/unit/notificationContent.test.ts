import { describe, expect, it } from 'vitest';
import { buildNotificationContent } from '../../src/domain/notificationContent';

const reminder = (content: string) => ({
  id: 'r1', content, scheduledAt: '2026-07-13T06:10:00.000Z',
  createdAt: '2026-07-12T00:00:00.000Z', updatedAt: '2026-07-12T00:00:00.000Z',
});

describe('notification content', () => {
  it('puts the first line in the title and the reason with Tokyo time before the other lines', () => {
    expect(buildNotificationContent(reminder('通院\r\n\n  診察券を  持つ'), 'minutes_30')).toEqual({
      title: '通院',
      body: '予定まであと30分です。（7月13日 15:10）\n診察券を 持つ',
    });
  });

  it('has only the reason in the body of a one-line reminder', () => {
    expect(buildNotificationContent(reminder('テスト'), 'at_time')).toEqual({
      title: 'テスト',
      body: '予定時刻になりました。（7月13日 15:10）',
    });
  });
});
