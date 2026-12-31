// NOTE: AppState listener is now managed by App.tsx to avoid dual listener issues
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  requestNotificationPermissions,
  scheduleAlarmNotification,
  scheduleAlarmRepeatNotifications,
  cancelAlarmRepeatNotifications,
  cancelAllAlarmNotifications,
  dismissAllNotifications,
  setForegroundEventHandler,
  getInitialNotification,
  setNotificationCategories,
} from './notificationService';
import { audioService } from './audioService';
import { getUserDocument, updateUserDocument } from './userService';
import { db } from './firebase';
import { doc, getDoc, getDocFromServer, Timestamp } from 'firebase/firestore';
import { evaluateAlarmWindow, extractAlarmWindowState } from './alarmWindow';
import { shouldUseAlarmKit, computeNextAlarmOccurrenceMs } from './alarmKitSchedule';
import {
  isAlarmKitAvailable,
  getAuthorizationState,
  scheduleMainAlarm,
  scheduleBackupAlarms,
  cancelBackupAlarms,
  cancelAllAlarms,
  listAlarms,
} from '../../modules/alarm-kit/src';
import i18n from '@/locales';
import { logger } from '@/utils/logger';

// AlarmKit のアラートに鳴らす音(requirements.md 3-1)。CLAUDE.md ルール6により
// バンドルのデフォルト音のみ使用(Notifee のアラーム通知と同じファイル)
const ALARM_KIT_SOUND_NAME = 'alarm.caf';

// 前回 AlarmKit の本体(kind: 'main')を予約したときの起床時刻・曜日を端末内
// (AsyncStorage)に保存するキー(progress.txt 33-4b)。アプリ起動時に、今回の
// 設定と同じかどうかを見て、本体ごと組み直すか予備だけ組み直すかを決める
const ALARM_KIT_LAST_MAIN_SCHEDULE_KEY = 'alarm_kit_last_main_schedule';

// Types
export interface AlarmConfig {
  alarmTime: string; // "HH:mm" format
  alarmDays: number[]; // 0-6 (0 = Sunday)
  customAlarmSound: string | null;
}

interface AlarmKitMainSchedule {
  alarmTime: string;
  alarmDays: number[];
}

export type AlarmCallback = () => void;

// Alarm state type
export type AlarmState = 'idle' | 'ringing' | 'snoozed';

class AlarmService {
  private isInitialized = false;
  // NOTE: AppState listener is now managed by App.tsx
  private onAlarmTriggeredCallback: AlarmCallback | null = null;
  private currentUserId: string | null = null;
  private alarmState: AlarmState = 'idle';
  private pendingAlarmFromNotification = false;

  /**
   * Initialize the alarm service
   */
  async initialize(userId: string): Promise<boolean> {
    if (this.isInitialized) {
      // Even if already initialized, check for pending alarm from notification
      await this.checkLaunchNotification();
      return true;
    }

    this.currentUserId = userId;

    // Request notification permissions
    const hasPermission = await requestNotificationPermissions();
    if (!hasPermission) {
      console.warn('Notification permissions not granted');
      return false;
    }

    // Set up notification categories for iOS
    await setNotificationCategories();

    // Set up foreground event handler
    this.setupForegroundEventHandler();

    // NOTE: AppState listener is now handled by App.tsx to avoid dual listener issues

    // Check if app was launched from notification
    await this.checkLaunchNotification();

    this.isInitialized = true;
    return true;
  }

  /**
   * Get current alarm state
   */
  getAlarmState(): AlarmState {
    return this.alarmState;
  }

  /**
   * Check if there's a pending alarm from notification launch
   */
  hasPendingAlarm(): boolean {
    return this.pendingAlarmFromNotification;
  }

  /**
   * Clear pending alarm flag (call after showing squat screen)
   */
  clearPendingAlarm(): void {
    this.pendingAlarmFromNotification = false;
  }

  /**
   * Set up foreground event handler using notifee
   */
  private setupForegroundEventHandler(): void {
    setForegroundEventHandler(
      // onAlarmTriggered
      async () => {
        await this.handleAlarmTriggered();
      },
      // onSnooze
      async () => {
        await this.snoozeAlarm(5);
      },
      // onDismiss
      async () => {
        await this.stopAlarm();
      }
    );
  }

  // NOTE: AppState listener is now handled by App.tsx to avoid dual listener issues.
  // App.tsx calls checkAlarmWindow() directly and manages UI state.

  /**
   * Check if app was launched from an alarm notification
   */
  private async checkLaunchNotification(): Promise<void> {
    try {
      const initialNotification = await getInitialNotification();

      if (initialNotification?.notification?.data?.type === 'alarm') {
        // Mark that we have a pending alarm from notification
        this.pendingAlarmFromNotification = true;
        await this.handleAlarmTriggered();
      }
    } catch (error) {
      console.error('Error checking launch notification:', error);
    }
  }

  /**
   * Handle alarm triggered event
   */
  private async handleAlarmTriggered(): Promise<void> {
    logger.log('[Alarm] handleAlarmTriggered called, current state:', this.alarmState);

    const wasAlreadyRinging = this.alarmState === 'ringing';

    // Always trigger callback for UI sync, even if already ringing
    if (wasAlreadyRinging) {
      logger.log('[Alarm] Already ringing, but still triggering callback for UI sync');
      // Just trigger callback to ensure UI is updated
      if (this.onAlarmTriggeredCallback) {
        logger.log('[Alarm] Triggering UI callback (sync)');
        this.onAlarmTriggeredCallback();
      }
      return;
    }

    this.alarmState = 'ringing';
    this.pendingAlarmFromNotification = true;
    logger.log('[Alarm] State set to ringing');

    // Tell the server the squat screen is showing so it stops re-alerting
    // (Problem 43). Fire-and-forget so the alarm sound is not delayed.
    if (this.currentUserId) {
      updateUserDocument(this.currentUserId, {
        alarmAcknowledgedAt: Timestamp.now(),
      }).catch(error => {
        console.error('[Alarm] Error recording alarmAcknowledgedAt:', error);
      });
    }

    // Cancel repeat notifications since alarm was acknowledged
    await cancelAlarmRepeatNotifications();

    // The squat screen is showing, so the foreground loop sound takes over:
    // move today's remaining local ring-filler/backup notifications to their
    // next weekly occurrence (Problem 44). Fire-and-forget so the alarm
    // sound is not delayed.
    this.rescheduleLocalBackup().catch(error => {
      console.error('[Alarm] Error rescheduling local notifications on ack:', error);
    });

    // Play alarm sound
    await this.startAlarmSound();

    // Trigger callback to notify UI
    if (this.onAlarmTriggeredCallback) {
      logger.log('[Alarm] Triggering UI callback');
      this.onAlarmTriggeredCallback();
    }
  }

  /**
   * Resolve the configured alarm sound and start looping playback
   */
  private async startAlarmSound(): Promise<void> {
    // Get user settings for custom alarm sound
    let customSound: string | null = null;
    if (this.currentUserId) {
      logger.log('[Alarm] Getting user settings for userId:', this.currentUserId);
      try {
        const userData = await getUserDocument(this.currentUserId);
        customSound = userData?.settings?.customAlarmSound || null;
        logger.log('[Alarm] Custom sound:', customSound);
      } catch (error) {
        console.error('[Alarm] Error getting user settings:', error);
      }
    } else {
      console.warn('[Alarm] No currentUserId set');
    }

    logger.log('[Alarm] Playing alarm sound...');
    await audioService.playAlarmSound(customSound, true);
    logger.log('[Alarm] Alarm sound play requested');
  }

  /**
   * Restart the loop alarm sound if the alarm is ringing but no sound is
   * playing. The audio session can fail to activate while the app is still
   * transitioning to the foreground (Problem 42) — calling this once the app
   * is active recovers the sound.
   */
  async ensureAlarmSoundPlaying(): Promise<void> {
    if (this.alarmState !== 'ringing' || audioService.getIsPlaying()) {
      return;
    }
    logger.log('[Alarm] Alarm is ringing but sound is not playing — restarting sound');
    await this.startAlarmSound();
  }

  /**
   * Set callback for when alarm is triggered
   */
  setOnAlarmTriggered(callback: AlarmCallback): void {
    this.onAlarmTriggeredCallback = callback;
  }

  /**
   * Schedule alarm based on user settings.
   *
   * 鳴らし方の振り分け(requirements.md 3-1, progress.txt 33-3):
   * iOS 26以上かつ AlarmKit の許可が済んでいるときは AlarmKit で本体+予備
   * (次に鳴る1回分の30秒おき9件)を予約し、二重に鳴らさないよう Notifee の
   * アラーム通知は取り消す。それ以外(iOS 17〜25・未許可)は今の Notifee の
   * 予約を使い、AlarmKit 側に残っている予約があれば取り消す。AlarmKit の
   * 予約が失敗したときは、見逃しゼロ(CLAUDE.md ルール1)のため必ず Notifee
   * にフォールバックする。
   */
  async scheduleAlarm(config: AlarmConfig): Promise<boolean> {
    if (!config.alarmTime) {
      return false;
    }

    const title = i18n.t('notification.alarmTitle');
    const body = i18n.t('notification.alarmBody');

    if (shouldUseAlarmKit(isAlarmKitAvailable(), getAuthorizationState())) {
      try {
        await this.scheduleWithAlarmKit(config.alarmTime, config.alarmDays, title);
        // AlarmKit だけが鳴らす。Notifee 側に予約が残っていると二重に鳴るため
        // (requirements.md 3-1)、本体・リングフィラー・再通知・オフラインの
        // バックアップを一括で取り消す
        await cancelAllAlarmNotifications();
        // 次回のアプリ起動時に「時刻・曜日が変わっていないか」を比べられる
        // よう、今回本体を予約した時刻・曜日を端末内に保存する(progress.txt 33-4b)
        await this.saveLastAlarmKitMainSchedule(config.alarmTime, config.alarmDays);
        return true;
      } catch (error) {
        console.error(
          '[Alarm] AlarmKit scheduling failed, falling back to Notifee (見逃しゼロ):',
          error
        );
        // 失敗した回に本体・予備の一部だけが予約されている可能性があるため、
        // Notifee にフォールバックする前に取り消しておく
        this.cancelAlarmKitAlarmsIfPresent();
        await this.clearLastAlarmKitMainSchedule();
      }
    } else {
      // iOS 17〜25、または iOS 26以上で未許可。AlarmKit 側に前回分の予約が
      // 残っていれば(例: あとから許可を外された場合)取り消す
      this.cancelAlarmKitAlarmsIfPresent();
      await this.clearLastAlarmKitMainSchedule();
    }

    try {
      await scheduleAlarmNotification(config.alarmTime, config.alarmDays, title, body);
      return true;
    } catch (error) {
      console.error('Error scheduling alarm:', error);
      return false;
    }
  }

  /**
   * AlarmKit で本体(毎週繰り返し)と、次に鳴る1回分の予備(30秒おき9件)を
   * 予約する(requirements.md 3-1)。どちらかが失敗したら呼び出し側で Notifee
   * にフォールバックする
   */
  private async scheduleWithAlarmKit(
    alarmTime: string,
    alarmDays: number[],
    title: string
  ): Promise<void> {
    const [hourStr, minuteStr] = alarmTime.split(':');

    await scheduleMainAlarm({
      hour: parseInt(hourStr, 10),
      minute: parseInt(minuteStr, 10),
      weekdays: alarmDays,
      title,
      soundName: ALARM_KIT_SOUND_NAME,
    });

    const baseDate = computeNextAlarmOccurrenceMs(alarmTime, alarmDays, Date.now());
    await scheduleBackupAlarms({
      baseDate,
      title,
      soundName: ALARM_KIT_SOUND_NAME,
    });
  }

  /**
   * AlarmKit 側に残っている予約があれば一括で取り消す。ネイティブ未対応
   * (iOS 26未満・未ビルド)のときは何もしない。取り消し自体の失敗は
   * (フォールバック処理を止めないよう)ログのみに留める
   */
  private cancelAlarmKitAlarmsIfPresent(): void {
    if (!isAlarmKitAvailable()) {
      return;
    }
    try {
      cancelAllAlarms();
    } catch (error) {
      console.error('[Alarm] Error cancelling AlarmKit alarms:', error);
    }
  }

  /**
   * Cancel all scheduled alarms
   */
  async cancelAlarm(): Promise<void> {
    await cancelAllAlarmNotifications();
  }

  /**
   * Stop the currently playing alarm
   */
  async stopAlarm(): Promise<void> {
    this.alarmState = 'idle';
    this.pendingAlarmFromNotification = false;
    await audioService.stopAlarmSound();
    await cancelAlarmRepeatNotifications();
    await dismissAllNotifications();

    // Re-schedule the local backup notifications: the alarm was handled, so
    // this week's backup (alarm time + 1 min) must not fire — rescheduling
    // moves every backup to its next occurrence
    await this.rescheduleLocalBackup();
  }

  /**
   * Re-schedule local backup notifications from the saved user settings.
   *
   * AlarmKit 使用時(requirements.md 3-1, progress.txt 33-4)は、本体(毎週
   * の繰り返し。Schedule.relative)が既に予約済みであれば、予備(次に鳴る
   * 1回分の30秒おき9件)だけを取り消して組み直す(無駄な取り消し・再予約を
   * 避ける)。本体が見つからない場合、または予備の取り消し・再予約が
   * 失敗した場合は this.scheduleAlarm() で本体ごと組み直し、33-3 の安全網
   * (AlarmKit が失敗したら Notifee にフォールバックする)に乗せる
   * (見逃しゼロ。CLAUDE.md ルール1)。それ以外(iOS 17〜25・未許可)は今まで
   * 通り Notifee の予約を丸ごと組み直す。
   */
  private async rescheduleLocalBackup(): Promise<void> {
    if (!this.currentUserId) {
      return;
    }

    try {
      const userData = await getUserDocument(this.currentUserId);
      const alarmTime = userData?.settings?.alarmTime;
      if (!alarmTime) {
        return;
      }
      const alarmDays: number[] = userData?.settings?.alarmDays || [];
      const customAlarmSound: string | null = userData?.settings?.customAlarmSound || null;

      if (shouldUseAlarmKit(isAlarmKitAvailable(), getAuthorizationState())) {
        await this.rescheduleAlarmKitBackupOnly(alarmTime, alarmDays, customAlarmSound);
        return;
      }

      await this.scheduleAlarm({ alarmTime, alarmDays, customAlarmSound });
    } catch (error) {
      console.error('[Alarm] Error rescheduling local backup:', error);
    }
  }

  /**
   * AlarmKit の予備(30秒おき9件)だけを取り消して、次に鳴る1回分を組み直す
   * (requirements.md 3-1)。スクワット完了・寝坊確定・アプリ起動のたびに
   * 呼ばれる想定。
   *
   * 見逃しゼロ(CLAUDE.md ルール1)の安全網: 本体(kind: 'main')が見当たら
   * ない場合、または予備の取り消し・再予約が失敗した場合は、呼び出し元の
   * 処理は止めずに this.scheduleAlarm() で本体ごと組み直す。scheduleAlarm
   * は AlarmKit が失敗すれば Notifee にフォールバックするため(33-3)、
   * 「予備だけ直そうとして結局何も予約されない」状態を防ぐ。
   */
  private async rescheduleAlarmKitBackupOnly(
    alarmTime: string,
    alarmDays: number[],
    customAlarmSound: string | null
  ): Promise<void> {
    const fallbackToFullReschedule = async (): Promise<void> => {
      await this.scheduleAlarm({ alarmTime, alarmDays, customAlarmSound });
    };

    if (!this.hasAlarmKitMainAlarm()) {
      console.warn(
        '[Alarm] AlarmKit main alarm not found when rescheduling backup — falling back to a full reschedule (見逃しゼロ)'
      );
      await fallbackToFullReschedule();
      return;
    }

    try {
      cancelBackupAlarms();
      // 必ず未来の日時にする(今回分の予備を再び予約しない)
      const baseDate = computeNextAlarmOccurrenceMs(alarmTime, alarmDays, Date.now());
      const title = i18n.t('notification.alarmTitle');
      await scheduleBackupAlarms({
        baseDate,
        title,
        soundName: ALARM_KIT_SOUND_NAME,
      });
    } catch (error) {
      console.error(
        '[Alarm] Error cancelling/rescheduling AlarmKit backup alarms — falling back to a full reschedule (見逃しゼロ):',
        error
      );
      await fallbackToFullReschedule();
    }
  }

  /**
   * AlarmKit に本体(kind: 'main')の予約が残っているかを確認する。
   * listAlarms() 自体が失敗した場合は不明なため、安全側(本体ごと組み直す)
   * に倒して false を返す。
   */
  private hasAlarmKitMainAlarm(): boolean {
    try {
      return listAlarms().some(alarm => alarm.kind === 'main');
    } catch (error) {
      console.error('[Alarm] Error checking for an existing AlarmKit main alarm:', error);
      return false;
    }
  }

  /**
   * Re-schedule the alarm when the app launches (requirements.md 3-1,
   * progress.txt 33-4b)。
   *
   * AlarmKit を使う端末で、前回本体(kind: 'main')を予約したときの起床
   * 時刻・曜日が今回と同じで、かつ本体がまだ残っていれば、予備
   * (30秒おき9件)だけを組み直す(無駄な本体の取り消し・再予約を避ける)。
   * 時刻・曜日が変わった、本体が無い、保存した前回値が無い/読めない
   * ときは、今までどおり this.scheduleAlarm() で本体ごと組み直す(失敗
   * すれば Notifee にフォールバックする33-3の安全網に乗る。見逃しゼロ)。
   */
  async refreshOnLaunch(config: AlarmConfig): Promise<boolean> {
    if (!config.alarmTime) {
      return false;
    }

    if (shouldUseAlarmKit(isAlarmKitAvailable(), getAuthorizationState())) {
      const lastSchedule = await this.getLastAlarmKitMainSchedule();
      if (
        lastSchedule &&
        this.alarmKitScheduleMatches(lastSchedule, config.alarmTime, config.alarmDays) &&
        this.hasAlarmKitMainAlarm()
      ) {
        await this.rescheduleAlarmKitBackupOnly(
          config.alarmTime,
          config.alarmDays,
          config.customAlarmSound
        );
        return true;
      }
    }

    return this.scheduleAlarm(config);
  }

  /**
   * 今回 AlarmKit の本体を予約した起床時刻・曜日を端末内(AsyncStorage)に
   * 保存する。保存に失敗しても、次回起動時は「前回値が読めない」扱いで
   * 本体ごと組み直す安全側に倒れるだけなので、ログのみに留める
   */
  private async saveLastAlarmKitMainSchedule(
    alarmTime: string,
    alarmDays: number[]
  ): Promise<void> {
    try {
      const value: AlarmKitMainSchedule = { alarmTime, alarmDays };
      await AsyncStorage.setItem(ALARM_KIT_LAST_MAIN_SCHEDULE_KEY, JSON.stringify(value));
    } catch (error) {
      console.error('[Alarm] Error saving the last AlarmKit main schedule:', error);
    }
  }

  /**
   * 保存した前回の AlarmKit 本体の予約値を消す(Notifee に切り替えたとき・
   * AlarmKit の予約を取り消したとき)。失敗してもログのみに留める
   */
  private async clearLastAlarmKitMainSchedule(): Promise<void> {
    try {
      await AsyncStorage.removeItem(ALARM_KIT_LAST_MAIN_SCHEDULE_KEY);
    } catch (error) {
      console.error('[Alarm] Error clearing the last AlarmKit main schedule:', error);
    }
  }

  /**
   * 保存した前回の AlarmKit 本体の予約値を読む。無い・壊れている・読み
   * 出しに失敗したときは null(=前回値が無い/読めない扱い。安全側に倒れて
   * 呼び出し元は本体ごと組み直す)
   */
  private async getLastAlarmKitMainSchedule(): Promise<AlarmKitMainSchedule | null> {
    try {
      const raw = await AsyncStorage.getItem(ALARM_KIT_LAST_MAIN_SCHEDULE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw);
      if (
        typeof parsed?.alarmTime === 'string' &&
        Array.isArray(parsed?.alarmDays) &&
        parsed.alarmDays.every((day: unknown) => typeof day === 'number')
      ) {
        return { alarmTime: parsed.alarmTime, alarmDays: parsed.alarmDays };
      }
      return null;
    } catch (error) {
      console.error('[Alarm] Error reading the last AlarmKit main schedule:', error);
      return null;
    }
  }

  /**
   * 保存した前回の予約値と今回の設定の時刻・曜日が同じかを比べる
   * (曜日の並び順の違いは無視する)
   */
  private alarmKitScheduleMatches(
    saved: AlarmKitMainSchedule,
    alarmTime: string,
    alarmDays: number[]
  ): boolean {
    if (saved.alarmTime !== alarmTime) {
      return false;
    }
    const sortedSaved = [...saved.alarmDays].sort((a, b) => a - b);
    const sortedCurrent = [...alarmDays].sort((a, b) => a - b);
    if (sortedSaved.length !== sortedCurrent.length) {
      return false;
    }
    return sortedSaved.every((day, index) => day === sortedCurrent[index]);
  }

  /**
   * Snooze the alarm for a specified number of minutes
   */
  async snoozeAlarm(minutes: number): Promise<void> {
    this.alarmState = 'snoozed';
    this.pendingAlarmFromNotification = false;
    await audioService.stopAlarmSound();
    await cancelAlarmRepeatNotifications();
    await dismissAllNotifications();

    // Schedule repeat notifications for snooze (will be handled by background handler)
    const title = i18n.t('notification.alarmTitle');
    const body = i18n.t('notification.alarmBody');
    await scheduleAlarmRepeatNotifications(title, body);
  }

  /**
   * Update alarm schedule with new settings
   */
  async updateAlarm(config: AlarmConfig): Promise<boolean> {
    await this.cancelAlarm();
    return this.scheduleAlarm(config);
  }

  /**
   * Check if alarm sound is currently playing
   */
  isAlarmPlaying(): boolean {
    return audioService.getIsPlaying();
  }

  /**
   * Trigger alarm from FCM notification
   * Called when FCM alarm notification is received
   */
  async triggerAlarmFromFCM(): Promise<void> {
    await this.handleAlarmTriggered();
  }

  /**
   * Check if we're within the alarm window (5 minutes from the alarm occurrence).
   * Judged by evaluateAlarmWindow: the alarm schedule itself (primary) plus the
   * server-recorded lastAlarmSentAt (secondary). Returns true if the squat
   * screen should be shown.
   */
  async checkAlarmWindow(): Promise<boolean> {
    if (!this.currentUserId) {
      logger.log('[Alarm] checkAlarmWindow: No userId');
      return false;
    }

    try {
      const userDocRef = doc(db, 'users', this.currentUserId);
      // Read from the server first: the server writes lastAlarmSentAt while the app is
      // terminated/backgrounded, so the local cache can be stale on icon launch / background
      // resume, causing this check to miss a live alarm window. Fall back to cache only if
      // the network read fails (offline), so we still surface the screen when possible.
      let userDoc;
      try {
        userDoc = await getDocFromServer(userDocRef);
      } catch (serverError) {
        logger.log(
          '[Alarm] checkAlarmWindow: server read failed, falling back to cache:',
          serverError
        );
        userDoc = await getDoc(userDocRef);
      }

      if (!userDoc.exists()) {
        logger.log('[Alarm] checkAlarmWindow: User document not found');
        return false;
      }

      const state = extractAlarmWindowState(userDoc.data());
      const withinWindow = evaluateAlarmWindow(state, Date.now());

      logger.log(
        '[Alarm] checkAlarmWindow: source=',
        userDoc.metadata?.fromCache ? 'cache' : 'server',
        'userId=',
        this.currentUserId,
        'alarmTime=',
        state.alarmTime,
        'hasLastAlarmSentAt=',
        state.lastAlarmSentAt !== null,
        'hasSquatCompletedAt=',
        state.squatCompletedAt !== null,
        'withinWindow=',
        withinWindow
      );

      return withinWindow;
    } catch (error) {
      console.error('[Alarm] checkAlarmWindow error:', error);
      return false;
    }
  }

  /**
   * Check alarm window and start loop alarm if within window
   * Call this when app comes to foreground
   */
  async checkAndStartAlarmIfNeeded(): Promise<boolean> {
    const shouldShowSquatScreen = await this.checkAlarmWindow();

    if (shouldShowSquatScreen) {
      // Start loop alarm
      this.pendingAlarmFromNotification = true;
      await this.handleAlarmTriggered();
      return true;
    }

    return false;
  }

  /**
   * Record squat completion in Firestore
   * Call this when user completes 10 squats
   */
  async recordSquatCompletion(): Promise<void> {
    if (!this.currentUserId) {
      console.warn('[Alarm] recordSquatCompletion: No userId');
      return;
    }

    // Decide the completion time first (this is the moment the squats were
    // actually finished), then fire the Firestore write without waiting for
    // it to reach the server. Offline (airplane mode), the updateDoc promise
    // can stay pending indefinitely, and a rejected write must never skip
    // stopAlarm either — both would leave the alarm ringing even though the
    // user finished the squats (Problem 67). The write keeps running in the
    // background; failures are only logged.
    updateUserDocument(this.currentUserId, {
      squatCompletedAt: Timestamp.now(),
    })
      .then(() => {
        logger.log('[Alarm] Squat completion recorded');
      })
      .catch(error => {
        console.error('[Alarm] Error recording squat completion:', error);
      });

    // Stop the alarm regardless of whether the write above has resolved yet
    await this.stopAlarm();
  }

  /**
   * Record alarm failure (squats not completed within the time limit) in Firestore
   * The server (checkSquatCompletion) posts the penalty tweet based on this record
   */
  async recordAlarmFailure(): Promise<void> {
    if (!this.currentUserId) {
      console.warn('[Alarm] recordAlarmFailure: No userId');
      return;
    }

    // Same reasoning as recordSquatCompletion (Problem 67): decide the
    // failure time first, then fire the write without waiting for it to
    // reach the server, and always stop the alarm regardless of whether the
    // write resolves, rejects, or stays pending (offline).
    updateUserDocument(this.currentUserId, {
      alarmFailedAt: Timestamp.now(),
    })
      .then(() => {
        logger.log('[Alarm] Alarm failure recorded');
      })
      .catch(error => {
        console.error('[Alarm] Error recording alarm failure:', error);
      });

    // Stop the alarm regardless of whether the write above has resolved yet
    await this.stopAlarm();
  }

  /**
   * Clean up resources
   */
  cleanup(): void {
    // NOTE: AppState listener is now managed by App.tsx
    this.isInitialized = false;
  }
}

// Export singleton instance
export const alarmService = new AlarmService();
