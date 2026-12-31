/**
 * Pure screen-decision logic for App.tsx's AppNavigator.
 *
 * Kept outside the component (and outside React) so it can be unit-tested
 * directly, without needing to mock every native/Firebase dependency that
 * App.tsx pulls in (Firestore listeners, FCM, AlarmKit, etc.) just to
 * exercise this branching.
 *
 * Order of precedence (requirements.md 4-1, CLAUDE.md rule 1):
 * 1. App bootstrapping (language selection / auth loading / setup lookup).
 * 2. The 5-minute squat screen always wins once it is showing — squat
 *    detection must never be missed, so it is checked before the
 *    subscription-expired screen (progress.txt 32-2).
 * 3. Subscription-expired screen (requirements.md 3-5 / 4-1): once setup is
 *    completed, a user whose subscription is not active sees only the
 *    billing screen. `isSubscribed` already covers admins — see
 *    purchaseService.checkSubscriptionStatus, which treats adminUsers as
 *    subscribed — so no separate admin check is needed here.
 * 4. AlarmKit permission-notice screen (requirements.md 3-2 / 4-2 /
 *    progress.txt 33-5): on iOS 26+, if AlarmKit's authorization was revoked
 *    (or never granted) after setup completed, show the permission notice
 *    instead of home. This is checked after the subscription-expired gate —
 *    a non-subscribed user sees the billing screen first — but still before
 *    home, since without AlarmKit authorization the real alarm can't ring
 *    there (Notifee keeps ringing in the meantime per 3-2, which is why the
 *    squat screen above still takes priority over this notice).
 */
export type AppInitState = 'loading' | 'language_selection' | 'ready';

export type ScreenToShow =
  | 'loading'
  | 'language_selection'
  | 'login'
  | 'setup'
  | 'squat'
  | 'subscription_expired'
  | 'alarm_permission_notice'
  | 'home';

export interface ScreenDecisionInput {
  appInitState: AppInitState;
  isAuthInitialized: boolean;
  isAuthLoading: boolean;
  isAuthenticated: boolean;
  isCheckingSetup: boolean;
  isSetupCompleted: boolean | null;
  isAlarmRinging: boolean;
  isSubscriptionLoading: boolean;
  isSubscribed: boolean;
  /** iOS 26+ (isAlarmKitAvailable()) and AlarmKit authorization !== 'authorized'. */
  needsAlarmPermissionNotice: boolean;
}

export const getScreenToShow = (input: ScreenDecisionInput): ScreenToShow => {
  const {
    appInitState,
    isAuthInitialized,
    isAuthLoading,
    isAuthenticated,
    isCheckingSetup,
    isSetupCompleted,
    isAlarmRinging,
    isSubscriptionLoading,
    isSubscribed,
    needsAlarmPermissionNotice,
  } = input;

  if (appInitState === 'loading') {
    return 'loading';
  }
  if (appInitState === 'language_selection') {
    return 'language_selection';
  }
  if (!isAuthInitialized || isAuthLoading) {
    return 'loading';
  }
  if (!isAuthenticated) {
    return 'login';
  }
  // Still checking setup status - show loading
  if (isCheckingSetup || isSetupCompleted === null) {
    return 'loading';
  }
  if (!isSetupCompleted) {
    return 'setup';
  }
  // The squat screen must win over the subscription check (CLAUDE.md rule 1:
  // squat detection must never be missed).
  if (isAlarmRinging) {
    return 'squat';
  }
  // Wait for the RevenueCat-derived status before deciding — otherwise the
  // paywall could flash briefly while isSubscribed is still its initial
  // `false` value.
  if (isSubscriptionLoading) {
    return 'loading';
  }
  if (!isSubscribed) {
    return 'subscription_expired';
  }
  if (needsAlarmPermissionNotice) {
    return 'alarm_permission_notice';
  }
  return 'home';
};
