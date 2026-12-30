import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteField,
  Timestamp,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  UserDocument,
  UserProfile,
  UserSettings,
  UserStats,
  SNSConnection,
  SNSConnections,
  SubscriptionStatus,
  defaultUserSettings,
  defaultSNSConnection,
  defaultUserStats,
  defaultSubscriptionStatus,
} from '@/types/firestore';
import { getLocalYearMonth } from '@/utils/dateUtils';

// ===== User Profile =====

export const getUserDocument = async (uid: string): Promise<UserDocument | null> => {
  try {
    const userRef = doc(db, 'users', uid);
    const userDoc = await getDoc(userRef);

    if (!userDoc.exists()) {
      return null;
    }

    return userDoc.data() as UserDocument;
  } catch (error) {
    console.error('Error getting user document:', error);
    throw error;
  }
};

export const createUserDocument = async (
  uid: string,
  profile: Partial<UserProfile>
): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    const now = Timestamp.now();

    const userDocument: UserDocument = {
      profile: {
        createdAt: now,
        email: profile.email || null,
        displayName: profile.displayName || null,
        photoURL: profile.photoURL || null,
      },
      settings: defaultUserSettings,
      snsConnections: {
        x: defaultSNSConnection,
      },
      stats: defaultUserStats,
      subscription: defaultSubscriptionStatus,
    };

    await setDoc(userRef, userDocument);
  } catch (error) {
    console.error('Error creating user document:', error);
    throw error;
  }
};

/**
 * Backfill fields missing from older document shapes (Problem 28).
 * Only fills in fields that are absent so existing values are never overwritten.
 */
export const migrateUserDocumentFields = async (
  uid: string,
  data: Record<string, unknown>
): Promise<void> => {
  try {
    const updates: Record<string, unknown> = {};

    const settings = (data.settings as Record<string, unknown>) || {};
    if (settings.setupCompleted === undefined) {
      updates['settings.setupCompleted'] = defaultUserSettings.setupCompleted;
    }
    if (settings.timezone === undefined) {
      updates['settings.timezone'] = defaultUserSettings.timezone;
    }
    if (settings.autoPostConsent === undefined) {
      updates['settings.autoPostConsent'] = defaultUserSettings.autoPostConsent;
    }
    if (settings.calibration === undefined) {
      updates['settings.calibration'] = defaultUserSettings.calibration;
    }
    // Legacy field name from the pre-userService document shape
    if ('calibrationData' in settings) {
      updates['settings.calibrationData'] = deleteField();
    }

    const stats = (data.stats as Record<string, unknown>) || {};
    if (stats.monthlySquats === undefined) {
      updates['stats.monthlySquats'] = defaultUserStats.monthlySquats;
    }

    if (data.subscription === undefined) {
      updates.subscription = defaultSubscriptionStatus;
    }

    const xConnection =
      ((data.snsConnections as Record<string, unknown>)?.x as Record<string, unknown>) || {};
    if (xConnection.refreshToken === undefined) {
      updates['snsConnections.x.refreshToken'] = null;
    }
    if (xConnection.username === undefined) {
      updates['snsConnections.x.username'] = null;
    }

    if (Object.keys(updates).length === 0) {
      return;
    }

    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, updates);
  } catch (error) {
    console.error('Error migrating user document fields:', error);
    throw error;
  }
};

/**
 * Update user document with arbitrary fields
 * Used for updating lastAlarmSentAt, squatCompletedAt, etc.
 */
export const updateUserDocument = async (
  uid: string,
  updates: Record<string, unknown>
): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, updates);
  } catch (error) {
    console.error('Error updating user document:', error);
    throw error;
  }
};

export const updateUserProfile = async (
  uid: string,
  profile: Partial<UserProfile>
): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, {
      'profile.email': profile.email,
      'profile.displayName': profile.displayName,
      'profile.photoURL': profile.photoURL,
    });
  } catch (error) {
    console.error('Error updating user profile:', error);
    throw error;
  }
};

// ===== User Settings =====

export const getUserSettings = async (uid: string): Promise<UserSettings | null> => {
  try {
    const userDoc = await getUserDocument(uid);
    return userDoc?.settings || null;
  } catch (error) {
    console.error('Error getting user settings:', error);
    throw error;
  }
};

export const updateUserSettings = async (
  uid: string,
  settings: Partial<UserSettings>
): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    const updates: Record<string, unknown> = {};

    if (settings.alarmTime !== undefined) {
      updates['settings.alarmTime'] = settings.alarmTime;
    }
    if (settings.alarmDays !== undefined) {
      updates['settings.alarmDays'] = settings.alarmDays;
    }
    if (settings.customAlarmSound !== undefined) {
      updates['settings.customAlarmSound'] = settings.customAlarmSound;
    }
    if (settings.calibration !== undefined) {
      updates['settings.calibration'] = settings.calibration;
    }
    if (settings.language !== undefined) {
      updates['settings.language'] = settings.language;
    }
    if (settings.setupCompleted !== undefined) {
      updates['settings.setupCompleted'] = settings.setupCompleted;
    }
    if (settings.timezone !== undefined) {
      updates['settings.timezone'] = settings.timezone;
    }
    if (settings.autoPostConsent !== undefined) {
      updates['settings.autoPostConsent'] = settings.autoPostConsent;
    }

    await updateDoc(userRef, updates);
  } catch (error) {
    console.error('Error updating user settings:', error);
    throw error;
  }
};

// ===== User Stats =====

export const getUserStats = async (uid: string): Promise<UserStats | null> => {
  try {
    const userDoc = await getUserDocument(uid);
    return userDoc?.stats || null;
  } catch (error) {
    console.error('Error getting user stats:', error);
    throw error;
  }
};

export const updateUserStats = async (uid: string, stats: Partial<UserStats>): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    const updates: Record<string, unknown> = {};

    if (stats.totalFailures !== undefined) {
      updates['stats.totalFailures'] = stats.totalFailures;
    }
    if (stats.monthlyFailures !== undefined) {
      updates['stats.monthlyFailures'] = stats.monthlyFailures;
    }
    if (stats.currentMonth !== undefined) {
      updates['stats.currentMonth'] = stats.currentMonth;
    }
    if (stats.totalSquats !== undefined) {
      updates['stats.totalSquats'] = stats.totalSquats;
    }
    if (stats.monthlySquats !== undefined) {
      updates['stats.monthlySquats'] = stats.monthlySquats;
    }

    await updateDoc(userRef, updates);
  } catch (error) {
    console.error('Error updating user stats:', error);
    throw error;
  }
};

export const incrementSquatCount = async (uid: string, count: number): Promise<void> => {
  try {
    const userDoc = await getUserDocument(uid);
    if (!userDoc) return;

    const currentMonth = getLocalYearMonth();
    const stats = userDoc.stats;

    // Reset monthly stats if month changed
    const newMonthlySquats =
      stats.currentMonth === currentMonth ? stats.monthlySquats + count : count;

    await updateUserStats(uid, {
      totalSquats: stats.totalSquats + count,
      monthlySquats: newMonthlySquats,
      currentMonth,
    });
  } catch (error) {
    console.error('Error incrementing squat count:', error);
    throw error;
  }
};

export const incrementFailureCount = async (uid: string): Promise<void> => {
  try {
    const userDoc = await getUserDocument(uid);
    if (!userDoc) return;

    const currentMonth = getLocalYearMonth();
    const stats = userDoc.stats;

    // Reset monthly stats if month changed
    const newMonthlyFailures = stats.currentMonth === currentMonth ? stats.monthlyFailures + 1 : 1;

    await updateUserStats(uid, {
      totalFailures: stats.totalFailures + 1,
      monthlyFailures: newMonthlyFailures,
      currentMonth,
    });
  } catch (error) {
    console.error('Error incrementing failure count:', error);
    throw error;
  }
};

// ===== SNS Connections =====

export const updateSNSConnection = async (
  uid: string,
  platform: 'x' | 'instagram',
  connection: SNSConnection
): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, {
      [`snsConnections.${platform}`]: connection,
    });
  } catch (error) {
    console.error(`Error updating ${platform} connection:`, error);
    throw error;
  }
};

export const updateXConnection = async (
  uid: string,
  connection: Partial<SNSConnections['x']>
): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    const updates: Record<string, unknown> = {};

    if (connection.connected !== undefined) {
      updates['snsConnections.x.connected'] = connection.connected;
    }
    if (connection.accessToken !== undefined) {
      updates['snsConnections.x.accessToken'] = connection.accessToken;
    }
    if (connection.refreshToken !== undefined) {
      updates['snsConnections.x.refreshToken'] = connection.refreshToken;
    }
    if (connection.connectedAt !== undefined) {
      updates['snsConnections.x.connectedAt'] = connection.connectedAt;
    }
    if (connection.username !== undefined) {
      updates['snsConnections.x.username'] = connection.username;
    }

    await updateDoc(userRef, updates);
  } catch (error) {
    console.error('Error updating X connection:', error);
    throw error;
  }
};

export const disconnectX = async (uid: string): Promise<void> => {
  try {
    await updateXConnection(uid, {
      connected: false,
      accessToken: null,
      refreshToken: null,
      connectedAt: null,
      username: null,
    });
  } catch (error) {
    console.error('Error disconnecting X:', error);
    throw error;
  }
};

/**
 * Reset the X connection and revoke the auto-post consent together, in a
 * single Firestore update. A disconnect must never leave
 * settings.autoPostConsent at true while snsConnections.x is cleared —
 * writing both fields in one updateDoc call means they always succeed or
 * fail together, so a write failure can't leave consent ON with no
 * connection (Problem 62 / 31-6).
 */
export const clearXConnectionAndConsent = async (uid: string): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    await updateDoc(userRef, {
      'snsConnections.x': defaultSNSConnection,
      'settings.autoPostConsent': false,
    });
  } catch (error) {
    console.error('Error clearing X connection and consent:', error);
    throw error;
  }
};

// ===== Subscription =====

export const getSubscriptionStatus = async (uid: string): Promise<SubscriptionStatus | null> => {
  try {
    const userDoc = await getUserDocument(uid);
    return userDoc?.subscription || null;
  } catch (error) {
    console.error('Error getting subscription status:', error);
    throw error;
  }
};

export const updateSubscriptionStatus = async (
  uid: string,
  subscription: Partial<SubscriptionStatus>
): Promise<void> => {
  try {
    const userRef = doc(db, 'users', uid);
    const updates: Record<string, unknown> = {};

    if (subscription.isActive !== undefined) {
      updates['subscription.isActive'] = subscription.isActive;
    }
    if (subscription.plan !== undefined) {
      updates['subscription.plan'] = subscription.plan;
    }
    if (subscription.expiresAt !== undefined) {
      updates['subscription.expiresAt'] = subscription.expiresAt;
    }
    if (subscription.purchasedAt !== undefined) {
      updates['subscription.purchasedAt'] = subscription.purchasedAt;
    }

    await updateDoc(userRef, updates);
  } catch (error) {
    console.error('Error updating subscription status:', error);
    throw error;
  }
};
