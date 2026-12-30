/**
 * Pure logic for deciding when to show the "Silent Mode" notice on the home
 * screen (requirements.md 3-1 / 4-2, progress.txt 33-7a).
 *
 * Kept outside React/the native AlarmKit bridge so it can be unit-tested
 * directly without mocking Platform or the native module.
 *
 * iOS 17〜25 (AlarmKit unavailable) do not ring through Silent Mode, so the
 * home screen shows a one-line reminder. iOS 26+ (AlarmKit available) rings
 * through Silent Mode, and Android has no Silent Mode concept here, so
 * neither shows the notice.
 */
export const shouldShowSilentModeNotice = (
  platformOS: string,
  isAlarmKitAvailable: boolean
): boolean => platformOS === 'ios' && !isAlarmKitAvailable;
