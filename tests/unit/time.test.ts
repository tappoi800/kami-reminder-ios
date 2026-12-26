import { describe, expect, it } from 'vitest';
import {
  calendarDayDifference,
  formatTokyoDateTime,
  formatTokyoListDateTime,
  isFutureMinute,
  tokyoLocalToUtc,
  toTokyoInput,
} from '../../src/domain/time';

describe('Tokyo time utilities', () => {
  it('converts Tokyo local minute to UTC and back', () => {
    const utc = tokyoLocalToUtc('2026-07-20', '15:30');
    expect(utc).toBe('2026-07-20T06:30:00.000Z');
    expect(toTokyoInput(utc)).toEqual({ date: '2026-07-20', time: '15:30' });
  });

  it('rejects impossible calendar dates', () => {
    expect(() => tokyoLocalToUtc('2026-02-30', '10:00')).toThrow('存在しない日付です');
  });

  it('uses Tokyo calendar days instead of elapsed hours', () => {
    expect(calendarDayDifference('2026-07-12T14:30:00.000Z', '2026-07-16T00:00:00.000Z')).toBe(4);
  });

  it('rejects current minute and accepts the next minute', () => {
    const now = new Date('2026-07-12T03:34:40.000Z');
    expect(isFutureMinute('2026-07-12T03:34:00.000Z', now)).toBe(false);
    expect(isFutureMinute('2026-07-12T03:35:00.000Z', now)).toBe(true);
  });

  it('formats dates in Japanese Tokyo time', () => {
    expect(formatTokyoDateTime('2026-07-20T06:00:00.000Z')).toBe('7月20日（月） 15:00');
  });

  it('omits the list year only when it matches the current Tokyo year', () => {
    const now = new Date('2026-12-31T15:30:00.000Z'); // 2027-01-01 JST
    expect(formatTokyoListDateTime('2027-07-20T06:00:00.000Z', now)).toBe('7月20日 15:00');
    expect(formatTokyoListDateTime('2026-07-20T06:00:00.000Z', now)).toBe('2026年7月20日 15:00');
  });
});

