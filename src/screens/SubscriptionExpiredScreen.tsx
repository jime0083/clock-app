import React, { useState } from 'react';
import { Alert, Linking, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PACKAGE_TYPE } from 'react-native-purchases';
import { useTranslation } from 'react-i18next';

import { TERMS_URL, PRIVACY_URL } from '@/constants/urls';
import { useSubscription } from '@/contexts/SubscriptionContext';
import { styles } from './setup/styles';
import { SubscriptionStep } from './setup/SubscriptionStep';

/**
 * Shown when setup is completed but the subscription is not active
 * (requirements.md 3-5 / 4-1 / 4-2: 課金切れ(管理者を除く)は、ログイン後は
 * 課金画面のみ)。見た目は初回設定⑤と同じ SubscriptionStep をそのまま使う
 * (CLAUDE.md rule 2: UIは極力変更しない)。
 *
 * Purchase/restore success flips SubscriptionContext.isSubscribed to true;
 * App.tsx's screen decision (src/utils/appScreen.ts) then switches away from
 * this screen on its own, so no local navigation is needed here.
 */
const SubscriptionExpiredScreen: React.FC = () => {
  const { t } = useTranslation();
  const { offerings, purchase, restore } = useSubscription();

  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'annual' | null>(null);
  const [isPurchasing, setIsPurchasing] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);

  const handlePurchase = async () => {
    if (!selectedPlan || !offerings?.availablePackages) {
      Alert.alert(t('common.error'), t('paywall.errorMessage'));
      return;
    }

    setIsPurchasing(true);
    try {
      const targetPackageType =
        selectedPlan === 'monthly' ? PACKAGE_TYPE.MONTHLY : PACKAGE_TYPE.ANNUAL;
      const fallbackIdentifier = selectedPlan === 'monthly' ? '$rc_monthly' : '$rc_annual';
      const pkg =
        offerings.availablePackages.find(p => p.packageType === targetPackageType) ??
        offerings.availablePackages.find(p => p.identifier === fallbackIdentifier);

      if (!pkg) {
        Alert.alert(t('common.error'), t('paywall.errorMessage'));
        return;
      }

      const success = await purchase(pkg);
      if (success) {
        Alert.alert(t('paywall.successTitle'), t('paywall.successMessage'));
      } else {
        Alert.alert(t('paywall.errorTitle'), t('paywall.errorMessage'));
      }
    } catch (error) {
      console.error('Purchase error:', error);
      Alert.alert(t('paywall.errorTitle'), t('paywall.errorMessage'));
    } finally {
      setIsPurchasing(false);
    }
  };

  const handleRestore = async () => {
    if (isRestoring || isPurchasing) return;

    setIsRestoring(true);
    try {
      const success = await restore();
      if (success) {
        Alert.alert(t('paywall.restoreSuccessTitle'), t('paywall.restoreSuccessMessage'));
      } else {
        Alert.alert(t('paywall.restoreFailTitle'), t('paywall.restoreFailMessage'));
      }
    } catch (error) {
      console.error('Restore error:', error);
      Alert.alert(t('paywall.restoreFailTitle'), t('paywall.restoreFailMessage'));
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <SubscriptionStep
          selectedPlan={selectedPlan}
          isPurchasing={isPurchasing}
          isRestoring={isRestoring}
          onSelectPlan={setSelectedPlan}
          onPurchase={handlePurchase}
          onRestore={handleRestore}
          onOpenTerms={() => Linking.openURL(TERMS_URL)}
          onOpenPrivacy={() => Linking.openURL(PRIVACY_URL)}
        />
      </ScrollView>
    </SafeAreaView>
  );
};

export default SubscriptionExpiredScreen;
