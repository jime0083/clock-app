import { renderHook, act } from '@testing-library/react-native';
import { SNSConnection } from '@/types/firestore';

const mockStartXAuth = jest.fn();
const mockRevokeXToken = jest.fn();
jest.mock('@/services/xAuthService', () => ({
  startXAuth: (...args: unknown[]) => mockStartXAuth(...args),
  revokeXToken: (...args: unknown[]) => mockRevokeXToken(...args),
}));

const mockUpdateSNSConnection = jest.fn();
const mockClearXConnectionAndConsent = jest.fn();
jest.mock('@/services/userService', () => ({
  updateSNSConnection: (...args: unknown[]) => mockUpdateSNSConnection(...args),
  clearXConnectionAndConsent: (...args: unknown[]) => mockClearXConnectionAndConsent(...args),
}));

jest.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'test-user-123' } }),
}));

import { useXAuth } from '@/hooks/useXAuth';

const buildConnection = (overrides: Partial<SNSConnection> = {}): SNSConnection => ({
  connected: true,
  accessToken: 'access-token-1',
  refreshToken: 'refresh-token-1',
  connectedAt: null,
  username: 'testuser',
  profileImageUrl: 'https://pbs.twimg.com/profile_images/1/avatar.jpg',
  ...overrides,
});

describe('useXAuth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpdateSNSConnection.mockResolvedValue(undefined);
    mockClearXConnectionAndConsent.mockResolvedValue(undefined);
  });

  it('exposes the profile image URL and @username right after a successful connectX()', async () => {
    const connection = buildConnection();
    mockStartXAuth.mockResolvedValue({ success: true, connection });

    const { result } = renderHook(() => useXAuth());

    expect(result.current.connection).toBeNull();

    let success = false;
    await act(async () => {
      success = await result.current.connectX();
    });

    expect(success).toBe(true);
    expect(result.current.connection).toEqual(
      expect.objectContaining({
        username: 'testuser',
        profileImageUrl: 'https://pbs.twimg.com/profile_images/1/avatar.jpg',
      })
    );
    // トークンはそのまま Firestore に保存される(クライアントに残さない方針)
    expect(mockUpdateSNSConnection).toHaveBeenCalledWith('test-user-123', 'x', connection);
  });

  it('exposes profileImageUrl as null when the connected account has no icon', async () => {
    const connection = buildConnection({ profileImageUrl: null });
    mockStartXAuth.mockResolvedValue({ success: true, connection });

    const { result } = renderHook(() => useXAuth());

    await act(async () => {
      await result.current.connectX();
    });

    expect(result.current.connection?.profileImageUrl).toBeNull();
  });

  it('does not update the exposed connection when connectX() fails', async () => {
    mockStartXAuth.mockResolvedValue({ success: false, error: 'Authentication failed' });

    const { result } = renderHook(() => useXAuth());

    let success = true;
    await act(async () => {
      success = await result.current.connectX();
    });

    expect(success).toBe(false);
    expect(result.current.connection).toBeNull();
    expect(mockUpdateSNSConnection).not.toHaveBeenCalled();
  });

  it('clears the exposed connection after a successful disconnectX() and resets the auto-post consent in the same write', async () => {
    const connection = buildConnection();
    mockStartXAuth.mockResolvedValue({ success: true, connection });
    mockRevokeXToken.mockResolvedValue(true);

    const { result } = renderHook(() => useXAuth());

    await act(async () => {
      await result.current.connectX();
    });
    expect(result.current.connection).not.toBeNull();

    let success = false;
    await act(async () => {
      success = await result.current.disconnectX(connection);
    });

    expect(success).toBe(true);
    // 連携のリセットと settings.autoPostConsent の OFF を同じ更新でまとめて書く(Problem 62 / 31-6)
    expect(mockClearXConnectionAndConsent).toHaveBeenCalledWith('test-user-123');
    expect(result.current.connection).toBeNull();
  });

  it('does not clear the exposed connection when the disconnect write fails (no half-done state)', async () => {
    const connection = buildConnection();
    mockStartXAuth.mockResolvedValue({ success: true, connection });
    mockRevokeXToken.mockResolvedValue(true);
    mockClearXConnectionAndConsent.mockRejectedValue(new Error('firestore error'));

    const { result } = renderHook(() => useXAuth());

    await act(async () => {
      await result.current.connectX();
    });

    let success = true;
    await act(async () => {
      success = await result.current.disconnectX(connection);
    });

    expect(success).toBe(false);
    expect(result.current.error).toBe('firestore error');
    // 失敗時は connection・settings.autoPostConsent のどちらも書き換わらない
    // (connection はクリアされず直前の値のまま残る)
    expect(result.current.connection).not.toBeNull();
  });
});
