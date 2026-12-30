import { useState, useEffect, useCallback } from 'react';
import { Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { getUserDocument, updateUserSettings } from '@/services/userService';

interface UseAutoPostConsentOptions {
  // UID of the signed-in user. `undefined`/`null` disables load/toggle (not signed in yet).
  uid: string | null | undefined;
  // Whether this consumer is currently shown. Reloads the latest value each
  // time it becomes active (e.g. a modal/drawer opening), mirroring the
  // previous per-component effect in SNSConnectionModal.
  active: boolean;
}

interface UseAutoPostConsentResult {
  // settings.autoPostConsent
  enabled: boolean;
  // snsConnections.x.connected (read from the same document fetch)
  isXConnected: boolean;
  // Optimistically updates `enabled`, persists to Firestore, and reverts +
  // shows an error alert if the save fails (Problem 57 / 31-4).
  toggle: (value: boolean) => Promise<void>;
}

/**
 * Shared load/save logic for the "寝坊時のXへの自動投稿" (settings.autoPostConsent)
 * toggle, used by both SNSConnectionModal and MenuDrawer so the save-and-revert
 * behavior stays in one place (Problem 57 / 31-4).
 */
export const useAutoPostConsent = ({
  uid,
  active,
}: UseAutoPostConsentOptions): UseAutoPostConsentResult => {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState(false);
  const [isXConnected, setIsXConnected] = useState(false);

  useEffect(() => {
    const loadAutoPost = async () => {
      if (!active || !uid) return;
      try {
        const userDoc = await getUserDocument(uid);
        setEnabled(userDoc?.settings?.autoPostConsent ?? false);
        setIsXConnected(userDoc?.snsConnections?.x?.connected ?? false);
      } catch (err) {
        console.error('Error loading auto-post setting:', err);
      }
    };
    loadAutoPost();
  }, [active, uid]);

  const toggle = useCallback(
    async (value: boolean) => {
      if (!uid) return;
      setEnabled(value);
      try {
        await updateUserSettings(uid, { autoPostConsent: value });
      } catch (err) {
        console.error('Error updating auto-post setting:', err);
        setEnabled(!value); // revert on failure
        Alert.alert(t('common.error'), t('autoPost.updateError'));
      }
    },
    [uid, t]
  );

  return { enabled, isXConnected, toggle };
};
