import React, { useEffect, useState, useCallback, useRef } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';

// i18n initialization
import i18n, { loadSavedLanguage, hasLanguageBeenSelected } from '@/locales';

// Prevent the splash screen from auto-hiding
SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore errors (e.g., if already hidden)
});

// Services
import { initializeOfflineService } from '@/services/offlineService';
import { getUserDocument, updateUserSettings } from '@/services/userService';
import { alarmService } from '@/services/alarmService';
import {
  evaluateAlarmWindow,
  extractAlarmWindowState,
  AlarmWindowState,
} from '@/services/alarmWindow';
import { db } from '@/services/firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  scheduleSuccessNotification,
  scheduleFailureNotification,
} from '@/services/notificationService';
import {
  initializeFCM,
  setForegroundMessageHandler,
  setNotificationOpenedHandler,
  getInitialNotification,
} from '@/services/fcmService';
import { isAlarmKitAvailable, getAuthorizationState } from './modules/alarm-kit/src';

// Contexts
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { SubscriptionProvider, useSubscription } from '@/contexts/SubscriptionContext';

// Screens
import LoadingScreen from '@/screens/LoadingScreen';
import LanguageSelectionScreen from '@/screens/LanguageSelectionScreen';
import LoginScreen from '@/screens/LoginScreen';
import SetupScreen from '@/screens/SetupScreen';
import HomeScreen from '@/screens/HomeScreen';
import SquatMeasureScreen from '@/screens/SquatMeasureScreen';
import SubscriptionExpiredScreen from '@/screens/SubscriptionExpiredScreen';
import AlarmPermissionNoticeScreen from '@/screens/AlarmPermissionNoticeScreen';
import { logger } from '@/utils/logger';
import { getScreenToShow, AppInitState } from '@/utils/appScreen';

export type RootStackParamList = {
  Loading: undefined;
  LanguageSelection: undefined;
  Login: undefined;
  Setup: undefined;
  Home: undefined;
  SquatMeasure: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

const AppNavigator: React.FC = () => {
  const { isInitialized, isAuthenticated, isLoading, user } = useAuth();
  const {
    isSubscribed,
    isLoading: isSubscriptionLoading,
    refreshSubscriptionStatus,
  } = useSubscription();
  const [isSetupCompleted, setIsSetupCompleted] = useState<boolean | null>(null);
  const [isCheckingSetup, setIsCheckingSetup] = useState(false);
  const [appInitState, setAppInitState] = useState<AppInitState>('loading');
  const [isAlarmRinging, setIsAlarmRinging] = useState(false);
  // AlarmKit の許可状態(requirements.md 3-2 / progress.txt 33-5)。iOS 26 未満・
  // Android では isAlarmKitAvailable() が false のため案内画面は出ない。
  // getAuthorizationState() は同期呼び出しなので、マウント時・フォアグラウンド
  // 復帰時に取り直して再描画する(設定アプリで許可を変えて戻ってきた場合に
  // 反映するため)。
  const [needsAlarmPermissionNotice, setNeedsAlarmPermissionNotice] = useState(
    () => isAlarmKitAvailable() && getAuthorizationState() !== 'authorized'
  );
  const alarmInitializedRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);
  // Mirror isAlarmRinging into a ref so long-lived callbacks (snapshot
  // listener, heartbeat timer, AppState handler) never see a stale value
  const isAlarmRingingRef = useRef(false);
  // Latest alarm-window inputs from the user document (kept fresh by onSnapshot)
  const alarmWindowStateRef = useRef<AlarmWindowState | null>(null);

  useEffect(() => {
    isAlarmRingingRef.current = isAlarmRinging;
  }, [isAlarmRinging]);

  // Single trigger point for the squat screen (Problem 40): evaluates the
  // alarm window from the latest known user data and turns the screen ON.
  // It only ever transitions OFF via squat completion/failure/close handlers.
  const maybeTriggerAlarm = useCallback(async (source: string) => {
    const state = alarmWindowStateRef.current;
    if (!state || isAlarmRingingRef.current) return;
    if (!evaluateAlarmWindow(state, Date.now())) return;

    logger.log('[App] Alarm window open, showing squat screen (source:', source, ')');
    isAlarmRingingRef.current = true;
    try {
      await alarmService.triggerAlarmFromFCM();
    } catch (error) {
      console.error('[App] Error starting alarm sound:', error);
    }
    // Show the squat screen even if the sound failed — squat detection must
    // never be missed (CLAUDE.md rule 1)
    setIsAlarmRinging(true);
  }, []);

  // Initialize app (check language selection)
  useEffect(() => {
    const initializeApp = async () => {
      try {
        // Load saved language preference
        await loadSavedLanguage();

        // Check if language has been selected before
        const languageSelected = await hasLanguageBeenSelected();

        if (!languageSelected) {
          setAppInitState('language_selection');
        } else {
          setAppInitState('ready');
        }
      } catch (error) {
        console.error('Error initializing app:', error);
        setAppInitState('ready');
      }
    };

    initializeApp();
  }, []);

  // Listen for app state changes (background -> foreground)
  // This is the single source of truth for AppState handling - alarmService no longer has its own listener
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      const isResuming =
        appStateRef.current.match(/inactive|background/) && nextAppState === 'active';

      // Re-check the AlarmKit authorization on resume (requirements.md 3-2 /
      // progress.txt 33-5): catches the user granting/revoking it via the
      // Settings app and coming back (e.g. from this screen's "open settings"
      // button), without waiting for the next app restart.
      if (isResuming) {
        setNeedsAlarmPermissionNotice(
          isAlarmKitAvailable() && getAuthorizationState() !== 'authorized'
        );
      }

      // Re-check the subscription status on resume (requirements.md 3-5 /
      // progress.txt 32-2), so a lapsed subscription (or a purchase made
      // elsewhere) is caught without waiting for the next app restart.
      if (isResuming && isAuthenticated) {
        refreshSubscriptionStatus();
      }

      // Re-evaluate the alarm window whenever we come back to the foreground.
      // The schedule-based evaluation works off the cached user data, so this
      // shows the squat screen instantly without waiting for the network.
      if (isResuming && isAuthenticated && user?.uid && isSetupCompleted) {
        logger.log('[App] App returned to foreground, evaluating alarm window');
        maybeTriggerAlarm('foreground');
        // The audio session can fail to activate while the app was still
        // transitioning (Problem 42) — restart the loop sound if needed
        alarmService.ensureAlarmSoundPlaying();
      }
      appStateRef.current = nextAppState;
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, [isAuthenticated, user?.uid, isSetupCompleted, maybeTriggerAlarm, refreshSubscriptionStatus]);

  // Watch the user document in realtime (Problem 40): any change — the server
  // sending a new alarm (lastAlarmSentAt), a squat completion, or an alarm
  // settings change — re-evaluates the window. Combined with the heartbeat
  // below, the squat screen is guaranteed on every path: cold start (initial
  // snapshot), background resume (re-sync + AppState), and foreground (FCM
  // handler or, if FCM fails, the heartbeat as time passes the alarm time).
  useEffect(() => {
    if (!(isAuthenticated && user?.uid && isSetupCompleted)) {
      alarmWindowStateRef.current = null;
      return;
    }

    const unsubscribe = onSnapshot(
      doc(db, 'users', user.uid),
      snapshot => {
        alarmWindowStateRef.current = extractAlarmWindowState(snapshot.data());
        maybeTriggerAlarm(snapshot.metadata.fromCache ? 'snapshot-cache' : 'snapshot-server');
      },
      error => {
        console.error('[App] User document listener error:', error);
      }
    );

    // Heartbeat: the window can open purely by time passing (e.g. the FCM
    // notification was not delivered while the app stayed in the foreground).
    // Also restarts the loop sound if a previous start failed (Problem 42).
    const heartbeat = setInterval(() => {
      maybeTriggerAlarm('heartbeat');
      alarmService.ensureAlarmSoundPlaying();
    }, 20 * 1000);

    return () => {
      unsubscribe();
      clearInterval(heartbeat);
    };
  }, [isAuthenticated, user?.uid, isSetupCompleted, maybeTriggerAlarm]);

  // Initialize alarm service and FCM when user is authenticated
  useEffect(() => {
    let foregroundUnsubscribe: (() => void) | null = null;
    let notificationOpenedUnsubscribe: (() => void) | null = null;

    const initAlarmAndFCM = async () => {
      if (!user?.uid || alarmInitializedRef.current) return;

      alarmInitializedRef.current = true;

      // Set callback for when alarm is triggered
      alarmService.setOnAlarmTriggered(() => {
        setIsAlarmRinging(true);
      });

      // Initialize alarm service
      await alarmService.initialize(user.uid);

      // Initialize FCM
      await initializeFCM(user.uid);

      // Keep the user's timezone up to date for server-side alarm checks
      // (covers existing users and travel across timezones)
      try {
        await updateUserSettings(user.uid, {
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        });
      } catch (error) {
        console.error('[App] Error saving timezone:', error);
      }

      // Handle foreground messages
      foregroundUnsubscribe = setForegroundMessageHandler(async message => {
        logger.log('Foreground message:', message);
        if (message.data?.type === 'alarm') {
          // Trigger alarm sound and show squat screen
          await alarmService.triggerAlarmFromFCM();
          setIsAlarmRinging(true);
        }
      });

      // Handle notification opened (app in background)
      notificationOpenedUnsubscribe = setNotificationOpenedHandler(async message => {
        logger.log('Notification opened:', message);
        if (message.data?.type === 'alarm') {
          // Trigger alarm sound and show squat screen
          await alarmService.triggerAlarmFromFCM();
          setIsAlarmRinging(true);
        }
      });

      // Check if app was opened from notification
      const initialNotification = await getInitialNotification();
      if (initialNotification?.data?.type === 'alarm') {
        // Trigger alarm sound and show squat screen
        await alarmService.triggerAlarmFromFCM();
        setIsAlarmRinging(true);
      }

      // Check if there's a pending alarm from notification launch
      if (alarmService.hasPendingAlarm()) {
        setIsAlarmRinging(true);
      }

      // NOTE: the alarm-window check on launch/resume is handled by the
      // realtime user-document watcher + heartbeat effect above (Problem 40)
    };

    if (isAuthenticated && user?.uid && isSetupCompleted) {
      initAlarmAndFCM();
    }

    return () => {
      if (foregroundUnsubscribe) foregroundUnsubscribe();
      if (notificationOpenedUnsubscribe) notificationOpenedUnsubscribe();
    };
  }, [isAuthenticated, user?.uid, isSetupCompleted]);

  // Handle squat measurement completion
  const handleSquatComplete = useCallback(async (success: boolean, squatCount: number) => {
    if (success) {
      // Record squat completion to Firestore (this also stops the alarm)
      await alarmService.recordSquatCompletion();
      await scheduleSuccessNotification(
        i18n.t('wakeup.successTitle'),
        i18n.t('notification.squatConfirmed')
      );
    } else {
      // Record failure; the server posts the penalty tweet based on this record
      await alarmService.recordAlarmFailure();
      await scheduleFailureNotification(
        i18n.t('wakeup.failureTitle'),
        i18n.t('notification.oversleepPosted')
      );
    }
    setIsAlarmRinging(false);

    // Clear pending alarm flag
    alarmService.clearPendingAlarm();
  }, []);

  // Handle squat screen close (without completing)
  const handleSquatClose = useCallback(async () => {
    await alarmService.stopAlarm();
    setIsAlarmRinging(false);
    alarmService.clearPendingAlarm();
  }, []);

  const handleLanguageSelectionComplete = useCallback(() => {
    setAppInitState('ready');
  }, []);

  const checkSetupStatus = useCallback(async () => {
    if (!user?.uid) {
      setIsSetupCompleted(null);
      return;
    }

    setIsCheckingSetup(true);
    try {
      const userData = await getUserDocument(user.uid);
      setIsSetupCompleted(userData?.settings?.setupCompleted ?? false);
    } catch (error) {
      console.error('Error checking setup status:', error);
      setIsSetupCompleted(false);
    } finally {
      setIsCheckingSetup(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    if (isAuthenticated && user?.uid) {
      checkSetupStatus();
    } else {
      setIsSetupCompleted(null);
    }
  }, [isAuthenticated, user?.uid, checkSetupStatus]);

  const handleSetupComplete = useCallback(() => {
    setIsSetupCompleted(true);
    // Re-check AlarmKit authorization right away (requirements.md 3-2): the
    // initial-setup ③ step (progress.txt 33-6) may have just requested it,
    // so don't wait for the next foreground resume to pick that up.
    setNeedsAlarmPermissionNotice(
      isAlarmKitAvailable() && getAuthorizationState() !== 'authorized'
    );
  }, []);

  // Determine the actual screen to show (pure decision logic lives in
  // src/utils/appScreen.ts so it can be unit-tested without mocking every
  // dependency App.tsx pulls in — see progress.txt 32-2)
  const screenToShow = getScreenToShow({
    appInitState,
    isAuthInitialized: isInitialized,
    isAuthLoading: isLoading,
    isAuthenticated,
    isCheckingSetup,
    isSetupCompleted,
    isAlarmRinging,
    isSubscriptionLoading,
    isSubscribed,
    needsAlarmPermissionNotice,
  });

  // Determine if we're ready to show content (not loading state)
  const isReadyToShowContent = screenToShow !== 'loading';

  // Show LoadingScreen during app initialization
  if (!isReadyToShowContent) {
    return <LoadingScreen />;
  }

  // Show language selection screen (first launch only)
  if (screenToShow === 'language_selection') {
    return <LanguageSelectionScreen onComplete={handleLanguageSelectionComplete} />;
  }

  // Not authenticated - show login
  if (screenToShow === 'login') {
    return (
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
          animation: 'fade',
        }}
      >
        <Stack.Screen name="Login" component={LoginScreen} />
      </Stack.Navigator>
    );
  }

  // Authenticated but setup not completed - show setup
  if (screenToShow === 'setup') {
    return <SetupScreen onComplete={handleSetupComplete} />;
  }

  // If alarm is ringing, show squat measurement screen (always takes
  // priority over the subscription check — squat detection must never be
  // missed, CLAUDE.md rule 1)
  if (screenToShow === 'squat') {
    return <SquatMeasureScreen onComplete={handleSquatComplete} onClose={handleSquatClose} />;
  }

  // Setup completed but the subscription is not active (and the user is not
  // an admin — isSubscribed already covers that) - show the billing screen
  // only (requirements.md 3-5 / 4-1 / progress.txt 32-2)
  if (screenToShow === 'subscription_expired') {
    return <SubscriptionExpiredScreen />;
  }

  // AlarmKit's authorization was revoked (or never granted) after setup —
  // show the permission-notice screen only (requirements.md 3-2 / 4-2 /
  // progress.txt 33-5). Notifee keeps ringing in the meantime (33-3), so the
  // squat screen above still wins if an alarm is ringing right now.
  if (screenToShow === 'alarm_permission_notice') {
    return <AlarmPermissionNoticeScreen />;
  }

  // Authenticated, setup completed, and subscribed - show home
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'fade',
      }}
    >
      <Stack.Screen name="Home" component={HomeScreen} />
    </Stack.Navigator>
  );
};

// Wrapper component to show LoadingScreen while contexts initialize
const AppContent: React.FC = () => {
  const [isReady, setIsReady] = useState(false);
  const splashHiddenRef = useRef(false);

  // Hide native splash when LoadingScreen is ready to be displayed
  useEffect(() => {
    const hideSplashAndPrepare = async () => {
      // Hide native splash screen to show LoadingScreen
      if (!splashHiddenRef.current) {
        splashHiddenRef.current = true;
        try {
          await SplashScreen.hideAsync();
        } catch {
          // Ignore errors
        }
      }
      // Small delay to ensure LoadingScreen is rendered
      setTimeout(() => setIsReady(true), 50);
    };
    hideSplashAndPrepare();
  }, []);

  // Show LoadingScreen immediately while contexts initialize
  if (!isReady) {
    return <LoadingScreen />;
  }

  return (
    <AuthProvider>
      <SubscriptionProvider>
        <NavigationContainer>
          <AppNavigator />
          <StatusBar style="auto" />
        </NavigationContainer>
      </SubscriptionProvider>
    </AuthProvider>
  );
};

export default function App() {
  useEffect(() => {
    // Initialize offline service for network monitoring
    const unsubscribe = initializeOfflineService();
    return () => unsubscribe();
  }, []);

  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}
