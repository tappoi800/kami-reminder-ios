import { describe, expect, it } from 'vitest';
import { validateReminderInput, ValidationError } from '../../src/domain/validation';

describe('reminder validation', () => {
  const now = new Date('2026-07-12T00:00:30.000Z');

  it('trims the content and parses the Tokyo date-time text', () => {
    expect(validateReminderInput({ content: '  予定\n説明  ', scheduledAtText: '2026/7/13 10:00' }, now)).toEqual({
      content: '予定\n説明',
      scheduledAt: '2026-07-13T01:00:00.000Z',
    });
  });

  it('returns per-field errors', () => {
    try {
      validateReminderInput({ content: '   ', scheduledAtText: '2026/7/12 09:00' }, now);
      throw new Error('expected validation error');
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as ValidationError).fields).toMatchObject({ content: expect.any(String), scheduledAtText: expect.any(String) });
    }
  });
});

