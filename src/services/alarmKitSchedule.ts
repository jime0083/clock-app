/**
 * Pure helpers for "iOS で鳴らし方を振り分ける" (requirements.md 3-1,
 * progress.txt 33-3).
 *
 * Kept dependency-free (no Platform / native module imports) so they can be
 * unit-tested without mocking the AlarmKit bridge, and reused from
 * alarmService.ts for the actual scheduling decision.
 */
import type { AlarmKitAuthorizationState } from '../../modules/alarm-kit/src';

/**
 * iOS 26 以上(AlarmKit が使える端末)かつ許可済みのときだけ true を返す。
 * それ以外(iOS 17〜25・未許可・拒否・判定不可)は false — 呼び出し側は
 * Notifee のローカル通知にフォールバックする(見逃しゼロ。CLAUDE.md ルール1)。
 */
export const shouldUseAlarmKit = (
  isAlarmKitAvailable: boolean,
  authorizationState: AlarmKitAuthorizationState
): boolean => isAlarmKitAvailable && authorizationState === 'authorized';

const ALARM_TIME_PATTERN = /^(\d{1,2}):(\d{2})$/;

/**
 * 次にアラームが鳴る日時(UNIX ミリ秒・端末のローカル時刻基準)を計算する。
 * 曜日の繰り返し(alarmDays。0=日〜6=土、空は毎日)と、今日分の時刻が
 * 既に過ぎている場合を考慮し、必ず nowMs より未来の時刻を返す。
 * AlarmKit の予備アラーム(scheduleBackupAlarms)の baseDate に使う。
 */
export const computeNextAlarmOccurrenceMs = (
  alarmTime: string,
  alarmDays: number[],
  nowMs: number
): number => {
  const match = ALARM_TIME_PATTERN.exec(alarmTime);
  if (!match) {
    throw new Error(`computeNextAlarmOccurrenceMs: invalid alarmTime "${alarmTime}"`);
  }

  const hours = parseInt(match[1], 10);
  const minutes = parseInt(match[2], 10);
  const days = alarmDays.length > 0 ? alarmDays : [0, 1, 2, 3, 4, 5, 6];

  const now = new Date(nowMs);

  // 0〜7日後まで調べれば必ず見つかる: 7日後は今日と同じ曜日になるため、
  // 今日の時刻が既に過ぎていて候補から外れても、7日後の同じ曜日・時刻は
  // 必ず nowMs より未来になる。
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
      hours,
      minutes,
      0,
      0
    );
    const candidateMs = candidate.getTime();

    if (candidateMs <= nowMs) {
      continue;
    }
    if (days.includes(candidate.getDay())) {
      return candidateMs;
    }
  }

  // alarmDays が 0〜6 の範囲内の値のみで構成されていれば到達しない防御コード
  throw new Error('computeNextAlarmOccurrenceMs: could not find a next occurrence within 7 days');
};
