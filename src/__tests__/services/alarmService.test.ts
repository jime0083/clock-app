const mockAsyncStorageGetItem = jest.fn();
const mockAsyncStorageSetItem = jest.fn();
const mockAsyncStorageRemoveItem = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: (...args: unknown[]) => mockAsyncStorageGetItem(...args),
  setItem: (...args: unknown[]) => mockAsyncStorageSetItem(...args),
  removeItem: (...args: unknown[]) => mockAsyncStorageRemoveItem(...args),
}));

const mockRequestNotificationPermissions = jest.fn();
const mockScheduleAlarmNotification = jest.fn();
const mockScheduleAlarmRepeatNotifications = jest.fn();
const mockCancelAlarmRepeatNotifications = jest.fn();
const mockCancelAllAlarmNotifications = jest.fn();
const mockDismissAllNotifications = jest.fn();
const mockSetForegroundEventHandler = jest.fn();
const mockGetInitialNotification = jest.fn();
const mockSetNotificationCategories = jest.fn();

jest.mock('../../services/notificationService', () => ({
  requestNotificationPermissions: (...args: unknown[]) =>
    mockRequestNotificationPermissions(...args),
  scheduleAlarmNotification: (...args: unknown[]) => mockScheduleAlarmNotification(...args),
  scheduleAlarmRepeatNotifications: (...args: unknown[]) =>
    mockScheduleAlarmRepeatNotifications(...args),
  cancelAlarmRepeatNotifications: (...args: unknown[]) =>
    mockCancelAlarmRepeatNotifications(...args),
  cancelAllAlarmNotifications: (...args: unknown[]) => mockCancelAllAlarmNotifications(...args),
  dismissAllNotifications: (...args: unknown[]) => mockDismissAllNotifications(...args),
  setForegroundEventHandler: (...args: unknown[]) => mockSetForegroundEventHandler(...args),
  getInitialNotification: (...args: unknown[]) => mockGetInitialNotification(...args),
  setNotificationCategories: (...args: unknown[]) => mockSetNotificationCategories(...args),
}));

const mockPlayAlarmSound = jest.fn();
const mockStopAlarmSound = jest.fn();
const mockGetIsPlaying = jest.fn();
jest.mock('../../services/audioService', () => ({
  audioService: {
    playAlarmSound: (...args: unknown[]) => mockPlayAlarmSound(...args),
    stopAlarmSound: (...args: unknown[]) => mockStopAlarmSound(...args),
    getIsPlaying: (...args: unknown[]) => mockGetIsPlaying(...args),
  },
}));

const mockGetUserDocument = jest.fn();
const mockUpdateUserDocument = jest.fn();
jest.mock('../../services/userService', () => ({
  getUserDocument: (...args: unknown[]) => mockGetUserDocument(...args),
  updateUserDocument: (...args: unknown[]) => mockUpdateUserDocument(...args),
}));

jest.mock('../../services/firebase', () => ({ db: {} }));

jest.mock('firebase/firestore', () => {
  class MockTimestamp {
    constructor(
      public seconds: number,
      public nanoseconds: number
    ) {}
    toMillis() {
      return this.seconds * 1000;
    }
    static now() {
      return new MockTimestamp(Math.floor(Date.now() / 1000), 0);
    }
  }
  return {
    doc: jest.fn(() => ({ id: 'mock-doc' })),
    getDoc: (...args: unknown[]) => mockGetDoc(...args),
    getDocFromServer: (...args: unknown[]) => mockGetDoc(...args),
    Timestamp: MockTimestamp,
  };
});

const mockGetDoc = jest.fn();

jest.mock('@/locales', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));

const mockIsAlarmKitAvailable = jest.fn();
const mockGetAuthorizationState = jest.fn();
const mockScheduleMainAlarm = jest.fn();
const mockScheduleBackupAlarms = jest.fn();
const mockCancelBackupAlarms = jest.fn();
const mockCancelAllAlarms = jest.fn();
const mockListAlarms = jest.fn();

jest.mock('../../../modules/alarm-kit/src', () => ({
  isAlarmKitAvailable: () => mockIsAlarmKitAvailable(),
  getAuthorizationState: () => mockGetAuthorizationState(),
  scheduleMainAlarm: (...args: unknown[]) => mockScheduleMainAlarm(...args),
  scheduleBackupAlarms: (...args: unknown[]) => mockScheduleBackupAlarms(...args),
  cancelBackupAlarms: (...args: unknown[]) => mockCancelBackupAlarms(...args),
  cancelAllAlarms: (...args: unknown[]) => mockCancelAllAlarms(...args),
  listAlarms: (...args: unknown[]) => mockListAlarms(...args),
}));

import { alarmService } from '../../services/alarmService';

describe('alarmService', () => {
  const uid = 'test-user-123';

  beforeEach(async () => {
    jest.clearAllMocks();
    mockAsyncStorageGetItem.mockResolvedValue(null);
    mockAsyncStorageSetItem.mockResolvedValue(undefined);
    mockAsyncStorageRemoveItem.mockResolvedValue(undefined);
    mockRequestNotificationPermissions.mockResolvedValue(true);
    mockSetNotificationCategories.mockResolvedValue(undefined);
    mockGetInitialNotification.mockResolvedValue(null);
    mockGetUserDocument.mockResolvedValue({
      settings: { customAlarmSound: null, alarmTime: '07:00', alarmDays: [1] },
    });
    mockUpdateUserDocument.mockResolvedValue(undefined);
    mockScheduleAlarmNotification.mockResolvedValue(['id-1']);
    mockCancelAlarmRepeatNotifications.mockResolvedValue(undefined);
    mockCancelAllAlarmNotifications.mockResolvedValue(undefined);
    mockDismissAllNotifications.mockResolvedValue(undefined);
    mockStopAlarmSound.mockResolvedValue(undefined);
    mockPlayAlarmSound.mockResolvedValue(undefined);
    mockScheduleAlarmRepeatNotifications.mockResolvedValue(['repeat-1']);
    // Default: AlarmKit unavailable (iOS 17〜25 / Android / 未ビルド) so the
    // existing Notifee-only tests keep exercising the fallback path.
    mockIsAlarmKitAvailable.mockReturnValue(false);
    mockGetAuthorizationState.mockReturnValue('unsupported');
    mockScheduleMainAlarm.mockResolvedValue('main-id');
    mockScheduleBackupAlarms.mockResolvedValue(['backup-0', 'backup-1']);
    mockCancelBackupAlarms.mockReturnValue(9);
    mockCancelAllAlarms.mockReturnValue(0);
    // Default: AlarmKit の本体は予約済み(kind: 'main')として扱う。本体が
    // 無い場合のフォールバックは専用のテストで mockListAlarms を上書きする
    mockListAlarms.mockReturnValue([{ id: 'main-id', state: 'scheduled', kind: 'main' }]);
    await alarmService.initialize(uid);
    // The singleton's alarmState may have been left 'ringing'/'snoozed' by a
    // previous test - force it back to 'idle' before each test, then clear
    // the mock call history this reset itself generated.
    await alarmService.stopAlarm();
    jest.clearAllMocks();
  });

  describe('initialize', () => {
    it('should return false when notification permission is not granted', async () => {
      // Force a fresh singleton state by re-requiring the module
      jest.resetModules();
      jest.doMock('../../services/notificationService', () => ({
        requestNotificationPermissions: jest.fn().mockResolvedValue(false),
        scheduleAlarmNotification: jest.fn(),
        scheduleAlarmRepeatNotifications: jest.fn(),
        cancelAlarmRepeatNotifications: jest.fn(),
        cancelAllAlarmNotifications: jest.fn(),
        dismissAllNotifications: jest.fn(),
        setForegroundEventHandler: jest.fn(),
        getInitialNotification: jest.fn().mockResolvedValue(null),
        setNotificationCategories: jest.fn(),
      }));
      jest.doMock('../../services/audioService', () => ({
        audioService: {
          playAlarmSound: jest.fn(),
          stopAlarmSound: jest.fn(),
          getIsPlaying: jest.fn(),
        },
      }));
      jest.doMock('../../services/userService', () => ({
        getUserDocument: jest.fn(),
        updateUserDocument: jest.fn(),
      }));
      jest.doMock('../../services/firebase', () => ({ db: {} }));
      jest.doMock('@/locales', () => ({ __esModule: true, default: { t: (k: string) => k } }));

      const { alarmService: freshAlarmService } = require('../../services/alarmService');
      const result = await freshAlarmService.initialize('other-uid');

      expect(result).toBe(false);
    });

    it('should trigger the alarm immediately when launched from an alarm notification', async () => {
      jest.resetModules();
      const localGetInitial = jest
        .fn()
        .mockResolvedValue({ notification: { data: { type: 'alarm' } } });
      jest.doMock('../../services/notificationService', () => ({
        requestNotificationPermissions: jest.fn().mockResolvedValue(true),
        scheduleAlarmNotification: jest.fn(),
        scheduleAlarmRepeatNotifications: jest.fn(),
        cancelAlarmRepeatNotifications: jest.fn().mockResolvedValue(undefined),
        cancelAllAlarmNotifications: jest.fn(),
        dismissAllNotifications: jest.fn(),
        setForegroundEventHandler: jest.fn(),
        getInitialNotification: localGetInitial,
        setNotificationCategories: jest.fn().mockResolvedValue(undefined),
      }));
      jest.doMock('../../services/audioService', () => ({
        audioService: {
          playAlarmSound: jest.fn().mockResolvedValue(undefined),
          stopAlarmSound: jest.fn().mockResolvedValue(undefined),
          getIsPlaying: jest.fn(),
        },
      }));
      jest.doMock('../../services/userService', () => ({
        getUserDocument: jest.fn().mockResolvedValue({ settings: {} }),
        updateUserDocument: jest.fn(),
      }));
      jest.doMock('../../services/firebase', () => ({ db: {} }));
      jest.doMock('@/locales', () => ({ __esModule: true, default: { t: (k: string) => k } }));

      const { alarmService: freshAlarmService } = require('../../services/alarmService');
      await freshAlarmService.initialize('launch-uid');

      expect(freshAlarmService.hasPendingAlarm()).toBe(true);
      expect(freshAlarmService.getAlarmState()).toBe('ringing');
    });
  });

  describe('scheduleAlarm', () => {
    it('should schedule a notification with the localized title/body', async () => {
      const result = await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1, 2],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleAlarmNotification).toHaveBeenCalledWith(
        '07:00',
        [1, 2],
        expect.any(String),
        expect.any(String)
      );
    });

    it('should return false when alarmTime is empty', async () => {
      const result = await alarmService.scheduleAlarm({
        alarmTime: '',
        alarmDays: [],
        customAlarmSound: null,
      });

      expect(result).toBe(false);
      expect(mockScheduleAlarmNotification).not.toHaveBeenCalled();
    });

    it('should return false when scheduling throws', async () => {
      mockScheduleAlarmNotification.mockRejectedValue(new Error('notifee error'));

      const result = await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(false);
    });
  });

  describe('scheduleAlarm with AlarmKit (iOS 26以上・許可あり)', () => {
    beforeEach(() => {
      mockIsAlarmKitAvailable.mockReturnValue(true);
      mockGetAuthorizationState.mockReturnValue('authorized');
    });

    it('schedules the main alarm + backups via AlarmKit and cancels any Notifee alarm notification (完了条件1)', async () => {
      const result = await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1, 2, 3, 4, 5],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleMainAlarm).toHaveBeenCalledWith(
        expect.objectContaining({
          hour: 7,
          minute: 0,
          weekdays: [1, 2, 3, 4, 5],
          soundName: 'alarm.caf',
        })
      );
      expect(mockScheduleBackupAlarms).toHaveBeenCalledWith(
        expect.objectContaining({ soundName: 'alarm.caf' })
      );
      // AlarmKit だけが鳴らす: Notifee のアラーム通知(本体・リングフィラー・
      // 再通知・オフラインのバックアップ)は予約されない
      expect(mockScheduleAlarmNotification).not.toHaveBeenCalled();
      expect(mockCancelAllAlarmNotifications).toHaveBeenCalled();
    });

    it('falls back to Notifee and cancels any partial AlarmKit alarms when scheduling the main alarm fails (完了条件3・見逃しゼロ)', async () => {
      mockScheduleMainAlarm.mockRejectedValueOnce(new Error('maximumLimitReached'));

      const result = await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleAlarmNotification).toHaveBeenCalled();
      expect(mockCancelAllAlarms).toHaveBeenCalled();
    });

    it('falls back to Notifee when scheduling the backup alarms fails (完了条件3・見逃しゼロ)', async () => {
      mockScheduleBackupAlarms.mockRejectedValueOnce(new Error('maximumLimitReached'));

      const result = await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleAlarmNotification).toHaveBeenCalled();
      expect(mockCancelAllAlarms).toHaveBeenCalled();
    });

    it('falls back to Notifee and cancels the just-scheduled AlarmKit alarms when cancelling the Notifee alarm notification afterwards fails (見逃しゼロ)', async () => {
      // AlarmKit 本体+予備は成功するが、その後の Notifee 側の取り消し
      // (cancelAllAlarmNotifications)が失敗するケース。どちらかは必ず
      // 鳴る状態を保つため、AlarmKit を取り消して Notifee に戻すことを確認する
      mockCancelAllAlarmNotifications.mockRejectedValueOnce(new Error('notifee cancel error'));

      const result = await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleMainAlarm).toHaveBeenCalled();
      expect(mockScheduleBackupAlarms).toHaveBeenCalled();
      // AlarmKit 側に残った今回分の予約(見逃し防止のため成功していた分)を取り消す
      expect(mockCancelAllAlarms).toHaveBeenCalled();
      // Notifee にフォールバックして必ず鳴らす
      expect(mockScheduleAlarmNotification).toHaveBeenCalled();
    });
  });

  describe('scheduleAlarm with AlarmKit unavailable/unauthorized (iOS 17〜25・未許可。完了条件2・3)', () => {
    it.each([
      [false, 'authorized'],
      [true, 'denied'],
      [true, 'notDetermined'],
      [true, 'unsupported'],
    ] as const)(
      'uses Notifee only when isAvailable=%p authorizationState=%s',
      async (available, authState) => {
        mockIsAlarmKitAvailable.mockReturnValue(available);
        mockGetAuthorizationState.mockReturnValue(authState);

        const result = await alarmService.scheduleAlarm({
          alarmTime: '07:00',
          alarmDays: [1],
          customAlarmSound: null,
        });

        expect(result).toBe(true);
        expect(mockScheduleAlarmNotification).toHaveBeenCalled();
        expect(mockScheduleMainAlarm).not.toHaveBeenCalled();
        expect(mockScheduleBackupAlarms).not.toHaveBeenCalled();
      }
    );

    it('cancels any leftover AlarmKit alarms when AlarmKit is available but not authorized', async () => {
      mockIsAlarmKitAvailable.mockReturnValue(true);
      mockGetAuthorizationState.mockReturnValue('denied');

      await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(mockCancelAllAlarms).toHaveBeenCalled();
    });

    it('does not call the AlarmKit bridge at all when the native module is unavailable', async () => {
      mockIsAlarmKitAvailable.mockReturnValue(false);
      mockGetAuthorizationState.mockReturnValue('unsupported');

      await alarmService.scheduleAlarm({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(mockCancelAllAlarms).not.toHaveBeenCalled();
    });
  });

  describe('cancelAlarm', () => {
    it('should cancel all alarm notifications', async () => {
      await alarmService.cancelAlarm();

      expect(mockCancelAllAlarmNotifications).toHaveBeenCalled();
    });
  });

  describe('refreshOnLaunch (起動時の組み直し。progress.txt 33-4b・Problem 65)', () => {
    beforeEach(() => {
      mockIsAlarmKitAvailable.mockReturnValue(true);
      mockGetAuthorizationState.mockReturnValue('authorized');
    });

    it('reschedules only the AlarmKit backup (not the main alarm) when the time/days match the last scheduled main alarm and it still exists (完了条件1)', async () => {
      // 前回 AlarmKit の本体を予約したのと同じ時刻・曜日として保存されている
      mockAsyncStorageGetItem.mockResolvedValue(
        JSON.stringify({ alarmTime: '07:00', alarmDays: [1, 2] })
      );

      const result = await alarmService.refreshOnLaunch({
        alarmTime: '07:00',
        alarmDays: [2, 1], // 並び順が違っても同じ曜日の組み合わせとして扱う
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleMainAlarm).not.toHaveBeenCalled();
      expect(mockScheduleBackupAlarms).toHaveBeenCalledTimes(1);
      expect(mockCancelBackupAlarms).toHaveBeenCalled();
      expect(mockScheduleAlarmNotification).not.toHaveBeenCalled();
    });

    it('reschedules the main alarm (full reschedule) when the time/days differ from the last saved schedule (完了条件2)', async () => {
      mockAsyncStorageGetItem.mockResolvedValue(
        JSON.stringify({ alarmTime: '07:00', alarmDays: [1] })
      );

      const result = await alarmService.refreshOnLaunch({
        alarmTime: '08:00', // 時刻が変わった
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleMainAlarm).toHaveBeenCalledWith(
        expect.objectContaining({ hour: 8, minute: 0 })
      );
      expect(mockScheduleBackupAlarms).toHaveBeenCalled();
    });

    it('reschedules the main alarm (full reschedule) when no AlarmKit main alarm currently exists, even if the saved time/days match (完了条件2)', async () => {
      mockAsyncStorageGetItem.mockResolvedValue(
        JSON.stringify({ alarmTime: '07:00', alarmDays: [1] })
      );
      mockListAlarms.mockReturnValue([]); // 本体(kind: 'main')が見つからない

      const result = await alarmService.refreshOnLaunch({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleMainAlarm).toHaveBeenCalled();
      expect(mockCancelBackupAlarms).not.toHaveBeenCalled();
    });

    it('reschedules the main alarm (full reschedule) when there is no saved last schedule (完了条件2)', async () => {
      mockAsyncStorageGetItem.mockResolvedValue(null);

      const result = await alarmService.refreshOnLaunch({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleMainAlarm).toHaveBeenCalled();
    });

    it('reschedules the main alarm (full reschedule) when the saved value cannot be parsed (安全側に倒す)', async () => {
      mockAsyncStorageGetItem.mockResolvedValue('not-json');

      const result = await alarmService.refreshOnLaunch({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockScheduleMainAlarm).toHaveBeenCalled();
    });

    it('saves the newly scheduled time/days after a full reschedule, so the next launch can match against it', async () => {
      mockAsyncStorageGetItem.mockResolvedValue(null);

      await alarmService.refreshOnLaunch({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(mockAsyncStorageSetItem).toHaveBeenCalledWith(
        expect.any(String),
        JSON.stringify({ alarmTime: '07:00', alarmDays: [1] })
      );
    });

    it('does not touch AlarmKit or AsyncStorage, and always does a full Notifee reschedule, when AlarmKit is unavailable (Notifee 端末の動きは変わらない・完了条件3)', async () => {
      mockIsAlarmKitAvailable.mockReturnValue(false);
      mockGetAuthorizationState.mockReturnValue('unsupported');

      const result = await alarmService.refreshOnLaunch({
        alarmTime: '07:00',
        alarmDays: [1],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockAsyncStorageGetItem).not.toHaveBeenCalled();
      expect(mockScheduleMainAlarm).not.toHaveBeenCalled();
      expect(mockScheduleAlarmNotification).toHaveBeenCalledWith(
        '07:00',
        [1],
        expect.any(String),
        expect.any(String)
      );
    });

    it('returns false without scheduling anything when alarmTime is empty', async () => {
      const result = await alarmService.refreshOnLaunch({
        alarmTime: '',
        alarmDays: [],
        customAlarmSound: null,
      });

      expect(result).toBe(false);
      expect(mockScheduleAlarmNotification).not.toHaveBeenCalled();
      expect(mockScheduleMainAlarm).not.toHaveBeenCalled();
    });
  });

  describe('updateAlarm', () => {
    it('should cancel and reschedule', async () => {
      const result = await alarmService.updateAlarm({
        alarmTime: '08:00',
        alarmDays: [2],
        customAlarmSound: null,
      });

      expect(result).toBe(true);
      expect(mockCancelAllAlarmNotifications).toHaveBeenCalled();
      expect(mockScheduleAlarmNotification).toHaveBeenCalled();
    });
  });

  describe('stopAlarm', () => {
    it('should stop the sound, cancel notifications, and reschedule the local backup', async () => {
      await alarmService.stopAlarm();

      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(mockCancelAlarmRepeatNotifications).toHaveBeenCalled();
      expect(mockDismissAllNotifications).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('idle');
      // Reschedules using the saved alarm settings
      expect(mockScheduleAlarmNotification).toHaveBeenCalledWith(
        '07:00',
        [1],
        expect.any(String),
        expect.any(String)
      );
    });

    it('should not reschedule when the user has no saved alarm time', async () => {
      mockGetUserDocument.mockResolvedValue({ settings: {} });

      await alarmService.stopAlarm();

      expect(mockScheduleAlarmNotification).not.toHaveBeenCalled();
    });
  });

  describe('stopAlarm with AlarmKit (予備だけの取り消し・組み直し。progress.txt 33-4)', () => {
    // 2026-07-06 is a Monday in the runner's local calendar (see alarmWindow.test.ts)
    const MONDAY = new Date(2026, 6, 6).getDay();
    const mondayAt = (h: number, m: number, s = 0) => new Date(2026, 6, 6, h, m, s, 0).getTime();

    beforeEach(() => {
      mockIsAlarmKitAvailable.mockReturnValue(true);
      mockGetAuthorizationState.mockReturnValue('authorized');
      mockGetUserDocument.mockResolvedValue({
        settings: { alarmTime: '07:00', alarmDays: [MONDAY], customAlarmSound: null },
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('cancels the AlarmKit backup alarms and reschedules the next occurrence, without re-scheduling the main alarm (完了条件1)', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(mondayAt(7, 2));

      await alarmService.stopAlarm();

      expect(mockCancelBackupAlarms).toHaveBeenCalled();
      expect(mockScheduleBackupAlarms).toHaveBeenCalledTimes(1);
      const { baseDate } = mockScheduleBackupAlarms.mock.calls[0][0];
      expect(baseDate).toBeGreaterThan(Date.now());
      // 本体(毎週の繰り返し)の起床時刻・曜日は変わっていないため、無駄な
      // 取り消し・再予約(scheduleMainAlarm)は行わない
      expect(mockScheduleMainAlarm).not.toHaveBeenCalled();
      expect(mockScheduleAlarmNotification).not.toHaveBeenCalled();
    });

    it("computes a future occurrence even when called after this round's 5-minute window has passed, so no stale backup remains (完了条件2・見逃しゼロ)", async () => {
      // 07:06 は今回(07:00起点)の5分の猶予(〜07:05)を過ぎているが、
      // 次に組み直す予備は必ず未来(来週月曜 07:00)でなければならない
      jest.spyOn(Date, 'now').mockReturnValue(mondayAt(7, 6));

      await alarmService.stopAlarm();

      expect(mockCancelBackupAlarms).toHaveBeenCalled();
      const { baseDate } = mockScheduleBackupAlarms.mock.calls[0][0];
      expect(baseDate).toBeGreaterThan(Date.now());
      // 今日の07:00(既に過ぎている)ではなく、次の月曜まで先になっている
      expect(baseDate - Date.now()).toBeGreaterThan(24 * 60 * 60 * 1000);
    });

    it('falls back to a full reschedule (AlarmKit main+backup, or Notifee) when cancelling/rescheduling the backup fails, so something is always scheduled (完了条件4・見逃しゼロの安全網)', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(mondayAt(7, 2));
      // 予備の取り消し・再予約の最初の試みだけ失敗させる。フォールバックで
      // 呼ばれる scheduleAlarm() 側はデフォルトの成功モックのまま
      mockCancelBackupAlarms.mockImplementationOnce(() => {
        throw new Error('cancel failed');
      });

      await alarmService.stopAlarm();

      // 33-3 の安全網(AlarmKit が失敗すれば Notifee にフォールバック)に
      // 乗るため、本体の再予約(AlarmKit)か Notifee のどちらかが必ず呼ばれる
      const rescheduledViaAlarmKit = mockScheduleMainAlarm.mock.calls.length > 0;
      const rescheduledViaNotifee = mockScheduleAlarmNotification.mock.calls.length > 0;
      expect(rescheduledViaAlarmKit || rescheduledViaNotifee).toBe(true);
      expect(alarmService.getAlarmState()).toBe('idle');
    });

    it('falls back to a full reschedule when AlarmKit has no main alarm scheduled, instead of only touching the backup (完了条件4)', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(mondayAt(7, 2));
      mockListAlarms.mockReturnValue([]); // 本体(kind: 'main')が見つからない

      await alarmService.stopAlarm();

      expect(mockScheduleMainAlarm).toHaveBeenCalled();
      expect(mockScheduleBackupAlarms).toHaveBeenCalled();
      // 本体ごと組み直すため、予備だけの取り消しは行わない
      expect(mockCancelBackupAlarms).not.toHaveBeenCalled();
    });

    it('does not throw even when the backup reschedule and the fallback full reschedule both fail (stopAlarm の後続処理は止めない)', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(mondayAt(7, 2));
      mockCancelBackupAlarms.mockImplementation(() => {
        throw new Error('cancel failed');
      });
      mockScheduleMainAlarm.mockRejectedValue(new Error('main schedule failed'));
      mockScheduleAlarmNotification.mockRejectedValue(new Error('notifee schedule failed'));

      await expect(alarmService.stopAlarm()).resolves.toBeUndefined();

      expect(alarmService.getAlarmState()).toBe('idle');
    });
  });

  describe('recordSquatCompletion (progress.txt 33-4)', () => {
    it('records squatCompletedAt on the user document and stops the alarm', async () => {
      await alarmService.recordSquatCompletion();

      expect(mockUpdateUserDocument).toHaveBeenCalledWith(
        uid,
        expect.objectContaining({ squatCompletedAt: expect.anything() })
      );
      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('idle');
    });

    it('cancels and reschedules only the AlarmKit backup alarms when AlarmKit is in use (完了条件1)', async () => {
      const MONDAY = new Date(2026, 6, 6).getDay();
      mockIsAlarmKitAvailable.mockReturnValue(true);
      mockGetAuthorizationState.mockReturnValue('authorized');
      mockGetUserDocument.mockResolvedValue({
        settings: { alarmTime: '07:00', alarmDays: [MONDAY], customAlarmSound: null },
      });
      jest.spyOn(Date, 'now').mockReturnValue(new Date(2026, 6, 6, 7, 2, 0, 0).getTime());

      await alarmService.recordSquatCompletion();

      expect(mockCancelBackupAlarms).toHaveBeenCalled();
      expect(mockScheduleBackupAlarms).toHaveBeenCalled();
      // 本体は無駄に取り消し・予約し直さない
      expect(mockScheduleMainAlarm).not.toHaveBeenCalled();

      jest.restoreAllMocks();
    });

    it('does not record completion when there is no current userId', async () => {
      jest.resetModules();
      jest.doMock('../../services/notificationService', () => ({
        requestNotificationPermissions: jest.fn().mockResolvedValue(true),
        scheduleAlarmNotification: jest.fn(),
        scheduleAlarmRepeatNotifications: jest.fn(),
        cancelAlarmRepeatNotifications: jest.fn(),
        cancelAllAlarmNotifications: jest.fn(),
        dismissAllNotifications: jest.fn(),
        setForegroundEventHandler: jest.fn(),
        getInitialNotification: jest.fn().mockResolvedValue(null),
        setNotificationCategories: jest.fn(),
      }));
      jest.doMock('../../services/audioService', () => ({
        audioService: {
          playAlarmSound: jest.fn(),
          stopAlarmSound: jest.fn(),
          getIsPlaying: jest.fn(),
        },
      }));
      const localUpdateUserDocument = jest.fn();
      jest.doMock('../../services/userService', () => ({
        getUserDocument: jest.fn(),
        updateUserDocument: localUpdateUserDocument,
      }));
      jest.doMock('../../services/firebase', () => ({ db: {} }));
      jest.doMock('@/locales', () => ({ __esModule: true, default: { t: (k: string) => k } }));

      const { alarmService: freshAlarmService } = require('../../services/alarmService');
      await freshAlarmService.recordSquatCompletion();

      expect(localUpdateUserDocument).not.toHaveBeenCalled();
    });

    it('still stops the alarm when the Firestore write fails (Problem 67 完了条件1)', async () => {
      mockUpdateUserDocument.mockRejectedValueOnce(new Error('firestore write failed'));

      await expect(alarmService.recordSquatCompletion()).resolves.toBeUndefined();

      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('idle');
    });

    it('stops the alarm and returns without waiting for an offline write that never resolves (Problem 67 完了条件2)', async () => {
      // Simulate offline: the updateDoc promise never settles (the SDK is
      // still waiting for the write to reach the server)
      mockUpdateUserDocument.mockReturnValueOnce(new Promise<void>(() => {}));

      await expect(alarmService.recordSquatCompletion()).resolves.toBeUndefined();

      expect(mockUpdateUserDocument).toHaveBeenCalledWith(
        uid,
        expect.objectContaining({ squatCompletedAt: expect.anything() })
      );
      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('idle');
    });
  });

  describe('recordAlarmFailure (寝坊の記録。requirements.md 3-3)', () => {
    it('records alarmFailedAt on the user document and stops the alarm', async () => {
      await alarmService.recordAlarmFailure();

      expect(mockUpdateUserDocument).toHaveBeenCalledWith(
        uid,
        expect.objectContaining({ alarmFailedAt: expect.anything() })
      );
      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('idle');
    });

    it('cancels and reschedules only the AlarmKit backup alarms when AlarmKit is in use (本体は無駄に組み直さない)', async () => {
      const MONDAY = new Date(2026, 6, 6).getDay();
      mockIsAlarmKitAvailable.mockReturnValue(true);
      mockGetAuthorizationState.mockReturnValue('authorized');
      mockGetUserDocument.mockResolvedValue({
        settings: { alarmTime: '07:00', alarmDays: [MONDAY], customAlarmSound: null },
      });
      jest.spyOn(Date, 'now').mockReturnValue(new Date(2026, 6, 6, 7, 2, 0, 0).getTime());

      await alarmService.recordAlarmFailure();

      expect(mockCancelBackupAlarms).toHaveBeenCalled();
      expect(mockScheduleBackupAlarms).toHaveBeenCalled();
      expect(mockScheduleMainAlarm).not.toHaveBeenCalled();

      jest.restoreAllMocks();
    });

    it('does not record a failure when there is no current userId', async () => {
      jest.resetModules();
      jest.doMock('../../services/notificationService', () => ({
        requestNotificationPermissions: jest.fn().mockResolvedValue(true),
        scheduleAlarmNotification: jest.fn(),
        scheduleAlarmRepeatNotifications: jest.fn(),
        cancelAlarmRepeatNotifications: jest.fn(),
        cancelAllAlarmNotifications: jest.fn(),
        dismissAllNotifications: jest.fn(),
        setForegroundEventHandler: jest.fn(),
        getInitialNotification: jest.fn().mockResolvedValue(null),
        setNotificationCategories: jest.fn(),
      }));
      jest.doMock('../../services/audioService', () => ({
        audioService: {
          playAlarmSound: jest.fn(),
          stopAlarmSound: jest.fn(),
          getIsPlaying: jest.fn(),
        },
      }));
      const localUpdateUserDocument = jest.fn();
      jest.doMock('../../services/userService', () => ({
        getUserDocument: jest.fn(),
        updateUserDocument: localUpdateUserDocument,
      }));
      jest.doMock('../../services/firebase', () => ({ db: {} }));
      jest.doMock('@/locales', () => ({ __esModule: true, default: { t: (k: string) => k } }));

      const { alarmService: freshAlarmService } = require('../../services/alarmService');
      await freshAlarmService.recordAlarmFailure();

      expect(localUpdateUserDocument).not.toHaveBeenCalled();
    });

    it('still stops the alarm when the Firestore write fails (Problem 67 完了条件1)', async () => {
      mockUpdateUserDocument.mockRejectedValueOnce(new Error('firestore write failed'));

      await expect(alarmService.recordAlarmFailure()).resolves.toBeUndefined();

      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('idle');
    });

    it('stops the alarm and returns without waiting for an offline write that never resolves (Problem 67 完了条件2)', async () => {
      // Simulate offline: the updateDoc promise never settles
      mockUpdateUserDocument.mockReturnValueOnce(new Promise<void>(() => {}));

      await expect(alarmService.recordAlarmFailure()).resolves.toBeUndefined();

      expect(mockUpdateUserDocument).toHaveBeenCalledWith(
        uid,
        expect.objectContaining({ alarmFailedAt: expect.anything() })
      );
      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('idle');
    });
  });

  describe('snoozeAlarm', () => {
    it('should stop the sound and schedule repeat notifications', async () => {
      await alarmService.snoozeAlarm(5);

      expect(mockStopAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('snoozed');
      expect(mockScheduleAlarmRepeatNotifications).toHaveBeenCalled();
    });
  });

  describe('isAlarmPlaying', () => {
    it('should reflect the audio service playing state', () => {
      mockGetIsPlaying.mockReturnValue(true);
      expect(alarmService.isAlarmPlaying()).toBe(true);

      mockGetIsPlaying.mockReturnValue(false);
      expect(alarmService.isAlarmPlaying()).toBe(false);
    });
  });

  describe('triggerAlarmFromFCM', () => {
    it('should play the alarm sound and transition to ringing', async () => {
      await alarmService.triggerAlarmFromFCM();

      expect(mockPlayAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('ringing');
    });

    it('should just re-sync the UI callback when already ringing', async () => {
      const callback = jest.fn();
      alarmService.setOnAlarmTriggered(callback);

      await alarmService.triggerAlarmFromFCM();
      callback.mockClear();
      mockPlayAlarmSound.mockClear();
      await alarmService.triggerAlarmFromFCM();

      expect(mockPlayAlarmSound).not.toHaveBeenCalled();
      expect(callback).toHaveBeenCalled();
    });

    it('should reschedule local notifications on acknowledge so ring fillers stop (Problem 44)', async () => {
      await alarmService.triggerAlarmFromFCM();
      // The reschedule is fire-and-forget - flush the pending promise chain
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(mockScheduleAlarmNotification).toHaveBeenCalledWith(
        '07:00',
        [1],
        expect.any(String),
        expect.any(String)
      );
    });

    it('still plays the alarm sound when reading the user document (custom sound) fails (見逃しゼロ)', async () => {
      mockGetUserDocument.mockRejectedValueOnce(new Error('firestore read failed'));

      await alarmService.triggerAlarmFromFCM();

      expect(mockPlayAlarmSound).toHaveBeenCalled();
      expect(alarmService.getAlarmState()).toBe('ringing');
    });
  });

  describe('AlarmKit main-alarm existence check safety net (listAlarms failure・見逃しゼロ)', () => {
    const MONDAY = new Date(2026, 6, 6).getDay();
    const mondayAt = (h: number, m: number, s = 0) => new Date(2026, 6, 6, h, m, s, 0).getTime();

    beforeEach(() => {
      mockIsAlarmKitAvailable.mockReturnValue(true);
      mockGetAuthorizationState.mockReturnValue('authorized');
      mockGetUserDocument.mockResolvedValue({
        settings: { alarmTime: '07:00', alarmDays: [MONDAY], customAlarmSound: null },
      });
      jest.spyOn(Date, 'now').mockReturnValue(mondayAt(7, 2));
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('falls back to a full reschedule when listAlarms() itself throws, instead of assuming the main alarm exists', async () => {
      mockListAlarms.mockImplementation(() => {
        throw new Error('listAlarms bridge error');
      });

      await alarmService.stopAlarm();

      // Safe-side fallback: treat "unknown" as "no main alarm" and reschedule everything,
      // rather than skipping the backup reschedule and leaving nothing scheduled.
      expect(mockScheduleMainAlarm).toHaveBeenCalled();
      expect(mockScheduleBackupAlarms).toHaveBeenCalled();
      expect(mockCancelBackupAlarms).not.toHaveBeenCalled();
    });
  });

  describe('checkAlarmWindow additional branches', () => {
    it('should return false when the user document does not exist', async () => {
      mockGetDoc.mockResolvedValue({ exists: () => false });

      expect(await alarmService.checkAlarmWindow()).toBe(false);
    });

    it('should return false when there is no lastAlarmSentAt', async () => {
      mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({}) });

      expect(await alarmService.checkAlarmWindow()).toBe(false);
    });

    it('should return false when Firestore throws', async () => {
      mockGetDoc.mockRejectedValue(new Error('firestore error'));

      expect(await alarmService.checkAlarmWindow()).toBe(false);
    });
  });

  describe('checkAndStartAlarmIfNeeded', () => {
    it('should trigger the alarm when within the window', async () => {
      mockGetDoc.mockResolvedValue({
        exists: () => true,
        data: () => ({ lastAlarmSentAt: new Date().toISOString(), squatCompletedAt: null }),
      });

      const result = await alarmService.checkAndStartAlarmIfNeeded();

      expect(result).toBe(true);
      expect(mockPlayAlarmSound).toHaveBeenCalled();
    });

    it('should do nothing when outside the window', async () => {
      mockGetDoc.mockResolvedValue({
        exists: () => true,
        data: () => ({
          lastAlarmSentAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
          squatCompletedAt: null,
        }),
      });

      const result = await alarmService.checkAndStartAlarmIfNeeded();

      expect(result).toBe(false);
    });
  });

  describe('pending alarm flag / cleanup', () => {
    it('should clear the pending alarm flag', () => {
      alarmService.clearPendingAlarm();
      expect(alarmService.hasPendingAlarm()).toBe(false);
    });

    it('cleanup should not throw', () => {
      expect(() => alarmService.cleanup()).not.toThrow();
    });
  });
});
