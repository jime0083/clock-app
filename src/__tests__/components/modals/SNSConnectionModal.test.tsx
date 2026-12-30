/**
 * Unit test: SNSConnectionModal reconnect flow (Problem 62 / Phase 31-5)
 *
 * Renders the real SNSConnectionModal (and the real XAccountConfirmStep /
 * AutoPostConsentStep it reuses) so a regression to the plain "connect then
 * save immediately" behaviour would be caught.
 *
 * Covers progress.txt 31-5 completion conditions:
 * (1) reconnecting shows the ⑦ account confirm screen then the ⑧ consent screen
 * (2) "このアカウントで連携" -> agree/decline replaces the account and saves the
 *     chosen settings.autoPostConsent value
 * (3) cancelling/failing keeps the previous connection and consent
 *     (connectX failure, closing mid-flow at ⑦ or ⑧, failed "別のアカウントにする" retry,
 *     and a failed revert write surfacing an error)
 */
import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor, screen } from '@testing-library/react-native';
import '../../../locales';

// SNSConnectionModal is the first component test in this codebase to render a
// component that imports 'react-native-reanimated' directly (jest.setup.js's
// global mock only replaces the `react-native-reanimated` module id; it still
// requires the real `react-native-reanimated/mock` package file the first
// time anything actually imports it, which ts-jest then tries to type-check
// and fails on an unrelated pre-existing `TS7017` error inside reanimated's
// own source). A minimal local mock avoids ever loading that file, since this
// test only needs `Animated.View` to render like a plain `View` and the
// entering/exiting builders to be chainable no-ops.
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const chainableBuilder: Record<string, () => unknown> = {};
  ['duration', 'springify', 'damping'].forEach(method => {
    chainableBuilder[method] = () => chainableBuilder;
  });
  return {
    __esModule: true,
    default: { View },
    FadeIn: chainableBuilder,
    FadeOut: chainableBuilder,
    SlideInDown: chainableBuilder,
    SlideOutDown: chainableBuilder,
  };
});

jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'test-user-123' } }),
}));

const mockUpdateSNSConnection = jest.fn().mockResolvedValue(undefined);
const mockUpdateUserSettings = jest.fn().mockResolvedValue(undefined);
// Read by useAutoPostConsent (shared with MenuDrawer) to populate the
// `autoPostEnabled` value that handleConnect captures as "the previous
// consent" before overwriting it with false. Defaults to "not connected,
// consent off"; individual tests override this to exercise reverting back to
// a non-default previous value.
const mockGetUserDocument = jest.fn().mockResolvedValue({
  settings: { autoPostConsent: false },
  snsConnections: { x: { connected: false } },
});
jest.mock('../../../services/userService', () => ({
  updateSNSConnection: (...args: unknown[]) => mockUpdateSNSConnection(...args),
  updateUserSettings: (...args: unknown[]) => mockUpdateUserSettings(...args),
  getUserDocument: (...args: unknown[]) => mockGetUserDocument(...args),
}));

// Mirrors useXAuth's real behaviour (see src/__tests__/e2e/setupScreenOrder.test.tsx):
// each successful connectX() call updates `connection`, which SNSConnectionModal
// reads for the ⑦ account confirm screen. `connectXResult` controls
// success/failure per test; the username returned on the Nth successful call
// is "account_N" so "別のアカウントにする" retries can be told apart.
let connectXResult = true;
const mockConnectX = jest.fn(async () => connectXResult);
const mockDisconnectX = jest.fn().mockResolvedValue(true);
jest.mock('../../../hooks/useXAuth', () => {
  const { useState } = jest.requireActual('react');
  return {
    useXAuth: () => {
      const [connection, setConnection] = useState(null);
      return {
        connectX: async () => {
          const success = await mockConnectX();
          if (success) {
            const n = mockConnectX.mock.results.filter(r => r.value !== false).length;
            setConnection({ username: `account_${n}`, profileImageUrl: null } as never);
          }
          return success;
        },
        disconnectX: (...args: unknown[]) => mockDisconnectX(...args),
        isConnecting: false,
        isDisconnecting: false,
        error: null,
        connection,
      };
    },
  };
});

import { SNSConnectionModal } from '../../../components/modals/SNSConnectionModal';

describe('SNSConnectionModal reconnect flow (Problem 62 / 31-5)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    connectXResult = true;
    mockGetUserDocument.mockResolvedValue({
      settings: { autoPostConsent: false },
      snsConnections: { x: { connected: false } },
    });
  });

  const renderModal = (props: Partial<React.ComponentProps<typeof SNSConnectionModal>> = {}) =>
    render(
      <SNSConnectionModal
        visible
        onClose={jest.fn()}
        currentConnection={null}
        onConnectionChange={jest.fn()}
        alarmTime="07:00"
        {...props}
      />
    );

  it('(1) reconnecting shows ⑦ account confirm then ⑧ auto-post consent', async () => {
    renderModal();

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(mockConnectX).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByText('@account_1')).toBeTruthy());
    expect(screen.getByText('このアカウントで連携しますか？')).toBeTruthy();

    fireEvent.press(screen.getByText('このアカウントで連携'));

    await waitFor(() => expect(screen.queryByText('@account_1')).toBeNull());
    expect(screen.getByText('寝坊時の自動投稿について')).toBeTruthy();
  });

  // Problem 62 の追加修正: 再連携を始めた時点(connectX を呼ぶ前)で
  // settings.autoPostConsent=false を保存しておく。こうしておけば、⑦・⑧の途中で
  // アプリを強制終了して onRequestClose すら呼ばれなくても、許可を聞き直さないまま
  // 新しいアカウントに引き継がれることがない
  it('(1 追加) saves autoPostConsent=false before connectX is even called, so a force-quit mid ⑦/⑧ leaves consent off', async () => {
    mockGetUserDocument.mockResolvedValue({
      settings: { autoPostConsent: true },
      snsConnections: { x: { connected: false } },
    });
    renderModal();

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(mockConnectX).toHaveBeenCalledTimes(1));

    expect(mockUpdateUserSettings).toHaveBeenCalledWith('test-user-123', {
      autoPostConsent: false,
    });
    // The consent-off save happened strictly before the X authorization
    // (connectX), not after — i.e. even if the app is force-quit right after
    // connectX resolves (before ⑦/⑧ are confirmed), consent is already off.
    const consentSaveOrder = mockUpdateUserSettings.mock.invocationCallOrder[0];
    const connectXOrder = mockConnectX.mock.invocationCallOrder[0];
    expect(consentSaveOrder).toBeLessThan(connectXOrder);
  });

  it('(3 追加) does not call connectX when the consent-off save fails, and leaves nothing changed', async () => {
    mockUpdateUserSettings.mockRejectedValueOnce(new Error('network error'));
    renderModal();

    fireEvent.press(await screen.findByText('Xと連携'));

    await waitFor(() =>
      expect(Alert.alert).toHaveBeenCalledWith('エラーが発生しました', '設定の更新に失敗しました')
    );
    expect(mockConnectX).not.toHaveBeenCalled();
    expect(mockUpdateSNSConnection).not.toHaveBeenCalled();
    expect(screen.queryByText('このアカウントで連携しますか？')).toBeNull();
  });

  it('(2) agreeing on ⑧ saves autoPostConsent=true and keeps the new account (no revert write)', async () => {
    const onConnectionChange = jest.fn();
    renderModal({ onConnectionChange });

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(screen.queryByText('@account_1')).toBeTruthy());
    fireEvent.press(screen.getByText('このアカウントで連携'));
    await waitFor(() => expect(screen.getByText('同意して自動投稿を有効にする')).toBeTruthy());

    fireEvent.press(screen.getByText('同意して自動投稿を有効にする'));

    await waitFor(() =>
      expect(mockUpdateUserSettings).toHaveBeenCalledWith('test-user-123', {
        autoPostConsent: true,
      })
    );
    expect(mockUpdateSNSConnection).not.toHaveBeenCalled();
    expect(onConnectionChange).toHaveBeenCalled();
  });

  it('(2) declining on ⑧ saves autoPostConsent=false', async () => {
    renderModal();

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(screen.queryByText('@account_1')).toBeTruthy());
    fireEvent.press(screen.getByText('このアカウントで連携'));
    await waitFor(() => expect(screen.getByText('同意しない（自動投稿しない）')).toBeTruthy());

    fireEvent.press(screen.getByText('同意しない（自動投稿しない）'));

    await waitFor(() =>
      expect(mockUpdateUserSettings).toHaveBeenCalledWith('test-user-123', {
        autoPostConsent: false,
      })
    );
  });

  it('(3) a failed connectX keeps the status screen and restores the previous autoPostConsent value', async () => {
    // Previous consent was ON before this reconnect attempt
    mockGetUserDocument.mockResolvedValue({
      settings: { autoPostConsent: true },
      snsConnections: { x: { connected: false } },
    });
    connectXResult = false;
    renderModal();

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(mockConnectX).toHaveBeenCalledTimes(1));

    expect(screen.queryByText('このアカウントで連携しますか？')).toBeNull();
    expect(mockUpdateSNSConnection).not.toHaveBeenCalled();
    // First write turns consent off before connectX, second restores it to
    // the previous (true) value once connectX fails
    await waitFor(() => expect(mockUpdateUserSettings).toHaveBeenCalledTimes(2));
    expect(mockUpdateUserSettings).toHaveBeenNthCalledWith(1, 'test-user-123', {
      autoPostConsent: false,
    });
    expect(mockUpdateUserSettings).toHaveBeenNthCalledWith(2, 'test-user-123', {
      autoPostConsent: true,
    });
  });

  it('(3) a failed "別のアカウントにする" retry keeps showing the previously confirmed account at ⑦', async () => {
    renderModal();

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(screen.queryByText('@account_1')).toBeTruthy());

    connectXResult = false;
    fireEvent.press(screen.getByText('別のアカウントにする'));
    await waitFor(() => expect(mockConnectX).toHaveBeenCalledTimes(2));

    expect(screen.queryByText('@account_1')).toBeTruthy();
  });

  it('(3) closing the modal while at ⑦ reverts the just-connected account and consent back to the previous values', async () => {
    const onClose = jest.fn();
    const onConnectionChange = jest.fn();
    renderModal({ onClose, onConnectionChange });

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(screen.queryByText('@account_1')).toBeTruthy());

    fireEvent.press(screen.getByTestId('sns-modal-backdrop'));

    await waitFor(() =>
      expect(mockUpdateSNSConnection).toHaveBeenCalledWith('test-user-123', 'x', {
        connected: false,
        accessToken: null,
        refreshToken: null,
        connectedAt: null,
        username: null,
        profileImageUrl: null,
      })
    );
    expect(mockUpdateUserSettings).toHaveBeenCalledWith('test-user-123', {
      autoPostConsent: false,
    });
    expect(onConnectionChange).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('(3) closing the modal while at ⑧ also reverts back to the previous connection and consent', async () => {
    const onClose = jest.fn();
    renderModal({ onClose });

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(screen.queryByText('@account_1')).toBeTruthy());
    fireEvent.press(screen.getByText('このアカウントで連携'));
    await waitFor(() => expect(screen.getByText('同意して自動投稿を有効にする')).toBeTruthy());

    fireEvent.press(screen.getByTestId('sns-modal-backdrop'));

    await waitFor(() => expect(mockUpdateSNSConnection).toHaveBeenCalled());
    expect(mockUpdateUserSettings).toHaveBeenCalledWith('test-user-123', {
      autoPostConsent: false,
    });
    expect(mockUpdateUserSettings).not.toHaveBeenCalledWith('test-user-123', {
      autoPostConsent: true,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('(3) shows an error alert when the revert write itself fails', async () => {
    const onClose = jest.fn();
    mockUpdateSNSConnection.mockRejectedValueOnce(new Error('network error'));
    renderModal({ onClose });

    fireEvent.press(await screen.findByText('Xと連携'));
    await waitFor(() => expect(screen.queryByText('@account_1')).toBeTruthy());

    fireEvent.press(screen.getByTestId('sns-modal-backdrop'));

    await waitFor(() =>
      expect(Alert.alert).toHaveBeenCalledWith('エラーが発生しました', '設定の更新に失敗しました')
    );
    // Even when the revert write fails, the modal still closes (it doesn't get stuck)
    expect(onClose).toHaveBeenCalled();
  });
});
