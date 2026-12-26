import { describe, expect, it } from 'vitest';
import { isExpired, notificationExpiry } from '../../src/domain/retry';
import type { NotificationSchedule } from '../../src/domain/types';

function schedule(id: string, time: string): NotificationSchedule {
  return {
    id,
    reminderId: 'r1',
    scheduledAt: time,
    kind: 'minutes_30',
    status: 'pending',
    attemptCount: 0,
    nextAttemptAt: time,
    sentAt: null,
    lastError: null,
    createdAt: time,
    updatedAt: time,
  };
}

describe('notification retry policy', () => {
  it('treats an unsent notification as stale at the next notification time', () => {
    const first = schedule('n1', '2026-07-12T01:00:00.000Z');
    const next = schedule('n2', '2026-07-12T01:20:00.000Z');
    expect(notificationExpiry(first, [first, next]).toISOString()).toBe(next.scheduledAt);
    expect(isExpired(first, [first, next], new Date(next.scheduledAt))).toBe(true);
  });

  it('treats a final unsent notification as stale after 30 minutes', () => {
    const final = schedule('n1', '2026-07-12T01:00:00.000Z');
    expect(notificationExpiry(final, [final]).toISOString()).toBe('2026-07-12T01:30:00.000Z');
  });
});
