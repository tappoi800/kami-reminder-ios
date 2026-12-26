import { describe, expect, it } from 'vitest';
import { buildNotificationContent } from '../../src/domain/notificationContent';

const reminder = (content: string) => ({
  id: 'r1', content, scheduledAt: '2026-07-13T06:10:00.000Z',
  createdAt: '2026-07-12T00:00:00.000Z', updatedAt: '2026-07-12T00:00:00.000Z',
});

describe('notification content', () => {
  it('puts the time left and the Tokyo date in the title, the reminder as written in the body', () => {
    expect(buildNotificationContent(reminder('通院\n\n診察券を持つ'), 'minutes_30')).toEqual({
      title: 'あと30分（7月13日 15:10）',
      body: '通院\n\n診察券を持つ',
    });
  });

  it.each([
    ['day_7', 'あと7日'], ['day_1', '予定は明日です'], ['same_day_6', '本日の予定です'], ['at_time', '予定時刻です'],
  ] as const)('names %s', (kind, label) => {
    expect(buildNotificationContent(reminder('通院'), kind).title).toBe(`${label}（7月13日 15:10）`);
  });
});
