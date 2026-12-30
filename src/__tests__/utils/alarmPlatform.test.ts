import { shouldShowSilentModeNotice } from '../../utils/alarmPlatform';

/**
 * Covers progress.txt 33-7a completion condition (1): the Silent Mode notice
 * only shows on iOS 17〜25 (AlarmKit unavailable), never on iOS 26+
 * (AlarmKit available) and never on Android.
 */
describe('shouldShowSilentModeNotice', () => {
  it('shows the notice on iOS when AlarmKit is unavailable (iOS 17〜25)', () => {
    expect(shouldShowSilentModeNotice('ios', false)).toBe(true);
  });

  it('does not show the notice on iOS when AlarmKit is available (iOS 26+)', () => {
    expect(shouldShowSilentModeNotice('ios', true)).toBe(false);
  });

  it('does not show the notice on Android, regardless of AlarmKit availability', () => {
    expect(shouldShowSilentModeNotice('android', false)).toBe(false);
    expect(shouldShowSilentModeNotice('android', true)).toBe(false);
  });
});
