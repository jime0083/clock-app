import { getScreenToShow, ScreenDecisionInput } from '../../utils/appScreen';

/**
 * Covers progress.txt 32-2 completion conditions:
 * (1) a subscription-expired (non-admin) user sees only the billing screen
 * (2) admins see home even when "subscribed" state would otherwise be false
 *     for a regular user — isSubscribed already covers admins
 *     (purchaseService.checkSubscriptionStatus treats adminUsers as
 *     subscribed), so admin-vs-non-admin is exercised here purely via the
 *     isSubscribed flag
 * (3) a purchase/restore success (isSubscribed flips to true) switches the
 *     decision from the billing screen to home
 */
describe('getScreenToShow (progress.txt 32-2: subscription-expired gate)', () => {
  const baseInput: ScreenDecisionInput = {
    appInitState: 'ready',
    isAuthInitialized: true,
    isAuthLoading: false,
    isAuthenticated: true,
    isCheckingSetup: false,
    isSetupCompleted: true,
    isAlarmRinging: false,
    isSubscriptionLoading: false,
    isSubscribed: false,
    needsAlarmPermissionNotice: false,
  };

  it('shows the loading screen during app bootstrapping', () => {
    expect(getScreenToShow({ ...baseInput, appInitState: 'loading' })).toBe('loading');
    expect(getScreenToShow({ ...baseInput, appInitState: 'language_selection' })).toBe(
      'language_selection'
    );
    expect(getScreenToShow({ ...baseInput, isAuthInitialized: false })).toBe('loading');
    expect(getScreenToShow({ ...baseInput, isAuthLoading: true })).toBe('loading');
    expect(getScreenToShow({ ...baseInput, isAuthenticated: false })).toBe('login');
    expect(getScreenToShow({ ...baseInput, isCheckingSetup: true })).toBe('loading');
    expect(getScreenToShow({ ...baseInput, isSetupCompleted: null })).toBe('loading');
  });

  it('shows setup when setup is not completed, regardless of subscription state', () => {
    expect(getScreenToShow({ ...baseInput, isSetupCompleted: false, isSubscribed: false })).toBe(
      'setup'
    );
    expect(getScreenToShow({ ...baseInput, isSetupCompleted: false, isSubscribed: true })).toBe(
      'setup'
    );
  });

  it('(1) shows only the subscription-expired screen for a non-admin, non-subscribed user once setup is completed', () => {
    expect(getScreenToShow(baseInput)).toBe('subscription_expired');
  });

  it('(2) shows home for an admin (represented as isSubscribed=true) even though a regular user would be gated', () => {
    expect(getScreenToShow({ ...baseInput, isSubscribed: true })).toBe('home');
  });

  it('(3) switches from the billing screen to home once a purchase/restore succeeds (isSubscribed flips to true)', () => {
    expect(getScreenToShow(baseInput)).toBe('subscription_expired');
    expect(getScreenToShow({ ...baseInput, isSubscribed: true })).toBe('home');
  });

  it('waits for the RevenueCat status to load before showing the billing screen (no paywall flash)', () => {
    expect(getScreenToShow({ ...baseInput, isSubscriptionLoading: true })).toBe('loading');
  });

  it('shows the squat screen ahead of the subscription-expired screen (CLAUDE.md rule 1: squat detection must never be missed)', () => {
    expect(getScreenToShow({ ...baseInput, isAlarmRinging: true, isSubscribed: false })).toBe(
      'squat'
    );
    expect(getScreenToShow({ ...baseInput, isAlarmRinging: true, isSubscribed: true })).toBe(
      'squat'
    );
  });

  it('shows home when setup is completed and the subscription is active', () => {
    expect(getScreenToShow({ ...baseInput, isSubscribed: true })).toBe('home');
  });
});

/**
 * Covers progress.txt 33-5 completion conditions:
 * (1) the AlarmKit permission-notice screen shows on its own when needed
 * (2) it is not shown once the permission is granted again (back to home)
 * (3) iOS 26 未満 / Android / AlarmKit 未対応端末 では出ない —
 *     represented here by needsAlarmPermissionNotice always being false on
 *     those platforms (computed in App.tsx from isAlarmKitAvailable())
 * Ordering (requirements.md 3-2 / 4-2, decided for this task):
 * - the squat screen (鳴動中) always wins, since Notifee keeps ringing while
 *   the notice is showing (progress.txt 33-3)
 * - the subscription-expired (billing) screen wins over the permission
 *   notice — a non-subscribed user sees the paywall first
 */
describe('getScreenToShow (progress.txt 33-5: AlarmKit permission-notice gate)', () => {
  const baseInput: ScreenDecisionInput = {
    appInitState: 'ready',
    isAuthInitialized: true,
    isAuthLoading: false,
    isAuthenticated: true,
    isCheckingSetup: false,
    isSetupCompleted: true,
    isAlarmRinging: false,
    isSubscriptionLoading: false,
    isSubscribed: true,
    needsAlarmPermissionNotice: false,
  };

  it('(1) shows the permission-notice screen once setup is completed and the subscription is active', () => {
    expect(getScreenToShow({ ...baseInput, needsAlarmPermissionNotice: true })).toBe(
      'alarm_permission_notice'
    );
  });

  it('(2) shows home once the permission is granted again (needsAlarmPermissionNotice flips back to false)', () => {
    expect(getScreenToShow({ ...baseInput, needsAlarmPermissionNotice: true })).toBe(
      'alarm_permission_notice'
    );
    expect(getScreenToShow({ ...baseInput, needsAlarmPermissionNotice: false })).toBe('home');
  });

  it('(3) never shows the notice when needsAlarmPermissionNotice is false (iOS 26 未満・Android・AlarmKit 未対応)', () => {
    expect(getScreenToShow(baseInput)).toBe('home');
  });

  it('shows the squat screen ahead of the permission-notice screen (Notifee keeps ringing while it shows, 33-3)', () => {
    expect(
      getScreenToShow({ ...baseInput, needsAlarmPermissionNotice: true, isAlarmRinging: true })
    ).toBe('squat');
  });

  it('shows the billing screen ahead of the permission-notice screen (non-subscribed users see the paywall first)', () => {
    expect(
      getScreenToShow({
        ...baseInput,
        needsAlarmPermissionNotice: true,
        isSubscribed: false,
      })
    ).toBe('subscription_expired');
  });
});
