/**
 * Purchase Service Unit Tests
 *
 * Tests subscription status checking including admin bypass functionality.
 */

import {
  checkSubscriptionStatus,
  logoutRevenueCat,
  syncSubscriptionToFirestore,
} from '../../services/purchaseService';

// Mock RevenueCat
jest.mock('react-native-purchases', () => ({
  configure: jest.fn(),
  logIn: jest.fn(),
  logOut: jest.fn(),
  isAnonymous: jest.fn(),
  getCustomerInfo: jest.fn(),
  getOfferings: jest.fn(),
  purchasePackage: jest.fn(),
  restorePurchases: jest.fn(),
}));

// Mock Platform
jest.mock('react-native', () => ({
  Platform: {
    OS: 'ios',
  },
}));

// Mock authService
jest.mock('../../services/authService', () => ({
  checkIsAdmin: jest.fn(),
}));

// Mock userService (syncSubscriptionToFirestore delegates the Firestore
// write to updateSubscriptionStatus — see 32-1)
jest.mock('../../services/userService', () => ({
  updateSubscriptionStatus: jest.fn(),
}));

// Mock firebase/firestore's Timestamp (used by syncSubscriptionToFirestore to
// convert RevenueCat's ISO expirationDate string into a Firestore Timestamp)
jest.mock('firebase/firestore', () => ({
  Timestamp: {
    fromDate: jest.fn((date: Date) => ({ __mockTimestamp: date.toISOString() })),
  },
}));

import Purchases, { CustomerInfo } from 'react-native-purchases';
import { checkIsAdmin } from '../../services/authService';
import { updateSubscriptionStatus } from '../../services/userService';

const mockedCheckIsAdmin = checkIsAdmin as jest.MockedFunction<typeof checkIsAdmin>;
const mockedGetCustomerInfo = Purchases.getCustomerInfo as jest.MockedFunction<
  typeof Purchases.getCustomerInfo
>;
const mockedIsAnonymous = Purchases.isAnonymous as jest.MockedFunction<
  typeof Purchases.isAnonymous
>;
const mockedLogOut = Purchases.logOut as jest.MockedFunction<typeof Purchases.logOut>;
const mockedUpdateSubscriptionStatus = updateSubscriptionStatus as jest.MockedFunction<
  typeof updateSubscriptionStatus
>;

describe('purchaseService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('checkSubscriptionStatus', () => {
    it('should return true for admin users without checking RevenueCat', async () => {
      // Setup: User is admin
      mockedCheckIsAdmin.mockResolvedValue(true);

      const result = await checkSubscriptionStatus('admin-uid');

      expect(result).toBe(true);
      expect(mockedCheckIsAdmin).toHaveBeenCalledWith('admin-uid');
      // RevenueCat should NOT be called for admin users
      expect(mockedGetCustomerInfo).not.toHaveBeenCalled();
    });

    it('should return true for subscribed non-admin users', async () => {
      // Setup: User is not admin but has active subscription
      mockedCheckIsAdmin.mockResolvedValue(false);
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: {
          active: {
            'Okiroya Pro': {
              identifier: 'Okiroya Pro',
              isActive: true,
              willRenew: true,
              periodType: 'NORMAL',
              latestPurchaseDate: '2024-01-01',
              originalPurchaseDate: '2024-01-01',
              expirationDate: '2024-02-01',
              productIdentifier: 'com.okiroya.app.monthly',
              isSandbox: false,
              ownershipType: 'PURCHASED',
            },
          },
          all: {},
        },
        originalAppUserId: 'user-uid',
        managementURL: null,
        originalPurchaseDate: null,
        firstSeen: '2024-01-01',
        requestDate: '2024-01-15',
        allPurchaseDates: {},
        allExpirationDates: {},
        activeSubscriptions: ['com.okiroya.app.monthly'],
        allPurchasedProductIdentifiers: ['com.okiroya.app.monthly'],
        nonSubscriptionTransactions: [],
        latestExpirationDate: '2024-02-01',
      } as any);

      const result = await checkSubscriptionStatus('user-uid');

      expect(result).toBe(true);
      expect(mockedCheckIsAdmin).toHaveBeenCalledWith('user-uid');
      expect(mockedGetCustomerInfo).toHaveBeenCalled();
    });

    it('should return false for non-admin users without subscription', async () => {
      // Setup: User is not admin and has no subscription
      mockedCheckIsAdmin.mockResolvedValue(false);
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: {
          active: {},
          all: {},
        },
        originalAppUserId: 'user-uid',
        managementURL: null,
        originalPurchaseDate: null,
        firstSeen: '2024-01-01',
        requestDate: '2024-01-15',
        allPurchaseDates: {},
        allExpirationDates: {},
        activeSubscriptions: [],
        allPurchasedProductIdentifiers: [],
        nonSubscriptionTransactions: [],
        latestExpirationDate: null,
      } as any);

      const result = await checkSubscriptionStatus('user-uid');

      expect(result).toBe(false);
    });

    it('should return false for users with expired subscription', async () => {
      // Setup: User has expired subscription (not in active entitlements)
      mockedCheckIsAdmin.mockResolvedValue(false);
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: {
          active: {},
          all: {
            pro: {
              identifier: 'pro',
              isActive: false,
              expirationDate: '2023-12-01', // Expired
            },
          },
        },
        originalAppUserId: 'user-uid',
        activeSubscriptions: [],
      } as any);

      const result = await checkSubscriptionStatus('user-uid');

      expect(result).toBe(false);
    });

    it('should return false when RevenueCat throws error', async () => {
      // Setup: RevenueCat throws error
      mockedCheckIsAdmin.mockResolvedValue(false);
      mockedGetCustomerInfo.mockRejectedValue(new Error('Network error'));

      const result = await checkSubscriptionStatus('user-uid');

      expect(result).toBe(false);
    });

    it('should return true if admin check passes even when RevenueCat would fail', async () => {
      // This ensures admin bypass works correctly
      mockedCheckIsAdmin.mockResolvedValue(true);

      const result = await checkSubscriptionStatus('admin-uid');

      expect(result).toBe(true);
      // RevenueCat should never be called
      expect(mockedGetCustomerInfo).not.toHaveBeenCalled();
    });

    it('should return false when admin check throws error', async () => {
      // Setup: Admin check fails
      mockedCheckIsAdmin.mockRejectedValue(new Error('Firestore error'));
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: {
          active: {},
          all: {},
        },
      } as any);

      const result = await checkSubscriptionStatus('user-uid');

      // Should still check RevenueCat and return false since entitlements empty
      expect(result).toBe(false);
    });
  });

  describe('logoutRevenueCat', () => {
    it('should not call logOut when the current user is anonymous', async () => {
      mockedIsAnonymous.mockResolvedValue(true);

      await logoutRevenueCat();

      expect(mockedIsAnonymous).toHaveBeenCalled();
      expect(mockedLogOut).not.toHaveBeenCalled();
    });

    it('should call logOut as before when the current user is logged in', async () => {
      mockedIsAnonymous.mockResolvedValue(false);
      mockedLogOut.mockResolvedValue({} as unknown as CustomerInfo);

      await logoutRevenueCat();

      expect(mockedIsAnonymous).toHaveBeenCalled();
      expect(mockedLogOut).toHaveBeenCalled();
    });

    it('should still attempt logOut when isAnonymous() itself fails', async () => {
      mockedIsAnonymous.mockRejectedValue(new Error('isAnonymous failed'));
      mockedLogOut.mockResolvedValue({} as unknown as CustomerInfo);

      await logoutRevenueCat();

      expect(mockedLogOut).toHaveBeenCalled();
    });
  });

  // 32-1: 起動時・復帰時・購入時・復元時の4箇所が呼ぶ共通の保存処理
  describe('syncSubscriptionToFirestore', () => {
    it('saves isActive=true, plan, and expiresAt for a subscribed (monthly) user', async () => {
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: {
          active: {
            'Okiroya Pro': {
              productIdentifier: 'com.okiroya.app.monthly',
              expirationDate: '2026-02-01T00:00:00Z',
            },
          },
        },
      } as unknown as CustomerInfo);

      await syncSubscriptionToFirestore('user-uid');

      expect(mockedUpdateSubscriptionStatus).toHaveBeenCalledWith('user-uid', {
        isActive: true,
        plan: 'monthly',
        expiresAt: { __mockTimestamp: '2026-02-01T00:00:00.000Z' },
      });
    });

    it('saves isActive=true and plan=yearly for a yearly subscriber', async () => {
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: {
          active: {
            'Okiroya Pro': {
              productIdentifier: 'com.okiroya.app.yearly',
              expirationDate: '2027-01-01T00:00:00Z',
            },
          },
        },
      } as unknown as CustomerInfo);

      await syncSubscriptionToFirestore('user-uid');

      expect(mockedUpdateSubscriptionStatus).toHaveBeenCalledWith(
        'user-uid',
        expect.objectContaining({ isActive: true, plan: 'yearly' })
      );
    });

    // 完了条件(2): 未購入の場合は isActive=false・expiresAt=null
    it('saves isActive=false, plan=null, expiresAt=null when there is no active entitlement (not purchased)', async () => {
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: { active: {} },
      } as unknown as CustomerInfo);

      await syncSubscriptionToFirestore('user-uid');

      expect(mockedUpdateSubscriptionStatus).toHaveBeenCalledWith('user-uid', {
        isActive: false,
        plan: null,
        expiresAt: null,
      });
    });

    it('does not throw and does not write to Firestore when RevenueCat throws', async () => {
      mockedGetCustomerInfo.mockRejectedValue(new Error('Network error'));

      await expect(syncSubscriptionToFirestore('user-uid')).resolves.toBeUndefined();
      expect(mockedUpdateSubscriptionStatus).not.toHaveBeenCalled();
    });

    it('does not throw when the Firestore write itself fails', async () => {
      mockedGetCustomerInfo.mockResolvedValue({
        entitlements: { active: {} },
      } as unknown as CustomerInfo);
      mockedUpdateSubscriptionStatus.mockRejectedValue(new Error('Firestore write failed'));

      await expect(syncSubscriptionToFirestore('user-uid')).resolves.toBeUndefined();
    });
  });
});
