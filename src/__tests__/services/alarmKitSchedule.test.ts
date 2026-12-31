/**
 * progress.txt 33-3: 「次に鳴る日時」の計算・AlarmKit/Notifee の振り分け判定の
 * 純粋関数のテスト(曜日の繰り返し・今日の時刻を過ぎている場合・毎日・
 * 端末のローカル時刻)。
 */
import { shouldUseAlarmKit, computeNextAlarmOccurrenceMs } from '../../services/alarmKitSchedule';

describe('shouldUseAlarmKit', () => {
  it('returns true only when AlarmKit is available and authorized', () => {
    expect(shouldUseAlarmKit(true, 'authorized')).toBe(true);
  });

  it.each(['denied', 'notDetermined', 'unsupported'] as const)(
    'returns false when available but %s',
    authState => {
      expect(shouldUseAlarmKit(true, authState)).toBe(false);
    }
  );

  it('returns false when AlarmKit is unavailable even if the state reports authorized', () => {
    expect(shouldUseAlarmKit(false, 'authorized')).toBe(false);
  });
});

describe('computeNextAlarmOccurrenceMs', () => {
  it("returns today's occurrence when every day is selected and the time has not passed yet", () => {
    const now = new Date(2026, 0, 15, 6, 0, 0); // 2026-01-15 06:00 local
    const expected = new Date(2026, 0, 15, 7, 0, 0).getTime();

    expect(computeNextAlarmOccurrenceMs('07:00', [], now.getTime())).toBe(expected);
  });

  it('rolls over to tomorrow when every day is selected and the time has already passed', () => {
    const now = new Date(2026, 0, 15, 8, 0, 0); // past 07:00
    const expected = new Date(2026, 0, 16, 7, 0, 0).getTime();

    expect(computeNextAlarmOccurrenceMs('07:00', [], now.getTime())).toBe(expected);
  });

  it('skips non-matching weekdays and returns the next selected weekday', () => {
    const now = new Date(2026, 0, 15, 8, 0, 0);
    // 3日後の同じ時刻を狙い、その曜日だけを alarmDays に指定する
    const target = new Date(2026, 0, 15 + 3, 7, 0, 0);
    const alarmDays = [target.getDay()];

    expect(computeNextAlarmOccurrenceMs('07:00', alarmDays, now.getTime())).toBe(target.getTime());
  });

  it('rolls over to next week when today matches alarmDays but the time already passed', () => {
    const now = new Date(2026, 0, 15, 8, 0, 0); // past 07:00
    const alarmDays = [now.getDay()]; // only today's weekday
    const expected = new Date(2026, 0, 22, 7, 0, 0).getTime(); // 7 days later

    expect(computeNextAlarmOccurrenceMs('07:00', alarmDays, now.getTime())).toBe(expected);
  });

  it('rolls over across a month/year boundary', () => {
    const now = new Date(2025, 11, 31, 8, 0, 0); // 2025-12-31, past 07:00
    const expected = new Date(2026, 0, 1, 7, 0, 0).getTime();

    expect(computeNextAlarmOccurrenceMs('07:00', [], now.getTime())).toBe(expected);
  });

  it('always returns a time strictly in the future relative to nowMs', () => {
    const samples = [
      new Date(2026, 2, 10, 6, 59, 0).getTime(),
      new Date(2026, 2, 10, 7, 0, 0).getTime(),
      new Date(2026, 2, 10, 7, 1, 0).getTime(),
      new Date(2026, 2, 10, 23, 59, 0).getTime(),
    ];

    for (const nowMs of samples) {
      expect(computeNextAlarmOccurrenceMs('07:00', [], nowMs)).toBeGreaterThan(nowMs);
    }
  });

  it('throws on an invalid alarmTime', () => {
    expect(() => computeNextAlarmOccurrenceMs('invalid', [], Date.now())).toThrow();
    expect(() => computeNextAlarmOccurrenceMs('', [], Date.now())).toThrow();
  });
});
