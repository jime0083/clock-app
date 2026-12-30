import { renderHook, act } from '@testing-library/react-native';
import { Alert } from 'react-native';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'ja' },
  }),
}));

const mockGetUserDocument = jest.fn();
const mockUpdateUserSettings = jest.fn();
jest.mock('@/services/userService', () => ({
  getUserDocument: (...args: unknown[]) => mockGetUserDocument(...args),
  updateUserSettings: (...args: unknown[]) => mockUpdateUserSettings(...args),
}));

import { useAutoPostConsent } from '@/hooks/useAutoPostConsent';

describe('useAutoPostConsent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });

  it('loads settings.autoPostConsent and snsConnections.x.connected when active', async () => {
    mockGetUserDocument.mockResolvedValue({
      settings: { autoPostConsent: true },
      snsConnections: { x: { connected: true } },
    });

    const { result } = renderHook(() => useAutoPostConsent({ uid: 'user-1', active: true }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetUserDocument).toHaveBeenCalledWith('user-1');
    expect(result.current.enabled).toBe(true);
    expect(result.current.isXConnected).toBe(true);
  });

  it('does not load when not active or when there is no uid (e.g. closed modal/drawer)', async () => {
    renderHook(() => useAutoPostConsent({ uid: undefined, active: true }));
    renderHook(() => useAutoPostConsent({ uid: 'user-1', active: false }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetUserDocument).not.toHaveBeenCalled();
  });

  it('saves the new value when toggled successfully', async () => {
    mockGetUserDocument.mockResolvedValue({
      settings: { autoPostConsent: false },
      snsConnections: { x: { connected: true } },
    });
    mockUpdateUserSettings.mockResolvedValue(undefined);

    const { result } = renderHook(() => useAutoPostConsent({ uid: 'user-1', active: true }));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.toggle(true);
    });

    expect(mockUpdateUserSettings).toHaveBeenCalledWith('user-1', { autoPostConsent: true });
    expect(result.current.enabled).toBe(true);
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  // 保存失敗で元に戻りエラーが出る（Problem 57 / 31-4 完了条件(2)）
  it('reverts the value and shows an error alert when saving fails', async () => {
    mockGetUserDocument.mockResolvedValue({
      settings: { autoPostConsent: false },
      snsConnections: { x: { connected: true } },
    });
    mockUpdateUserSettings.mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() => useAutoPostConsent({ uid: 'user-1', active: true }));
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.toggle(true);
    });

    expect(result.current.enabled).toBe(false);
    expect(Alert.alert).toHaveBeenCalledWith('common.error', 'autoPost.updateError');
  });

  it('does nothing when toggling without a signed-in uid', async () => {
    const { result } = renderHook(() => useAutoPostConsent({ uid: undefined, active: false }));

    await act(async () => {
      await result.current.toggle(true);
    });

    expect(mockUpdateUserSettings).not.toHaveBeenCalled();
    expect(result.current.enabled).toBe(false);
  });
});
