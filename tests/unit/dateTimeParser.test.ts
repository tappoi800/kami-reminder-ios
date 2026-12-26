import { describe, expect, it } from 'vitest';
import { DateTimeParseError, normalizeDateTimeInput, parseReminderDateTime } from '../../src/domain/dateTimeParser';

const sundayNoon = new Date('2026-07-12T03:00:30.000Z'); // 2026-07-12 (Sun) 12:00 JST

function parse(value: string, now = sundayNoon) {
  return parseReminderDateTime(value, now).scheduledAt;
}

describe('reminder date-time parser', () => {
  it('normalizes leading, trailing, full-width, and repeated whitespace', () => {
    expect(normalizeDateTimeInput('　明日\t  15:10　')).toBe('明日 15:10');
    expect(parse('　明日\t  15:10　')).toBe('2026-07-13T06:10:00.000Z');
  });

  it('parses absolute dates and defaults date-only values to 09:00', () => {
    expect(parse('2026/8/23 15:10')).toBe('2026-08-23T06:10:00.000Z');
    expect(parse('2026/8/23')).toBe('2026-08-23T00:00:00.000Z');
    expect(parse('8/23 15:10')).toBe('2026-08-23T06:10:00.000Z');
    expect(parse('8/23')).toBe('2026-08-23T00:00:00.000Z');
  });

  it('parses Japanese year-month-day dates with optional spacing and default time', () => {
    expect(parse('2026年8月23日15:10')).toBe('2026-08-23T06:10:00.000Z');
    expect(parse('2026 年 8 月 23 日')).toBe('2026-08-23T00:00:00.000Z');
    expect(parse('8月23日15:10')).toBe('2026-08-23T06:10:00.000Z');
    expect(parse('8 月 23 日')).toBe('2026-08-23T00:00:00.000Z');
    expect(() => parse('2026年2月29日')).toThrow('存在しない日付');
  });

  it('takes the next occurrence when the year is omitted', () => {
    expect(parse('1/1 09:00')).toBe('2027-01-01T00:00:00.000Z');
    expect(parse('1月1日')).toBe('2027-01-01T00:00:00.000Z');
    expect(parse('7/12 12:01')).toBe('2026-07-12T03:01:00.000Z');
    expect(parse('7/12 12:00')).toBe('2027-07-12T03:00:00.000Z');
    expect(parse('2月末')).toBe('2027-02-28T00:00:00.000Z');
    expect(parse('2/29', new Date('2027-12-01T03:00:00.000Z'))).toBe('2028-02-29T00:00:00.000Z');
    expect(() => parse('2/29')).toThrow('存在しない日付');
    expect(() => parse('2026/1/1')).toThrow('現在より後');
    expect(() => parse('今年1月1日')).toThrow('現在より後');
  });

  it('combines every way to write the date with every way to write the time', () => {
    const dates = [
      '2027/1/3', '2027-01-03', '2027.1.3', '2027年1月3日', '2027年1/3', '来年1/3', '来年1月3日', '来年の1月の3日',
      '1/3', '1月3日', '1/3(日)', '1月3日 日曜日', '２０２７／１／３',
    ];
    const times: [string, string][] = [
      ['15:10', '06:10'], ['15時10分', '06:10'], ['午後3時10分', '06:10'], ['午後3:10', '06:10'], ['１５：１０', '06:10'],
      ['15時', '06:00'], ['15時半', '06:30'], ['午前9時', '00:00'], ['正午', '03:00'], ['午後0時', '03:00'],
    ];
    for (const date of dates) {
      expect(parse(date), date).toBe('2027-01-03T00:00:00.000Z');
      for (const [time, utc] of times) {
        for (const separator of [' ', '　 ', 'の', ' の ']) {
          expect(parse(date + separator + time), date + separator + time).toBe(`2027-01-03T${utc}:00.000Z`);
        }
      }
    }
  });

  it('lets a relative date take any time', () => {
    expect(parse('明日15時')).toBe('2026-07-13T06:00:00.000Z');
    expect(parse('あした15時半')).toBe('2026-07-13T06:30:00.000Z');
    expect(parse('あさって')).toBe('2026-07-14T00:00:00.000Z');
    expect(parse('しあさっての正午')).toBe('2026-07-15T03:00:00.000Z');
    expect(parse('3日後 15時半')).toBe('2026-07-15T06:30:00.000Z');
    expect(parse('来週の金曜 午後3時')).toBe('2026-07-24T06:00:00.000Z');
    expect(parse('金曜の15時10分')).toBe('2026-07-17T06:10:00.000Z');
    expect(parse('再来月末15時')).toBe('2026-09-30T06:00:00.000Z');
    expect(parse('2ヶ月後の15時')).toBe('2026-09-12T06:00:00.000Z');
    expect(parse('2か月後')).toBe('2026-09-12T00:00:00.000Z');
    expect(parse('3時間半後')).toBe('2026-07-12T06:30:00.000Z');
    expect(() => parse('1ヶ月後', new Date('2027-01-31T03:00:00.000Z'))).toThrow('存在しない日付');
  });

  it('ignores spaces unless they separate two numbers', () => {
    for (const input of ['2027年1/3の15時', ' 2027 年 1 / 3 の 15 時 ', '2027年1/3 15 : 00']) {
      expect(parse(input), input).toBe('2027-01-03T06:00:00.000Z');
    }
    expect(parse('1月3日15:10')).toBe(parse('1月3日 15:10'));
    for (const input of ['1/315:10', '2027/1/315:10', '1 5時', '15:1 0', '1 0日']) {
      expect(() => parse(input), input).toThrow('対応していない形式');
    }
  });

  it('rejects text that leaves a slot open or fills it twice', () => {
    expect(() => parse('来年20日')).toThrow('何月か');
    for (const input of ['来月', '来月15時', '2027年', '1月', '来月の金曜']) expect(() => parse(input), input).toThrow('何日か');
    for (const input of ['2027年 2027/1/3', '15時 16時', '明日 明後日']) expect(() => parse(input), input).toThrow('2回');
    for (const input of ['来年の明日', '来年の来月3日', '明日 1/3']) expect(() => parse(input), input).toThrow('2通り');
    expect(() => parse('明日30分後')).toThrow('単独');
    expect(() => parse('2027/1/3(月)')).toThrow('曜日が合っていません');
  });

  it('rejects 12 with 午前 or 午後, which people read in two ways', () => {
    expect(() => parse('午後12時')).toThrow('正午');
    expect(() => parse('午前12:30')).toThrow('正午');
  });

  it('uses today for a future time and tomorrow for an elapsed time', () => {
    expect(parse('15:10')).toBe('2026-07-12T06:10:00.000Z');
    expect(parse('11:59')).toBe('2026-07-13T02:59:00.000Z');
  });

  it('parses relative days with the default time', () => {
    expect(parse('明日')).toBe('2026-07-13T00:00:00.000Z');
    expect(parse('明後日 15:10')).toBe('2026-07-14T06:10:00.000Z');
    expect(parse('明明後日')).toBe('2026-07-15T00:00:00.000Z');
  });

  it('accepts no, half-width, and full-width spaces plus the optional の separator', () => {
    for (const input of ['明日15:10', '明日 15:10', '明日　15:10', '明日の15:10', '明日 の 15:10']) {
      expect(parse(input)).toBe('2026-07-13T06:10:00.000Z');
    }
    expect(parse('明後日の15:10')).toBe('2026-07-14T06:10:00.000Z');
    expect(parse('来週金曜15:10')).toBe('2026-07-24T06:10:00.000Z');
    expect(parse('来週金曜の15:10')).toBe('2026-07-24T06:10:00.000Z');
    expect(parse('来月　23日　15:10')).toBe('2026-08-23T06:10:00.000Z');
  });

  it('parses today and rejects an elapsed default time', () => {
    expect(parse('今日15:10')).toBe('2026-07-12T06:10:00.000Z');
    expect(() => parse('今日')).toThrow('現在より後');
  });

  it('parses Japanese clock notation with the existing time-only rollover rule', () => {
    expect(parse('15時')).toBe('2026-07-12T06:00:00.000Z');
    expect(parse('15時10分')).toBe('2026-07-12T06:10:00.000Z');
    expect(parse('11時')).toBe('2026-07-13T02:00:00.000Z');
  });

  it('adds positive minute and hour durations after flooring the current seconds', () => {
    expect(parse('8分後')).toBe('2026-07-12T03:08:00.000Z');
    expect(parse('3時間後')).toBe('2026-07-12T06:00:00.000Z');
    expect(parse('1時間30分後')).toBe('2026-07-12T04:30:00.000Z');
    expect(parse('90分後')).toBe('2026-07-12T04:30:00.000Z');
  });

  it('parses positive calendar-day and week offsets', () => {
    expect(parse('5日後')).toBe('2026-07-17T00:00:00.000Z');
    expect(parse('5 日後 15:10')).toBe('2026-07-17T06:10:00.000Z');
    expect(parse('2週間後')).toBe('2026-07-26T00:00:00.000Z');
    expect(parse('2 週間後の15:10')).toBe('2026-07-26T06:10:00.000Z');
  });

  it('resolves a day-only value to this month or exactly the next month', () => {
    expect(parse('23日')).toBe('2026-07-23T00:00:00.000Z');
    expect(parse('23日15:10')).toBe('2026-07-23T06:10:00.000Z');
    expect(parse('10日')).toBe('2026-08-10T00:00:00.000Z');
    expect(parse('12日15:10')).toBe('2026-07-12T06:10:00.000Z');
    expect(parse('12日11:00')).toBe('2026-08-12T02:00:00.000Z');
    expect(() => parse('31日', new Date('2026-04-01T03:00:00.000Z'))).toThrow('存在しない日付');
    expect(() => parse('31日', new Date('2026-01-31T03:00:00.000Z'))).toThrow('存在しない日付');
  });

  it('parses explicit current, next, and following month dates without rollover', () => {
    expect(parse('今月23日')).toBe('2026-07-23T00:00:00.000Z');
    expect(parse('今月23日15:10')).toBe('2026-07-23T06:10:00.000Z');
    expect(parse('来月23日')).toBe('2026-08-23T00:00:00.000Z');
    expect(parse('来月23日15:10')).toBe('2026-08-23T06:10:00.000Z');
    expect(parse('再来月23日')).toBe('2026-09-23T00:00:00.000Z');
    expect(parse('再来月23日15:10')).toBe('2026-09-23T06:10:00.000Z');
    expect(parse('来月23日', new Date('2026-12-15T03:00:00.000Z'))).toBe('2027-01-23T00:00:00.000Z');
    expect(() => parse('今月1日')).toThrow('現在より後');
    expect(() => parse('来月31日', new Date('2026-01-01T03:00:00.000Z'))).toThrow('存在しない日付');
  });

  it('parses current and next month-end dates', () => {
    expect(parse('今月末')).toBe('2026-07-31T00:00:00.000Z');
    expect(parse('今月末15:10')).toBe('2026-07-31T06:10:00.000Z');
    expect(parse('来月末')).toBe('2026-08-31T00:00:00.000Z');
    expect(parse('来月末の15:10')).toBe('2026-08-31T06:10:00.000Z');
  });

  it('treats Sunday as the start of explicit weeks', () => {
    expect(parse('今週金曜 15:10')).toBe('2026-07-17T06:10:00.000Z');
    expect(parse('来週日曜日')).toBe('2026-07-19T00:00:00.000Z');
    expect(parse('来週　金曜')).toBe('2026-07-24T00:00:00.000Z');
    expect(() => parse('今週日曜')).toThrow('現在より後');
  });

  it('parses the following week after next using a Sunday-start week', () => {
    expect(parse('再来週金曜15:10')).toBe('2026-07-31T06:10:00.000Z');
    expect(parse('再来週金曜日15:10')).toBe('2026-07-31T06:10:00.000Z');
    expect(parse('再来週金曜')).toBe('2026-07-31T00:00:00.000Z');
    expect(parse('再来週金曜', new Date('2026-07-18T03:00:00.000Z'))).toBe('2026-07-31T00:00:00.000Z');
  });

  it('selects the next weekday occurrence, including same-day time handling', () => {
    const fridayNoon = new Date('2026-07-17T03:00:00.000Z');
    expect(parse('金曜 15:10', fridayNoon)).toBe('2026-07-17T06:10:00.000Z');
    expect(parse('金曜 11:00', fridayNoon)).toBe('2026-07-24T02:00:00.000Z');
    const saturdayNoon = new Date('2026-07-18T03:00:00.000Z');
    expect(parse('金曜', saturdayNoon)).toBe('2026-07-24T00:00:00.000Z');
  });

  it('treats 次の weekday as the existing weekday-only rule', () => {
    expect(parse('次の金曜15:10')).toBe('2026-07-17T06:10:00.000Z');
    expect(parse('次の金曜日15:10')).toBe('2026-07-17T06:10:00.000Z');
    expect(parse('次の金曜')).toBe('2026-07-17T00:00:00.000Z');
    const fridayNoon = new Date('2026-07-17T03:00:00.000Z');
    expect(parse('次の金曜15:10', fridayNoon)).toBe('2026-07-17T06:10:00.000Z');
    expect(parse('次の金曜11:00', fridayNoon)).toBe('2026-07-24T02:00:00.000Z');
  });

  it('handles year boundaries and leap days using Tokyo calendar arithmetic', () => {
    expect(parse('明日', new Date('2026-12-31T05:00:00.000Z'))).toBe('2027-01-01T00:00:00.000Z');
    expect(parse('2028/2/29')).toBe('2028-02-29T00:00:00.000Z');
    expect(() => parse('2027/2/29')).toThrow('存在しない日付');
  });

  it.each([
    '来月', '2026/13/1', '来週', '今夜', '明日の朝', '1210', '15:10:00', '1/20/2027', '(金)15:10', '末', '明日の', 'の明日', '24:00', '明日 9:5',
    '0日後', '-1日後', '1.5日後', '0分後', '-3時間後', '1.5時間後', '1時間0分後',
    '15時60分', '明日15:10ごろ',
  ])(
    'rejects invalid or unsupported input: %s',
    (input) => expect(() => parse(input)).toThrow(DateTimeParseError),
  );
});
