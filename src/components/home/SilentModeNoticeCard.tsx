import React from 'react';
import { Text, StyleSheet, Platform } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/colors';
import { shouldShowSilentModeNotice } from '@/utils/alarmPlatform';
import { isAlarmKitAvailable } from '../../../modules/alarm-kit/src';

/**
 * Home screen notice shown only on iOS 17〜25, where alarms are delivered
 * via local notifications and do not ring while Silent Mode is on
 * (requirements.md 3-1 / 4-2, progress.txt 33-7a). Renders nothing on
 * iOS 26+ (AlarmKit rings through Silent Mode) and on Android.
 */
export const SilentModeNoticeCard: React.FC = () => {
  const { t } = useTranslation();

  if (!shouldShowSilentModeNotice(Platform.OS, isAlarmKitAvailable())) {
    return null;
  }

  return (
    <Animated.View entering={FadeInUp.delay(150).duration(500).springify()} style={styles.card}>
      <Ionicons name="notifications-off-outline" size={16} color={Colors.textSecondary} />
      <Text style={styles.text}>{t('home.silentModeNotice')}</Text>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundTertiary,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  text: {
    flex: 1,
    marginLeft: 8,
    fontSize: 13,
    color: Colors.textSecondary,
  },
});
