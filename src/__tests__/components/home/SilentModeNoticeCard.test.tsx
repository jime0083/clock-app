/**
 * Covers progress.txt 33-7a completion condition (1): the home screen
 * Silent Mode notice renders only on iOS 17〜25 (AlarmKit unavailable), and
 * not on iOS 26+ (AlarmKit available) or on Android.
 */
import React from 'react';
import { Platform } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import '../../../locales';
import { SilentModeNoticeCard } from '../../../components/home/SilentModeNoticeCard';

// SilentModeNoticeCard imports 'react-native-reanimated' directly (same as
// the other home cards). jest.setup.js's global mock only replaces the
// module id; it still requires the real react-native-reanimated/mock
// package file the first time anything actually imports it, which ts-jest
// then tries to type-check and fails on an unrelated pre-existing TS7017
// error inside reanimated's own source (see
// src/__tests__/components/modals/SNSConnectionModal.test.tsx for the same
// workaround). A minimal local mock avoids ever loading that file, since
// this test only needs Animated.View to render like a plain View.
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const chainableBuilder: Record<string, () => unknown> = {};
  ['delay', 'duration', 'springify'].forEach(method => {
    chainableBuilder[method] = () => chainableBuilder;
  });
  return {
    __esModule: true,
    default: { View },
    FadeInUp: chainableBuilder,
  };
});

const mockIsAlarmKitAvailable = jest.fn();

jest.mock('../../../../modules/alarm-kit/src', () => ({
  isAlarmKitAvailable: () => mockIsAlarmKitAvailable(),
}));

describe('SilentModeNoticeCard', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  });

  const setPlatformOS = (os: 'ios' | 'android') => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  };

  it('shows the notice on iOS when AlarmKit is unavailable (iOS 17〜25)', () => {
    mockIsAlarmKitAvailable.mockReturnValue(false);
    setPlatformOS('ios');
    render(<SilentModeNoticeCard />);

    expect(
      screen.getByText(
        'マナーモード中はアラームが鳴りません。寝る前にマナーモードを解除してください'
      )
    ).toBeTruthy();
  });

  it('renders nothing on iOS when AlarmKit is available (iOS 26+)', () => {
    mockIsAlarmKitAvailable.mockReturnValue(true);
    setPlatformOS('ios');
    const { toJSON } = render(<SilentModeNoticeCard />);

    expect(toJSON()).toBeNull();
  });

  it('renders nothing on Android', () => {
    mockIsAlarmKitAvailable.mockReturnValue(false);
    setPlatformOS('android');
    const { toJSON } = render(<SilentModeNoticeCard />);

    expect(toJSON()).toBeNull();
  });
});
