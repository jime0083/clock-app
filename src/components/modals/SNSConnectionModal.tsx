import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  Platform,
  Alert,
  ActivityIndicator,
  Switch,
  ScrollView,
} from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { Colors } from '@/constants/colors';
import { useXAuth } from '@/hooks/useXAuth';
import { useAuth } from '@/contexts/AuthContext';
import { useAutoPostConsent } from '@/hooks/useAutoPostConsent';
import { updateSNSConnection, updateUserSettings } from '@/services/userService';
import { SNSConnection, defaultSNSConnection } from '@/types/firestore';
import { XAccountConfirmStep } from '@/screens/setup/XAccountConfirmStep';
import { AutoPostConsentStep } from '@/screens/setup/AutoPostConsentStep';
import { SCREEN_HEIGHT } from '@/screens/setup/styles';

interface SNSConnectionModalProps {
  visible: boolean;
  onClose: () => void;
  currentConnection: SNSConnection | null;
  onConnectionChange: () => void;
  // 再連携(⑦→⑧)の⑧投稿の許可画面に表示する、今設定されているアラーム時刻(HH:mm)
  alarmTime: string;
}

// 設定からの再連携で通す内部ステップ(Problem 62 / 31-5)。
// status: 通常のSNS連携設定の表示。confirm: 初回⑦と同じアカウントの確認。
// consent: 初回⑧と同じ投稿の許可。
type ReconnectStep = 'status' | 'confirm' | 'consent';

export const SNSConnectionModal: React.FC<SNSConnectionModalProps> = ({
  visible,
  onClose,
  currentConnection,
  onConnectionChange,
  alarmTime,
}) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isConnecting, isDisconnecting, error, connection, connectX, disconnectX } = useXAuth();

  const isConnected = currentConnection?.connected ?? false;
  const username = currentConnection?.username;

  const [step, setStep] = useState<ReconnectStep>('status');
  const [isReverting, setIsReverting] = useState(false);
  // connectX() を呼ぶ前に settings.autoPostConsent=false を保存している間(下記
  // handleConnect)だけ true。この保存中は再連携ボタンを押せなくする
  const [isStartingReconnect, setIsStartingReconnect] = useState(false);
  // connectX() はすぐ Firestore に保存する作りのため、再連携を始める前の連携・
  // 投稿の許可を保持しておき、取り消し・失敗のときに戻す(Problem 62 / 31-5)
  const previousConnectionRef = useRef<SNSConnection>(defaultSNSConnection);
  const previousConsentRef = useRef(false);

  // 寝坊時のX自動投稿のオプトアウト（設定でON/OFF・Problem 55）。
  // 読み込み・保存の処理は MenuDrawer と共通（Problem 57 / 31-4）
  const { enabled: autoPostEnabled, toggle: handleToggleAutoPost } = useAutoPostConsent({
    uid: user?.uid,
    active: visible,
  });

  // モーダルを開き直したときは常に通常表示に戻す(前回のセッションで途中の状態が
  // 残らないための保険。取り消し時の実際の巻き戻しは handleRequestClose で行う)
  useEffect(() => {
    if (visible) {
      setStep('status');
    }
  }, [visible]);

  // 再連携の開始(⑥の認可)。connectX はすぐ Firestore に保存する作りのため、
  // 呼ぶ前に今の連携・投稿の許可を保持しておく(取り消し・失敗時に戻すため)。
  // さらに connectX を呼ぶ前に settings.autoPostConsent を false に保存しておく
  // (Problem 62): こうしておけば、⑦・⑧の途中でアプリを強制終了して
  // onRequestClose すら呼ばれなくても、許可を聞き直さないまま新しいアカウントに
  // 投稿の許可が引き継がれることがない。この保存自体が失敗した場合は connectX を
  // 呼ばずに何も変えない
  const handleConnect = async () => {
    if (!user?.uid) return;

    const previousConnection = currentConnection ?? defaultSNSConnection;
    const previousConsent = autoPostEnabled;
    previousConnectionRef.current = previousConnection;
    previousConsentRef.current = previousConsent;

    setIsStartingReconnect(true);
    try {
      await updateUserSettings(user.uid, { autoPostConsent: false });
    } catch {
      Alert.alert(t('common.error'), t('autoPost.updateError'));
      setIsStartingReconnect(false);
      return;
    }
    setIsStartingReconnect(false);

    const success = await connectX();
    if (success) {
      setStep('confirm');
      return;
    }

    // connectX が失敗・取り消しになった場合は、上で false にした許可を
    // 旧の値に戻す(connectX は失敗時に連携そのものには触れないため、戻すのは
    // 投稿の許可のみでよい)
    try {
      await updateUserSettings(user.uid, { autoPostConsent: previousConsent });
    } catch {
      Alert.alert(t('common.error'), t('autoPost.updateError'));
    }
  };

  const handleDisconnect = () => {
    Alert.alert(t('sns.disconnectConfirm'), t('sns.disconnectConfirmMessage'), [
      {
        text: t('common.cancel'),
        style: 'cancel',
      },
      {
        text: t('sns.disconnect'),
        style: 'destructive',
        onPress: async () => {
          const connectionToRevoke = currentConnection ?? defaultSNSConnection;
          const success = await disconnectX(connectionToRevoke);
          if (success) {
            onConnectionChange();
            Alert.alert(t('sns.disconnect'), t('sns.disconnectSuccess'));
          }
        },
      },
    ]);
  };

  // 初回⑦「別のアカウントにする」と同じ: ⑥の認可をやり直す。取り消し・失敗では
  // useXAuth の connection が更新されないため、⑦には直前の(保存済みの)アカウントの
  // まま表示される(31-3 と同じ動き)
  const handleChangeAccount = async () => {
    await connectX();
  };

  // ⑦「このアカウントで連携」→ ⑧投稿の許可へ
  const handleConfirmAccount = () => {
    setStep('consent');
  };

  // ⑧「許可する」/「許可しない」: 新しいアカウントのまま確定し、選んだ値を保存する
  const handleConsent = async (agreed: boolean) => {
    if (!user?.uid) return;
    try {
      await updateUserSettings(user.uid, { autoPostConsent: agreed });
      setStep('status');
      onConnectionChange();
      Alert.alert(t('sns.connected'), t('sns.connectSuccess'));
    } catch {
      Alert.alert(t('common.error'), t('autoPost.updateError'));
    }
  };

  // ⑦・⑧の途中でモーダルを閉じた(取り消した)ときは、保持していた旧連携・旧の
  // 投稿の許可に戻してから閉じる(Problem 62 / 31-5)。戻しの保存も失敗したらエラーを出す。
  // 通常表示(status)からの閉じるはそのまま onClose を呼ぶ
  const handleRequestClose = useCallback(() => {
    if (step === 'status' || !user?.uid) {
      onClose();
      return;
    }

    setIsReverting(true);
    (async () => {
      try {
        await updateSNSConnection(user.uid, 'x', previousConnectionRef.current);
        await updateUserSettings(user.uid, { autoPostConsent: previousConsentRef.current });
      } catch {
        Alert.alert(t('common.error'), t('autoPost.updateError'));
      } finally {
        setIsReverting(false);
        setStep('status');
        onConnectionChange();
        onClose();
      }
    })();
  }, [step, user, onClose, onConnectionChange, t]);

  const isLoading = isConnecting || isDisconnecting || isStartingReconnect;

  if (!visible) return null;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={handleRequestClose}>
      <View style={styles.overlay}>
        <Animated.View
          entering={FadeIn.duration(200)}
          exiting={FadeOut.duration(200)}
          style={styles.backdrop}
        >
          <Pressable
            testID="sns-modal-backdrop"
            style={StyleSheet.absoluteFill}
            onPress={handleRequestClose}
          />
        </Animated.View>
        <Animated.View
          entering={SlideInDown.springify().damping(20)}
          exiting={SlideOutDown.duration(200)}
          style={[styles.modal, { maxHeight: SCREEN_HEIGHT * 0.85 }]}
        >
          <View style={styles.handle} />
          <ScrollView showsVerticalScrollIndicator={false}>
            {step === 'confirm' ? (
              <XAccountConfirmStep
                username={connection?.username ?? null}
                profileImageUrl={connection?.profileImageUrl ?? null}
                isBusy={isConnecting || isReverting}
                onConfirm={handleConfirmAccount}
                onChangeAccount={handleChangeAccount}
              />
            ) : step === 'consent' ? (
              <AutoPostConsentStep
                alarmTime={alarmTime}
                onAgree={() => handleConsent(true)}
                onDecline={() => handleConsent(false)}
              />
            ) : (
              <>
                <Text style={styles.title}>{t('settings.snsConnection')}</Text>
                <Text style={styles.subtitle}>{t('sns.description')}</Text>

                {/* Connection Status */}
                <View style={styles.statusContainer}>
                  <View style={styles.statusHeader}>
                    <View style={styles.xLogoContainer}>
                      <Text style={styles.xLogo}>𝕏</Text>
                    </View>
                    <View style={styles.statusInfo}>
                      <Text style={styles.statusLabel}>{t('sns.connectionStatus')}</Text>
                      {isConnected ? (
                        <Text style={styles.connectedText}>
                          {t('sns.connectedAs', { username })}
                        </Text>
                      ) : (
                        <Text style={styles.disconnectedText}>{t('sns.disconnect')}</Text>
                      )}
                    </View>
                    <View
                      style={[
                        styles.statusIndicator,
                        isConnected ? styles.statusConnected : styles.statusDisconnected,
                      ]}
                    />
                  </View>
                </View>

                {/* Auto-post opt-out toggle (shown when X is connected) */}
                {isConnected && (
                  <View style={styles.autoPostRow}>
                    <Text style={styles.autoPostLabel}>{t('autoPost.settingLabel')}</Text>
                    <Switch
                      value={autoPostEnabled}
                      onValueChange={handleToggleAutoPost}
                      trackColor={{ false: Colors.cardBorder, true: Colors.primary }}
                    />
                  </View>
                )}

                {/* Error Message */}
                {error && (
                  <View style={styles.errorContainer}>
                    <Ionicons name="alert-circle" size={16} color={Colors.error} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                )}

                {/* Action Button */}
                {isConnected ? (
                  <Pressable
                    onPress={handleDisconnect}
                    style={[styles.actionButton, styles.disconnectButton]}
                    disabled={isLoading}
                  >
                    {isDisconnecting ? (
                      <ActivityIndicator size="small" color={Colors.error} />
                    ) : (
                      <>
                        <Ionicons name="unlink" size={20} color={Colors.error} />
                        <Text style={styles.disconnectButtonText}>{t('sns.disconnect')}</Text>
                      </>
                    )}
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={handleConnect}
                    style={[styles.actionButton, styles.connectButton]}
                    disabled={isLoading}
                  >
                    {isConnecting || isStartingReconnect ? (
                      <ActivityIndicator size="small" color={Colors.textInverse} />
                    ) : (
                      <>
                        <Text style={styles.xLogoButton}>𝕏</Text>
                        <Text style={styles.connectButtonText}>{t('sns.connectX')}</Text>
                      </>
                    )}
                  </Pressable>
                )}

                {/* Close Button */}
                <Pressable onPress={handleRequestClose} style={styles.closeButton}>
                  <Text style={styles.closeButtonText}>{t('common.close')}</Text>
                </Pressable>
              </>
            )}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: Colors.overlay,
  },
  modal: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 24,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
    paddingTop: 12,
  },
  autoPostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingVertical: 8,
  },
  autoPostLabel: {
    flex: 1,
    fontSize: 15,
    color: Colors.textPrimary,
    marginRight: 12,
  },
  handle: {
    width: 40,
    height: 4,
    backgroundColor: Colors.cardBorder,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 20,
  },
  statusContainer: {
    backgroundColor: Colors.backgroundTertiary,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  xLogoContainer: {
    width: 48,
    height: 48,
    backgroundColor: Colors.textPrimary,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  xLogo: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.textInverse,
  },
  statusInfo: {
    flex: 1,
    marginLeft: 12,
  },
  statusLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  connectedText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.success,
  },
  disconnectedText: {
    fontSize: 15,
    fontWeight: '500',
    color: Colors.textTertiary,
  },
  statusIndicator: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  statusConnected: {
    backgroundColor: Colors.success,
  },
  statusDisconnected: {
    backgroundColor: Colors.textTertiary,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.error + '15',
    padding: 12,
    borderRadius: 10,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 13,
    color: Colors.error,
    marginLeft: 8,
    flex: 1,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  connectButton: {
    backgroundColor: Colors.textPrimary,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  disconnectButton: {
    backgroundColor: Colors.error + '15',
    borderWidth: 1,
    borderColor: Colors.error + '30',
  },
  xLogoButton: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.textInverse,
    marginRight: 8,
  },
  connectButtonText: {
    color: Colors.textInverse,
    fontSize: 16,
    fontWeight: '600',
  },
  disconnectButtonText: {
    color: Colors.error,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  closeButton: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: Colors.backgroundTertiary,
  },
  closeButtonText: {
    color: Colors.textSecondary,
    fontSize: 16,
    fontWeight: '500',
  },
});
