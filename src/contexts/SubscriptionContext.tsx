import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  ReactNode,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { PurchasesPackage, PurchasesOffering } from 'react-native-purchases';
import { useAuth } from './AuthContext';
import {
  initializePurchases,
  setRevenueCatUserId,
  logoutRevenueCat,
  checkSubscriptionStatus,
  getActivePlanType,
  getOfferings,
  purchasePackage,
  restorePurchases,
  syncSubscriptionToFirestore,
  PlanType,
} from '@/services/purchaseService';

interface SubscriptionContextType {
  isSubscribed: boolean;
  planType: PlanType;
  isLoading: boolean;
  offerings: PurchasesOffering | null;
  purchase: (pkg: PurchasesPackage) => Promise<boolean>;
  restore: () => Promise<boolean>;
  refreshSubscriptionStatus: () => Promise<void>;
}

const SubscriptionContext = createContext<SubscriptionContextType | undefined>(undefined);

interface SubscriptionProviderProps {
  children: ReactNode;
}

export const SubscriptionProvider: React.FC<SubscriptionProviderProps> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [planType, setPlanType] = useState<PlanType>('none');
  const [isLoading, setIsLoading] = useState(true);
  const [offerings, setOfferings] = useState<PurchasesOffering | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  // Mirrored into refs so the AppState listener (registered once) always
  // reads the latest values without needing to re-subscribe on every render.
  const userUidRef = useRef<string | undefined>(user?.uid);
  const isReadyRef = useRef(false);
  const appStateRef = useRef(AppState.currentState);

  useEffect(() => {
    userUidRef.current = user?.uid;
  }, [user?.uid]);

  useEffect(() => {
    isReadyRef.current = isInitialized && isAuthenticated;
  }, [isInitialized, isAuthenticated]);

  // Initialize RevenueCat
  useEffect(() => {
    const initialize = async () => {
      try {
        await initializePurchases();
        setIsInitialized(true);
      } catch (error) {
        console.error('Failed to initialize purchases:', error);
        setIsLoading(false);
      }
    };

    initialize();
  }, []);

  // Handle user authentication changes
  useEffect(() => {
    // Problem 63: if this effect is superseded (deps change again) before its
    // async work finishes, the stale run's final setIsLoading(false) must not
    // overwrite the new run's setIsLoading(true) — guard it with this flag,
    // flipped by the cleanup function below.
    let isCancelled = false;

    const handleAuthChange = async () => {
      if (!isInitialized) return;

      if (isAuthenticated && user?.uid) {
        // Problem 63: a prior run of this effect (e.g. while Firebase auth
        // was still restoring) may have already set isLoading to false for
        // an unauthenticated state. Reset it to true before confirming the
        // now-logged-in user's subscription, so screens gated on
        // isSubscriptionLoading (src/utils/appScreen.ts) don't briefly show
        // the paywall while RevenueCat is still being checked.
        setIsLoading(true);
        try {
          await setRevenueCatUserId(user.uid);
          await refreshSubscriptionStatus();
          await loadOfferings();
          // 起動時(ログイン時を含む)の有効期限・状態の保存(requirements.md 3-5)。
          // 失敗してもアプリの動きは止めない(関数内でログのみ)
          await syncSubscriptionToFirestore(user.uid);
        } catch (error) {
          console.error('Error setting up subscription:', error);
        }
      } else {
        await logoutRevenueCat();
        // Problem 63: if the user logged back in while this (now-stale)
        // unauthenticated run was still awaiting logoutRevenueCat, applying
        // these resets would overwrite the newer, authenticated run's result
        // (e.g. isSubscribed flips back to false after it was correctly set
        // to true). Skip them once superseded.
        if (!isCancelled) {
          setIsSubscribed(false);
          setPlanType('none');
          setOfferings(null);
        }
      }
      if (!isCancelled) {
        setIsLoading(false);
      }
    };

    handleAuthChange();

    return () => {
      isCancelled = true;
    };
  }, [isAuthenticated, user?.uid, isInitialized]);

  // 復帰時(AppState が active になったとき)の有効期限・状態の保存(requirements.md
  // 3-5)。登録は一度だけ行い、最新のログイン状態は ref 経由で読む
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      const uid = userUidRef.current;
      if (
        appStateRef.current.match(/inactive|background/) &&
        nextAppState === 'active' &&
        isReadyRef.current &&
        uid
      ) {
        syncSubscriptionToFirestore(uid);
      }
      appStateRef.current = nextAppState;
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, []);

  const refreshSubscriptionStatus = useCallback(async () => {
    if (!user?.uid) return;

    try {
      const subscribed = await checkSubscriptionStatus(user.uid);
      setIsSubscribed(subscribed);
      const plan = await getActivePlanType(user.uid);
      setPlanType(plan);
    } catch (error) {
      console.error('Error refreshing subscription status:', error);
    }
  }, [user?.uid]);

  const loadOfferings = useCallback(async () => {
    try {
      const currentOffering = await getOfferings();
      setOfferings(currentOffering);
    } catch (error) {
      console.error('Error loading offerings:', error);
    }
  }, []);

  const purchase = useCallback(
    async (pkg: PurchasesPackage): Promise<boolean> => {
      try {
        const result = await purchasePackage(pkg);
        if (result.success) {
          setIsSubscribed(true);
          if (user?.uid) {
            setPlanType(await getActivePlanType(user.uid));
            // 購入成功時の有効期限・状態の保存(requirements.md 3-5)
            await syncSubscriptionToFirestore(user.uid);
          }
          return true;
        }
        return false;
      } catch (error) {
        console.error('Error purchasing:', error);
        return false;
      }
    },
    [user?.uid]
  );

  const restore = useCallback(async (): Promise<boolean> => {
    try {
      const result = await restorePurchases();
      if (result.success) {
        setIsSubscribed(true);
        if (user?.uid) {
          setPlanType(await getActivePlanType(user.uid));
          // 復元成功時の有効期限・状態の保存(requirements.md 3-5)
          await syncSubscriptionToFirestore(user.uid);
        }
        return true;
      }
      return false;
    } catch (error) {
      console.error('Error restoring:', error);
      return false;
    }
  }, [user?.uid]);

  return (
    <SubscriptionContext.Provider
      value={{
        isSubscribed,
        planType,
        isLoading,
        offerings,
        purchase,
        restore,
        refreshSubscriptionStatus,
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
};

export const useSubscription = (): SubscriptionContextType => {
  const context = useContext(SubscriptionContext);
  if (!context) {
    throw new Error('useSubscription must be used within a SubscriptionProvider');
  }
  return context;
};
