import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, Linking, AppState, AppStateStatus } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/colors';
import { logger } from '@/utils/logger';
import {
  isAlarmKitAvailable,
  getAuthorizationState,
  requestAuthorization,
  AlarmKitAuthorizationState,
} from '../../../modules/alarm-kit/src';
import { styles } from './styles';

interface AlarmPermissionStepProps {
  // 許可済み(iOS 26+)、または「次へ」(iOS 17〜25)で④キャリブレーションへ進む
  onNext: () => void;
  // 「戻る」で②曜日へ戻る
  onBack: () => void;
}

/**
 * 初回③ アラームの許可/マナーモードの案内(requirements.md 3-2 / 4-2・progress.txt 33-6)。
 *
 * - iOS 26 以上(isAlarmKitAvailable): AlarmKit の説明と「許可する」。拒否された場合(・
 *   requestAuthorization() が例外を投げた場合も同じ扱い)は設定アプリへの案内を出し、
 *   許可されるまで④へ進めない(アプリの復帰時・「設定アプリを開く」から戻ってきたときに
 *   許可状態を取り直す)。すでに許可済みならこの画面は出さず自動的に④へ進む
 * - iOS 17〜25(および Android)、または iOS 26 以上なのに AlarmKit 側が 'unsupported' を
 *   返す異常時: マナーモードの案内(ホームの SilentModeNoticeCard と同じ文言
 *   home.silentModeNotice を流用)と「次へ」(setup.next を流用)。許可待ちのまま
 *   永久に進めなくなることを防ぐ
 *
 * 今の setup の部品・スタイル(src/screens/setup/styles.ts)のみを使う(CLAUDE.md ルール2)。
 */
export const AlarmPermissionStep: React.FC<AlarmPermissionStepProps> = ({ onNext, onBack }) => {
  const { t } = useTranslation();
  const isIOS26 = isAlarmKitAvailable();
  const [authState, setAuthState] = useState<AlarmKitAuthorizationState>(() =>
    isIOS26 ? getAuthorizationState() : 'unsupported'
  );
  const [isRequesting, setIsRequesting] = useState(false);
  const appStateRef = useRef(AppState.currentState);
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;

  // すでに許可済み(前に戻ってきた場合・設定アプリで許可された直後)なら
  // この画面を出さず自動的に④へ進む
  useEffect(() => {
    if (isIOS26 && authState === 'authorized') {
      onNextRef.current();
    }
  }, [isIOS26, authState]);

  // 「設定アプリを開く」から戻ってきた場合など、アプリの復帰時に許可状態を取り直す
  useEffect(() => {
    if (!isIOS26) return;

    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      const isResuming =
        appStateRef.current.match(/inactive|background/) && nextAppState === 'active';
      if (isResuming) {
        setAuthState(getAuthorizationState());
      }
      appStateRef.current = nextAppState;
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, [isIOS26]);

  const handleRequestPermission = async () => {
    setIsRequesting(true);
    try {
      const result = await requestAuthorization();
      setAuthState(result);
    } catch (error) {
      // requestAuthorization() が例外を投げた場合も「拒否」と同じ扱いにし、
      // 処理されない Promise の拒否のまま放置して進めなくなることを防ぐ(CLAUDE.md ルール1)
      logger.error('[AlarmPermissionStep] requestAuthorization failed', error);
      setAuthState('denied');
    } finally {
      setIsRequesting(false);
    }
  };

  const handleOpenSettings = () => {
    Linking.openSettings();
  };

  // iOS 17〜25(・Android)。または iOS 26 以上なのに AlarmKit 側が 'unsupported' を
  // 返す異常時: マナーモードの案内と「次へ」に倒し、許可待ちで永久に進めなくなることを防ぐ
  if (!isIOS26 || authState === 'unsupported') {
    return (
      <View style={styles.stepContainer}>
        <View style={styles.consentIconContainer}>
          <Ionicons name="notifications-off-outline" size={44} color={Colors.primary} />
        </View>
        <Text style={styles.description}>{t('home.silentModeNotice')}</Text>
        <TouchableOpacity style={styles.primaryButton} onPress={onNext} activeOpacity={0.8}>
          <Text style={styles.primaryButtonText}>{t('setup.next')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.skipButton} onPress={onBack} activeOpacity={0.7}>
          <Text style={styles.skipButtonText}>{t('common.back')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // iOS 26 以上・拒否された場合: 設定アプリへの案内。許可されるまで次へ進めない
  if (authState === 'denied') {
    return (
      <View style={styles.stepContainer}>
        <View style={styles.consentIconContainer}>
          <Ionicons name="alarm-outline" size={44} color={Colors.primary} />
        </View>
        <Text style={styles.description}>{t('alarmPermissionStep.deniedTitle')}</Text>
        <TouchableOpacity
          style={styles.primaryButton}
          onPress={handleOpenSettings}
          activeOpacity={0.8}
        >
          <Text style={styles.primaryButtonText}>{t('alarmPermission.openSettingsButton')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.skipButton} onPress={onBack} activeOpacity={0.7}>
          <Text style={styles.skipButtonText}>{t('common.back')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // iOS 26 以上・未許可(notDetermined): AlarmKit の説明と「許可する」
  return (
    <View style={styles.stepContainer}>
      <View style={styles.consentIconContainer}>
        <Ionicons name="alarm-outline" size={44} color={Colors.primary} />
      </View>
      <Text style={styles.description}>{t('alarmPermissionStep.description')}</Text>
      <TouchableOpacity
        style={[styles.primaryButton, isRequesting && styles.buttonDisabled]}
        onPress={handleRequestPermission}
        activeOpacity={0.8}
        disabled={isRequesting}
      >
        <Text style={styles.primaryButtonText}>{t('alarmPermissionStep.allowButton')}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.skipButton}
        onPress={onBack}
        activeOpacity={0.7}
        disabled={isRequesting}
      >
        <Text style={styles.skipButtonText}>{t('common.back')}</Text>
      </TouchableOpacity>
    </View>
  );
};
