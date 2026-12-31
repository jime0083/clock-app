/**
 * Covers progress.txt 27-5b completion condition (1): the home screen
 * Airplane Mode notice renders on every platform/OS version (unlike
 * SilentModeNoticeCard, which is iOS 17〜25 only).
 */
import React from 'react';
import { Platform } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import '../../../locales';
import { AirplaneModeNoticeCard } from '../../../components/home/AirplaneModeNoticeCard';

// Same workaround as SilentModeNoticeCard.test.tsx: avoid loading the real
// react-native-reanimated/mock file, which fails ts-jest on an unrelated
// pre-existing TS7017 error inside reanimated's own source.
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

describe('AirplaneModeNoticeCard', () => {
  const originalOS = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  });

  const setPlatformOS = (os: 'ios' | 'android') => {
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  };

  it('shows the notice on iOS', () => {
    setPlatformOS('ios');
    render(<AirplaneModeNoticeCard />);

    expect(
      screen.getByText(
        '寝るときは機内モードにしないでください。インターネットにつながっていないと、スクワットの完了が記録されず寝坊と数えられます'
      )
    ).toBeTruthy();
  });

  it('shows the notice on Android', () => {
    setPlatformOS('android');
    render(<AirplaneModeNoticeCard />);

    expect(
      screen.getByText(
        '寝るときは機内モードにしないでください。インターネットにつながっていないと、スクワットの完了が記録されず寝坊と数えられます'
      )
    ).toBeTruthy();
  });
});
