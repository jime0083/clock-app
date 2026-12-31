import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

/**
 * AlarmKit の JS ブリッジ（Problem 56 / Phase 26.18 試作）。
 * iOS 26 以上のみ有効。それ以外（Android・iOS 26 未満・ネイティブ未ビルド）では isAlarmKitAvailable() が false。
 */

export type AlarmKitAuthorizationState = 'notDetermined' | 'denied' | 'authorized' | 'unsupported';

export interface ScheduleAlarmOptions {
  /** 省略時はネイティブ側で UUID を振る */
  id?: string;
  /** 鳴らす日時（UNIX ミリ秒） */
  epochMillis: number;
  title: string;
  /** メインバンドル内の音ファイル名（例: 'alarm.caf'）。省略時はシステムの既定音 */
  soundName?: string;
  /** 「停止」でアプリを開かせるか（既定 true） */
  openAppOnStop?: boolean;
}

export interface AlarmKitAlarm {
  id: string;
  state: 'scheduled' | 'countdown' | 'paused' | 'alerting' | 'unknown';
}

/** listAlarms() が返す、本体・予備・その他の区別付きのアラーム */
export interface AlarmKitAlarmWithKind extends AlarmKitAlarm {
  kind: 'main' | 'backup' | 'other';
}

export interface ScheduleMainAlarmOptions {
  /** 0-23 */
  hour: number;
  /** 0-59 */
  minute: number;
  /** 0=日曜〜6=土曜（Date.getDay() と同じ）。省略・空配列は毎日 */
  weekdays?: number[];
  title: string;
  /** メインバンドル内の音ファイル名（例: 'alarm.caf'）。省略時はシステムの既定音 */
  soundName?: string;
}

export interface ScheduleBackupAlarmsOptions {
  /** 1件目を鳴らす日時（UNIX ミリ秒。次に鳴る1回分） */
  baseDate: number;
  /** 既定 9 */
  count?: number;
  /** 既定 30 */
  intervalSec?: number;
  title: string;
  /** メインバンドル内の音ファイル名（例: 'alarm.caf'）。省略時はシステムの既定音 */
  soundName?: string;
}

export interface AlarmKitSubscription {
  remove(): void;
}

export interface AlarmStopEvent {
  alarmId: string;
  /** UNIX ミリ秒 */
  stoppedAt: number;
}

interface OkiroyaAlarmKitNativeModule {
  isAvailable(): boolean;
  getAuthorizationState(): AlarmKitAuthorizationState;
  requestAuthorization(): Promise<AlarmKitAuthorizationState>;
  scheduleAlarm(options: ScheduleAlarmOptions): Promise<string>;
  cancelAlarm(id: string): void;
  cancelAllAlarms(): number;
  getAlarms(): AlarmKitAlarm[];
  scheduleMainAlarm(options: ScheduleMainAlarmOptions): Promise<string>;
  scheduleBackupAlarms(options: ScheduleBackupAlarmsOptions): Promise<string[]>;
  cancelBackupAlarms(): number;
  listAlarms(): AlarmKitAlarmWithKind[];
  consumeStopEvents(): AlarmStopEvent[];
  addListener(
    eventName: 'onAlarmStopped',
    listener: (event: AlarmStopEvent) => void
  ): AlarmKitSubscription;
}

const nativeModule =
  Platform.OS === 'ios'
    ? requireOptionalNativeModule<OkiroyaAlarmKitNativeModule>('OkiroyaAlarmKit')
    : null;

const requireModule = (): OkiroyaAlarmKitNativeModule => {
  if (!nativeModule || !nativeModule.isAvailable()) {
    throw new Error('AlarmKit is not available on this device (iOS 26.0+ required)');
  }
  return nativeModule;
};

export const isAlarmKitAvailable = (): boolean => nativeModule?.isAvailable() ?? false;

export const getAuthorizationState = (): AlarmKitAuthorizationState =>
  nativeModule?.getAuthorizationState() ?? 'unsupported';

export const requestAuthorization = async (): Promise<AlarmKitAuthorizationState> =>
  nativeModule ? nativeModule.requestAuthorization() : 'unsupported';

export const scheduleAlarm = (options: ScheduleAlarmOptions): Promise<string> =>
  requireModule().scheduleAlarm(options);

/**
 * 本体のアラームに加え、「停止」で止められた場合の予備アラームを intervalSeconds おきに count 件予約する。
 * 返り値は予約したアラームID（先頭が本体）。途中で失敗した場合は予約済みの分を取り消してから例外を投げる。
 */
export const scheduleAlarmWithBackups = async (
  options: Omit<ScheduleAlarmOptions, 'id'>,
  backupCount: number,
  intervalSeconds: number
): Promise<string[]> => {
  if (!Number.isInteger(backupCount) || backupCount < 0) {
    throw new Error('backupCount must be a non-negative integer');
  }
  if (!(intervalSeconds > 0)) {
    throw new Error('intervalSeconds must be positive');
  }

  const module = requireModule();
  const ids: string[] = [];
  try {
    for (let i = 0; i <= backupCount; i++) {
      const id = await module.scheduleAlarm({
        ...options,
        epochMillis: options.epochMillis + i * intervalSeconds * 1000,
      });
      ids.push(id);
    }
  } catch (error) {
    ids.forEach(id => {
      try {
        module.cancelAlarm(id);
      } catch {
        // 取り消しに失敗しても元のエラーを優先して投げる
      }
    });
    throw error;
  }
  return ids;
};

export const cancelAlarm = (id: string): void => requireModule().cancelAlarm(id);

export const cancelAllAlarms = (): number => requireModule().cancelAllAlarms();

export const getAlarms = (): AlarmKitAlarm[] => nativeModule?.getAlarms() ?? [];

/**
 * 本体のアラームを予約する（requirements.md 3-1）。
 * Schedule.relative（時・分 + 曜日の毎週の繰り返し）で1回予約する。既存の本体があれば取り消してから入れ替える
 */
export const scheduleMainAlarm = (options: ScheduleMainAlarmOptions): Promise<string> =>
  requireModule().scheduleMainAlarm(options);

/**
 * 予備のアラーム（30秒おき9件）を予約する（requirements.md 3-1）。
 * 「次に鳴る1回」の分だけ Schedule.fixed（1回限り）で予約する。呼び出すたびに残りの予備を取り消してから予約し直す
 */
export const scheduleBackupAlarms = (options: ScheduleBackupAlarmsOptions): Promise<string[]> =>
  requireModule().scheduleBackupAlarms(options);

/** 予備のアラームだけを一括で取り消す。取り消した件数を返す */
export const cancelBackupAlarms = (): number => requireModule().cancelBackupAlarms();

/** 予約中・鳴動中の全アラームを、本体・予備・その他の区別付きで返す */
export const listAlarms = (): AlarmKitAlarmWithKind[] => nativeModule?.listAlarms() ?? [];

export const consumeStopEvents = (): AlarmStopEvent[] => nativeModule?.consumeStopEvents() ?? [];

export const addAlarmStopListener = (
  listener: (event: AlarmStopEvent) => void
): AlarmKitSubscription | null => nativeModule?.addListener('onAlarmStopped', listener) ?? null;
