import React from 'react';
import { View, Text, TouchableOpacity, Linking, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { styles } from './setup/styles';

/**
 * AlarmKit 許可の案内画面(requirements.md 3-2 / 4-2・progress.txt 33-5)。
 *
 * iOS 26 以上で、初回設定のあとに設定アプリで AlarmKit の許可をオフにされた
 * (または許可されないまま残っている)場合に、起動時・復帰時に全画面で表示する。
 * 「アラームの許可が必要です」と設定アプリを開くボタンだけを置く
 * (この画面が出ている間も Notifee の通知で鳴るため、寝坊判定は防がれる。33-3)。
 *
 * 表示するかどうかの判定(iOS バージョン・許可状態)は App.tsx /
 * src/utils/appScreen.ts (needsAlarmPermissionNotice)が行う。この画面自体は
 * 判定を持たず、今の setup の部品・スタイル(src/screens/setup/styles.ts)を
 * そのまま使う(CLAUDE.md ルール2)。
 */
const AlarmPermissionNoticeScreen: React.FC = () => {
  const { t } = useTranslation();

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.stepContainer}>
          <View style={styles.titleContainer}>
            <Text style={styles.title}>{t('alarmPermission.title')}</Text>
          </View>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={() => Linking.openSettings()}
            activeOpacity={0.8}
          >
            <Text style={styles.primaryButtonText}>{t('alarmPermission.openSettingsButton')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

export default AlarmPermissionNoticeScreen;
