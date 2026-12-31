/**
 * E2E Test: SetupScreen real order (Phase 31-1)
 *
 * Unlike src/__tests__/e2e/setupFlow.test.ts (which mirrors the expected step
 * order in a local array and does not exercise SetupScreen itself), this test
 * actually renders the real SetupScreen component with
 * @testing-library/react-native and drives it through real user interactions
 * (button presses, simulated squat detections). This way a regression to the
 * old order (or a reintroduced X-connect skip button) would make this test
 * fail even though the hand-written step array in setupFlow.test.ts would not
 * catch it.
 *
 * Covers progress.txt 31-1 completion conditions (1)-(3):
 * (1) alarm_time -> alarm_days -> calibration -> subscription -> x_connect ->
 *     auto_post_consent order
 * (2) the x_connect step has no skip button
 * (3) admins/already-subscribed users skip the subscription step straight to
 *     x_connect
 */
import React from 'react';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import '../../locales';

jest.mock('lottie-react-native', () => 'LottieView');
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');

jest.mock('react-native-purchases', () => ({
  PACKAGE_TYPE: { MONTHLY: 'MONTHLY', ANNUAL: 'ANNUAL' },
}));

jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'test-user-123' } }),
}));

const subscriptionState = { isSubscribed: false };
jest.mock('../../contexts/SubscriptionContext', () => ({
  useSubscription: () => ({
    isSubscribed: subscriptionState.isSubscribed,
    offerings: null,
    purchase: jest.fn(),
    restore: jest.fn(),
    isLoading: false,
  }),
}));

const mockUpdateUserSettings = jest.fn().mockResolvedValue(undefined);
const mockGetUserDocument = jest
  .fn()
  .mockResolvedValue({ snsConnections: { x: { connected: false } } });
jest.mock('../../services/userService', () => ({
  updateUserSettings: (...args: unknown[]) => mockUpdateUserSettings(...args),
  getUserDocument: (...args: unknown[]) => mockGetUserDocument(...args),
}));

// Simulates useXAuth's real behaviour: each successful connectX() call
// updates `connection` (read by SetupScreen for the ⑦ account confirm step),
// which re-renders SetupScreen just like the real hook's internal useState
// does. The first call returns "first_user", later calls (from "別のアカウント
// にする") return "second_user", so tests can assert the ⑦ screen shows the
// latest account.
let connectCallCount = 0;
let latestSetConnection:
  | ((connection: { username: string; profileImageUrl: string | null }) => void)
  | null = null;
const mockConnectX = jest.fn(async () => {
  connectCallCount += 1;
  const nextConnection =
    connectCallCount === 1
      ? { username: 'first_user', profileImageUrl: null }
      : { username: 'second_user', profileImageUrl: null };
  latestSetConnection?.(nextConnection);
  return true;
});
jest.mock('../../hooks/useXAuth', () => {
  const { useState } = jest.requireActual('react');
  return {
    useXAuth: () => {
      const [connection, setConnection] = useState(null);
      latestSetConnection = setConnection;
      return {
        connectX: () => mockConnectX(),
        isConnecting: false,
        connection,
      };
    },
  };
});

let squatCb: (() => void) | null = null;
jest.mock('../../services/accelerometerService', () => ({
  accelerometerService: {
    isAvailable: jest.fn().mockResolvedValue(true),
    startCalibration: jest.fn(),
    onSquatDetected: jest.fn((cb: () => void) => {
      squatCb = cb;
    }),
    startListening: jest.fn().mockResolvedValue(undefined),
    stopListening: jest.fn(),
    stopCalibration: jest.fn().mockReturnValue([]),
    analyzeCalibrationData: jest.fn().mockReturnValue({
      peakThreshold: 1,
      minSquatDuration: 1,
      maxSquatDuration: 1,
    }),
  },
}));

jest.mock('../../services/alarmService', () => ({
  alarmService: {
    initialize: jest.fn().mockResolvedValue(undefined),
    scheduleAlarm: jest.fn().mockResolvedValue(undefined),
  },
}));

// ③ alarm_permission (progress.txt 33-6): simulate iOS 17〜25 (AlarmKit
// unavailable) so this test exercises the "次へ" path without needing to
// mock a real permission dialog.
jest.mock('../../../modules/alarm-kit/src', () => ({
  isAlarmKitAvailable: () => false,
  getAuthorizationState: () => 'unsupported',
  requestAuthorization: jest.fn(),
}));

import SetupScreen from '../../screens/SetupScreen';

// Drives the real SetupScreen from ① alarm_time through ④ calibration
// completion (10 simulated squats), at which point it moves on to ⑤
// subscription (immediately auto-skipped to ⑥ x_connect for
// admin/already-subscribed users).
async function advanceToCalibrationComplete() {
  render(<SetupScreen onComplete={jest.fn()} />);

  // ① alarm_time -> confirm
  fireEvent.press(await screen.findByText('確認'));

  // ② alarm_days -> confirm (handleDaysConfirm saves + schedules alarm, then -> ③ alarm_permission)
  fireEvent.press(await screen.findByText('確認'));
  await waitFor(() => expect(mockUpdateUserSettings).toHaveBeenCalled());

  // ③ alarm_permission (AlarmKit unavailable in this test -> マナーモードの案内 + 次へ)
  fireEvent.press(await screen.findByText('次へ'));

  // ④ calibration (ready) -> press start
  fireEvent.press(await screen.findByText('開始'));
  await waitFor(() => expect(squatCb).toBeTruthy());

  // Simulate 10 detected squats -> handleCalibrationComplete -> 1500ms -> subscription
  for (let i = 0; i < 10; i++) {
    squatCb!();
  }
}

describe('SetupScreen real order (Phase 31-1, renders the actual component)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    squatCb = null;
    subscriptionState.isSubscribed = false;
    mockGetUserDocument.mockResolvedValue({ snsConnections: { x: { connected: false } } });
    connectCallCount = 0;
    latestSetConnection = null;
    // SetupScreen schedules real setTimeouts (500ms/1500ms) for its step
    // transitions. `advanceTimers: true` fakes them while still letting real
    // time pass automatically, so the test doesn't leave a dangling native
    // timer handle behind after the assertions resolve (Jest worker leak).
    jest.useFakeTimers({ advanceTimers: true });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('non-subscribed users see the ⑤ subscription step after ④ calibration', async () => {
    subscriptionState.isSubscribed = false;
    await advanceToCalibrationComplete();

    await waitFor(
      () => expect(screen.queryByText('サブスクリプションで使えるようになること')).toBeTruthy(),
      { timeout: 5000 }
    );
  }, 15000);

  it(
    'admins/already-subscribed users skip ⑤ straight to ⑥ x_connect (no skip/back button), ' +
      'then reach ⑦ account_confirm and ⑧ auto_post_consent',
    async () => {
      subscriptionState.isSubscribed = true;
      await advanceToCalibrationComplete();

      // ⑥ x_connect reached directly (⑤ never shown)
      await waitFor(() => expect(screen.queryByText('Xと連携')).toBeTruthy(), { timeout: 5000 });
      expect(screen.queryByText('サブスクリプションで使えるようになること')).toBeNull();

      // No skip ("後で設定する") button anywhere on this step
      expect(screen.queryByText('後で設定する')).toBeNull();

      fireEvent.press(screen.getByText('Xと連携'));
      await waitFor(() => expect(mockConnectX).toHaveBeenCalled());

      // ⑦ account_confirm reached after connecting, showing the connected account
      await waitFor(() => expect(screen.queryByText('Xと連携')).toBeNull(), { timeout: 2000 });
      await waitFor(() => expect(screen.queryByText('@first_user')).toBeTruthy(), {
        timeout: 2000,
      });

      // "このアカウントで連携" -> ⑧ auto_post_consent
      fireEvent.press(screen.getByText('このアカウントで連携'));
      await waitFor(() => expect(screen.queryByText('@first_user')).toBeNull(), {
        timeout: 2000,
      });
    },
    15000
  );

  it(
    '⑦ account_confirm "別のアカウントにする" re-runs the X authorization and shows the ' +
      'newly connected account',
    async () => {
      subscriptionState.isSubscribed = true;
      await advanceToCalibrationComplete();

      await waitFor(() => expect(screen.queryByText('Xと連携')).toBeTruthy(), { timeout: 5000 });
      fireEvent.press(screen.getByText('Xと連携'));
      await waitFor(() => expect(mockConnectX).toHaveBeenCalledTimes(1));

      await waitFor(() => expect(screen.queryByText('@first_user')).toBeTruthy(), {
        timeout: 2000,
      });

      // "別のアカウントにする" -> re-runs connectX(), staying on ⑦ with the new account
      fireEvent.press(screen.getByText('別のアカウントにする'));
      await waitFor(() => expect(mockConnectX).toHaveBeenCalledTimes(2));

      await waitFor(() => expect(screen.queryByText('@second_user')).toBeTruthy(), {
        timeout: 2000,
      });
      expect(screen.queryByText('@first_user')).toBeNull();
    },
    15000
  );

  it(
    '⑦ account_confirm shows the Firestore-saved @username when X was already ' +
      'connected before this session (no connectX() call, so useXAuth.connection is null)',
    async () => {
      subscriptionState.isSubscribed = true;
      mockGetUserDocument.mockResolvedValue({
        snsConnections: {
          x: {
            connected: true,
            username: 'already_connected_user',
            profileImageUrl: null,
          },
        },
      });
      await advanceToCalibrationComplete();

      // ⑥ x_connect: already connected -> "連携済み" + "次へ" (no connectX() call)
      await waitFor(() => expect(screen.queryByText('連携済み')).toBeTruthy(), { timeout: 5000 });
      fireEvent.press(screen.getByText('次へ'));
      expect(mockConnectX).not.toHaveBeenCalled();

      // ⑦ account_confirm falls back to the Firestore-saved username
      await waitFor(() => expect(screen.queryByText('@already_connected_user')).toBeTruthy(), {
        timeout: 2000,
      });
    },
    15000
  );
});
