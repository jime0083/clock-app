/**
 * SubscriptionContext tests (32-1)
 *
 * Verifies that users.subscription is synced to Firestore at the four
 * required timings (requirements.md 3-5 / progress.txt 32-1):
 *   1. App launch / login
 *   2. Foreground resume (AppState -> active)
 *   3. Purchase success
 *   4. Restore success
 *
 * The real purchaseService mapping logic is covered separately in
 * purchaseService.test.ts; here we only verify the *context* calls
 * syncSubscriptionToFirestore at the right times with the right uid.
 */
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';

// react-native-purchases is only referenced for types in SubscriptionContext,
// but mock it defensively in case it's pulled in transitively.
jest.mock('react-native-purchases', () => ({}));

const mockUseAuth = jest.fn();
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

const mockInitializePurchases = jest.fn();
const mockSetRevenueCatUserId = jest.fn();
const mockLogoutRevenueCat = jest.fn();
const mockCheckSubscriptionStatus = jest.fn();
const mockGetActivePlanType = jest.fn();
const mockGetOfferings = jest.fn();
const mockPurchasePackage = jest.fn();
const mockRestorePurchases = jest.fn();
const mockSyncSubscriptionToFirestore = jest.fn();

jest.mock('../../services/purchaseService', () => ({
  initializePurchases: (...args: unknown[]) => mockInitializePurchases(...args),
  setRevenueCatUserId: (...args: unknown[]) => mockSetRevenueCatUserId(...args),
  logoutRevenueCat: (...args: unknown[]) => mockLogoutRevenueCat(...args),
  checkSubscriptionStatus: (...args: unknown[]) => mockCheckSubscriptionStatus(...args),
  getActivePlanType: (...args: unknown[]) => mockGetActivePlanType(...args),
  getOfferings: (...args: unknown[]) => mockGetOfferings(...args),
  purchasePackage: (...args: unknown[]) => mockPurchasePackage(...args),
  restorePurchases: (...args: unknown[]) => mockRestorePurchases(...args),
  syncSubscriptionToFirestore: (...args: unknown[]) => mockSyncSubscriptionToFirestore(...args),
}));

import { SubscriptionProvider, useSubscription } from '../../contexts/SubscriptionContext';

describe('SubscriptionContext - syncSubscriptionToFirestore at the four timings (32-1)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockInitializePurchases.mockResolvedValue(undefined);
    mockSetRevenueCatUserId.mockResolvedValue(undefined);
    mockLogoutRevenueCat.mockResolvedValue(undefined);
    mockCheckSubscriptionStatus.mockResolvedValue(true);
    mockGetActivePlanType.mockResolvedValue('monthly');
    mockGetOfferings.mockResolvedValue(null);
    mockSyncSubscriptionToFirestore.mockResolvedValue(undefined);
  });

  it('syncs on app launch / login', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' }, isAuthenticated: true });

    renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockSyncSubscriptionToFirestore).toHaveBeenCalledWith('user-1');
    });
  });

  it('does not sync on launch when there is no authenticated user', async () => {
    mockUseAuth.mockReturnValue({ user: null, isAuthenticated: false });

    renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockLogoutRevenueCat).toHaveBeenCalled();
    });

    expect(mockSyncSubscriptionToFirestore).not.toHaveBeenCalled();
  });

  it('syncs when the app resumes from the background (AppState -> active)', async () => {
    (AppState as unknown as { currentState: string }).currentState = 'background';
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' }, isAuthenticated: true });

    renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockSetRevenueCatUserId).toHaveBeenCalled();
    });
    mockSyncSubscriptionToFirestore.mockClear();

    const addEventListenerMock = AppState.addEventListener as jest.Mock;
    const changeCall = addEventListenerMock.mock.calls.find(call => call[0] === 'change');
    expect(changeCall).toBeTruthy();
    const handler = changeCall?.[1] as (state: string) => void;

    act(() => {
      handler('active');
    });

    expect(mockSyncSubscriptionToFirestore).toHaveBeenCalledWith('user-1');
  });

  it('does not sync on a no-op AppState change (active -> active)', async () => {
    (AppState as unknown as { currentState: string }).currentState = 'active';
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' }, isAuthenticated: true });

    renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockSetRevenueCatUserId).toHaveBeenCalled();
    });
    mockSyncSubscriptionToFirestore.mockClear();

    const addEventListenerMock = AppState.addEventListener as jest.Mock;
    const changeCall = addEventListenerMock.mock.calls.find(call => call[0] === 'change');
    const handler = changeCall?.[1] as (state: string) => void;

    act(() => {
      handler('active');
    });

    expect(mockSyncSubscriptionToFirestore).not.toHaveBeenCalled();
  });

  it('syncs on purchase success', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' }, isAuthenticated: true });
    mockPurchasePackage.mockResolvedValue({ success: true });

    const { result } = renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockSetRevenueCatUserId).toHaveBeenCalled();
    });
    mockSyncSubscriptionToFirestore.mockClear();

    await act(async () => {
      // @ts-expect-error - only uid is needed by the mocked purchasePackage
      await result.current.purchase({});
    });

    expect(mockSyncSubscriptionToFirestore).toHaveBeenCalledWith('user-1');
  });

  it('does not sync when the purchase fails/is cancelled', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' }, isAuthenticated: true });
    mockPurchasePackage.mockResolvedValue({ success: false, error: 'cancelled' });

    const { result } = renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockSetRevenueCatUserId).toHaveBeenCalled();
    });
    mockSyncSubscriptionToFirestore.mockClear();

    await act(async () => {
      // @ts-expect-error - only uid is needed by the mocked purchasePackage
      await result.current.purchase({});
    });

    expect(mockSyncSubscriptionToFirestore).not.toHaveBeenCalled();
  });

  it('syncs on restore success', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' }, isAuthenticated: true });
    mockRestorePurchases.mockResolvedValue({ success: true });

    const { result } = renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockSetRevenueCatUserId).toHaveBeenCalled();
    });
    mockSyncSubscriptionToFirestore.mockClear();

    await act(async () => {
      await result.current.restore();
    });

    expect(mockSyncSubscriptionToFirestore).toHaveBeenCalledWith('user-1');
  });

  it('does not sync when the restore fails', async () => {
    mockUseAuth.mockReturnValue({ user: { uid: 'user-1' }, isAuthenticated: true });
    mockRestorePurchases.mockResolvedValue({ success: false, error: 'no purchases' });

    const { result } = renderHook(() => useSubscription(), { wrapper: SubscriptionProvider });

    await waitFor(() => {
      expect(mockSetRevenueCatUserId).toHaveBeenCalled();
    });
    mockSyncSubscriptionToFirestore.mockClear();

    await act(async () => {
      await result.current.restore();
    });

    expect(mockSyncSubscriptionToFirestore).not.toHaveBeenCalled();
  });
});
