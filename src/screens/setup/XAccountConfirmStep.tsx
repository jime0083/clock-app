import React from 'react';
import { View, Text, TouchableOpacity, Image } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/colors';
import { styles } from './styles';

interface XAccountConfirmStepProps {
  // 連携した(しようとしている) X アカウントの @ユーザー名。取得できない場合は null
  username: string | null;
  // アイコン画像URL。無い場合は null(人型アイコンを表示する)
  profileImageUrl: string | null;
  // 確認・やり直しの処理中。true の間は両方のボタンを押せなくする
  isBusy?: boolean;
  // 「このアカウントで連携」
  onConfirm: () => void;
  // 「別のアカウントにする」(呼び出し側で⑥の認可をやり直す)
  onChangeAccount: () => void;
}

// 初回⑦ アカウントの確認画面(Problem 57 / 31-3)。
// 設定からの再連携(31-5)でも使い回せるよう、表示する値・処理は props で受け取り、
// 画面の中では Firestore を読まない。
export const XAccountConfirmStep: React.FC<XAccountConfirmStepProps> = ({
  username,
  profileImageUrl,
  isBusy = false,
  onConfirm,
  onChangeAccount,
}) => {
  const { t } = useTranslation();

  return (
    <View style={styles.stepContainer}>
      <View style={styles.consentIconContainer}>
        {profileImageUrl ? (
          <Image
            testID="x-account-confirm-avatar"
            source={{ uri: profileImageUrl }}
            style={styles.avatarImage}
          />
        ) : (
          <View testID="x-account-confirm-avatar-placeholder" style={styles.avatarImage}>
            <Ionicons name="person-circle" size={96} color={Colors.textTertiary} />
          </View>
        )}
      </View>

      <View style={styles.titleContainer}>
        <Text style={styles.title}>{t('accountConfirm.title')}</Text>
      </View>

      {username && (
        <Text style={styles.usernameText}>{t('accountConfirm.username', { username })}</Text>
      )}

      <TouchableOpacity
        style={[styles.primaryButton, isBusy && styles.buttonDisabled]}
        onPress={onConfirm}
        activeOpacity={0.8}
        disabled={isBusy}
      >
        <Text style={styles.primaryButtonText}>{t('accountConfirm.confirmButton')}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.skipButton}
        onPress={onChangeAccount}
        activeOpacity={0.7}
        disabled={isBusy}
      >
        <Text style={styles.skipButtonText}>{t('accountConfirm.changeAccountButton')}</Text>
      </TouchableOpacity>
    </View>
  );
};
