import { describe, expect, it } from 'vitest';
import { generateNotificationSchedules, isTimeSensitive } from '../../src/domain/notificationSchedule';
import { tokyoLocalToUtc, toTokyoInput } from '../../src/domain/time';

let id = 0;
const nextId = () => `id-${++id}`;

function generated(registerDate: string, registerTime: string, eventDate: string, eventTime: string) {
  id = 0;
  return generateNotificationSchedules(
    'reminder',
    tokyoLocalToUtc(eventDate, eventTime),
    new Date(tokyoLocalToUtc(registerDate, registerTime)),
    nextId,
  );
}

function localTimes(items: ReturnType<typeof generated>): string[] {
  return items.map((item) => {
    const local = toTokyoInput(item.scheduledAt);
    return `${local.date} ${local.time}`;
  });
}

describe('notification schedule generation', () => {
  it.each([
    ['0日', '2026-07-12', []],
    ['1日', '2026-07-13', []],
    ['3日', '2026-07-15', []],
    ['4日', '2026-07-16', ['day_1']],
    ['6日', '2026-07-18', ['day_1']],
    ['7日', '2026-07-19', ['day_3', 'day_2', 'day_1']],
    ['20日', '2026-08-01', ['day_3', 'day_2', 'day_1']],
    ['21日', '2026-08-02', ['day_7', 'day_3', 'day_2', 'day_1']],
  ])('%sの暦日差で日前通知を生成する', (_label, eventDate, dayKinds) => {
    const items = generated('2026-07-12', '23:30', eventDate, '15:00');
    expect(items.filter((item) => item.kind.startsWith('day_')).map((item) => item.kind)).toEqual(dayKinds);
  });

  it('excludes a day candidate that was already past at registration', () => {
    const items = generated('2026-07-12', '10:00', '2026-07-16', '15:00');
    expect(items.some((item) => item.kind === 'day_1')).toBe(true);
    const lateItems = generated('2026-07-15', '10:00', '2026-07-19', '15:00');
    expect(lateItems.some((item) => item.kind === 'day_1')).toBe(true);
    expect(lateItems.every((item) => new Date(item.scheduledAt) > new Date(tokyoLocalToUtc('2026-07-15', '10:00')))).toBe(true);
  });

  it('generates the normal same-day schedule in minute precision', () => {
    const items = generated('2026-07-11', '12:34', '2026-07-12', '15:00');
    expect(localTimes(items).slice(-8)).toEqual([
      '2026-07-12 06:00',
      '2026-07-12 12:00',
      '2026-07-12 13:00',
      '2026-07-12 14:00',
      '2026-07-12 14:30',
      '2026-07-12 14:50',
      '2026-07-12 14:55',
      '2026-07-12 15:00',
    ]);
    expect(items.every((item) => item.scheduledAt.endsWith(':00.000Z'))).toBe(true);
  });

  it('handles 9:00 boundary and consolidates duplicate 6:00 notification', () => {
    const items = generated('2026-07-11', '12:00', '2026-07-12', '09:00');
    expect(localTimes(items)).toEqual([
      '2026-07-12 06:00',
      '2026-07-12 07:00',
      '2026-07-12 08:00',
      '2026-07-12 08:30',
      '2026-07-12 08:50',
      '2026-07-12 08:55',
      '2026-07-12 09:00',
    ]);
    expect(items[0].kind).toBe('hours_3');
  });

  it('matches the specified 8:00 early schedule', () => {
    const items = generated('2026-07-11', '12:00', '2026-07-12', '08:00');
    expect(localTimes(items)).toEqual([
      '2026-07-12 06:00',
      '2026-07-12 07:00',
      '2026-07-12 07:30',
      '2026-07-12 07:50',
      '2026-07-12 07:55',
      '2026-07-12 08:00',
    ]);
    expect(items[0].kind).toBe('hours_2');
  });

  it('matches the specified 6:30 early schedule', () => {
    expect(localTimes(generated('2026-07-11', '12:00', '2026-07-12', '06:30'))).toEqual([
      '2026-07-12 05:30',
      '2026-07-12 06:00',
      '2026-07-12 06:20',
      '2026-07-12 06:25',
      '2026-07-12 06:30',
    ]);
  });

  it('matches the specified 5:30 early schedule', () => {
    expect(localTimes(generated('2026-07-11', '12:00', '2026-07-12', '05:30'))).toEqual([
      '2026-07-12 04:30',
      '2026-07-12 05:00',
      '2026-07-12 05:20',
      '2026-07-12 05:25',
      '2026-07-12 05:30',
    ]);
  });

  it('always creates an at-time notification for a future reminder', () => {
    const items = generated('2026-07-12', '14:59', '2026-07-12', '15:00');
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('at_time');
  });
});


describe('time sensitive notifications', () => {
  it.each([
    ['午後の予定', '2026-07-01', '15:00', ['06:00', '12:00', '14:30']],
    ['午前の予定', '2026-07-01', '10:00', ['06:00', '07:00', '09:30']],
    ['早朝の予定', '2026-07-01', '08:00', ['06:00', '07:30']],
    ['当日に登録', '2026-07-20', '18:00', ['16:00', '17:30']],
  ])('%s', (_name, registerDate, eventTime, expected) => {
    const items = generated(registerDate, '15:00', '2026-07-20', eventTime);
    const reminderAt = tokyoLocalToUtc('2026-07-20', eventTime);
    const sensitive = items.filter((item) => isTimeSensitive(item, items, reminderAt));
    expect(localTimes(sensitive)).toEqual(expected.map((time) => `2026-07-20 ${time}`));
  });
});
