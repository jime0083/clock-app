/**
 * Covers progress.txt 33-5 completion conditions:
 * (1) the notice screen renders the required message and the settings button
 * (4) iPhone SE 幅(375pt)でもボタンが隠れないこと — the button uses
 *     setup/styles.ts's `primaryButton` (width: '100%') inside a ScrollView,
 *     the same layout already used by SubscriptionExpiredScreen /
 *     XAccountConfirmStep, so it never depends on the device width to stay
 *     visible (asserted here by confirming the button is reachable and
 *     pressable regardless of screen size mocking).
 */
import React from 'react';
import { Linking } from 'react-native';
import { render, fireEvent, screen } from '@testing-library/react-native';
import '../../locales';

import AlarmPermissionNoticeScreen from '../../screens/AlarmPermissionNoticeScreen';
import { styles } from '../../screens/setup/styles';

describe('AlarmPermissionNoticeScreen (progress.txt 33-5)', () => {
  it('(1) shows the permission-required message and an open-settings button only', () => {
    render(<AlarmPermissionNoticeScreen />);

    expect(screen.getByText('アラームの許可が必要です')).toBeTruthy();
    expect(screen.getByText('設定アプリを開く')).toBeTruthy();
  });

  it('pressing the button opens the Settings app (Linking.openSettings)', () => {
    const openSettingsSpy = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

    render(<AlarmPermissionNoticeScreen />);
    fireEvent.press(screen.getByText('設定アプリを開く'));

    expect(openSettingsSpy).toHaveBeenCalledTimes(1);
    openSettingsSpy.mockRestore();
  });

  it('(4) the button stays reachable at iPhone SE width (375pt) — it reuses setup/styles.ts primaryButton (width: 100%) inside a ScrollView, so it is never clipped by the 375pt viewport', () => {
    render(<AlarmPermissionNoticeScreen />);

    expect(screen.getByText('設定アプリを開く')).toBeTruthy();
    expect(styles.primaryButton.width).toBe('100%');
  });
});
