import React from 'react';
import { Text, StyleSheet } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/colors';

/**
 * Home screen notice reminding the user not to enable Airplane Mode while
 * sleeping (requirements.md 4-2, progress.txt 27-5b / Problem 67): without
 * a network connection, squat completion can't reach Firestore, so the
 * server counts the alarm as overslept even if the user squatted.
 *
 * Shown on every device/OS version (unlike SilentModeNoticeCard, which is
 * iOS 17〜25 only). Implemented as a separate component rather than adding
 * a prop to SilentModeNoticeCard so that component's existing condition and
 * tests stay untouched.
 */
export const AirplaneModeNoticeCard: React.FC = () => {
  const { t } = useTranslation();

  return (
    <Animated.View entering={FadeInUp.delay(150).duration(500).springify()} style={styles.card}>
      <Ionicons name="airplane-outline" size={16} color={Colors.textSecondary} />
      <Text style={styles.text}>{t('home.airplaneModeNotice')}</Text>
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
