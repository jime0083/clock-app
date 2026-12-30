/**
 * checkSquatCompletion tests:
 * - duplicate-prevention of penalty tweets (Problem 20/21/26)
 * - server-side oversleep counting (stats.totalFailures / monthlyFailures,
 *   requirements.md 3-3, Phase 30-6)
 */

const mockUsersGet = jest.fn();
const mockUserDocUpdate = jest.fn();
const mockPenaltyPostsAdd = jest.fn();

// In-memory per-test store backing `db.collection('users').doc(id)`. This
// lets a transaction's tx.get() see the same fixture data the test set up
// via userDoc(), and lets tx.update()/doc().update() mutate it so a second
// wrapped() call in the same test (re-run / retry scenarios) observes the
// previous run's writes (e.g. failureCountedAt).
let usersStore: Record<string, Record<string, unknown>> = {};

// A real Firestore serverTimestamp() resolves to "now" once written. The
// mock below returns a fixed literal (so existing assertions on the literal
// keep working), but when a patch is actually applied to the store we swap
// it for something that resolves to "now" so subsequent reads behave like
// production.
function resolveStoredValue(value: unknown): unknown {
  if (value === 'MOCK_SERVER_TIMESTAMP') {
    return { toMillis: () => Date.now() + 1 };
  }
  return value;
}

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let obj = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = obj[key];
    if (typeof next !== 'object' || next === null) {
      obj[key] = {};
    }
    obj = obj[key] as Record<string, unknown>;
  }
  obj[parts[parts.length - 1]] = resolveStoredValue(value);
}

function applyPatch(id: string, patch: Record<string, unknown>): void {
  const target = usersStore[id] || (usersStore[id] = {});
  for (const [key, value] of Object.entries(patch)) {
    setPath(target, key, value);
  }
}

jest.mock('firebase-admin', () => {
  const firestoreFn = jest.fn(() => ({
    collection: (name: string) => {
      if (name === 'users') {
        return {
          get: mockUsersGet,
          doc: (id: string) => ({
            get: () => Promise.resolve({ data: () => usersStore[id] }),
            update: (patch: Record<string, unknown>) => {
              mockUserDocUpdate(id, patch);
              applyPatch(id, patch);
              return Promise.resolve();
            },
          }),
        };
      }
      if (name === 'penaltyPosts') {
        return { add: (data: unknown) => mockPenaltyPostsAdd(data) };
      }
      return { add: jest.fn(), get: jest.fn(), doc: jest.fn(() => ({ update: jest.fn(), get: jest.fn() })) };
    },
    runTransaction: async (
      fn: (tx: {
        get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
        update: (ref: { update: (patch: unknown) => Promise<void> }, patch: unknown) => void;
      }) => Promise<unknown>
    ) => {
      const tx = {
        get: (ref: { get: () => Promise<unknown> }) => ref.get(),
        update: (ref: { update: (patch: unknown) => Promise<void> }, patch: unknown) => {
          ref.update(patch);
        },
      };
      return fn(tx);
    },
  }) as unknown) as jest.Mock;
  (firestoreFn as unknown as { FieldValue: unknown }).FieldValue = {
    serverTimestamp: jest.fn(() => 'MOCK_SERVER_TIMESTAMP'),
  };

  return {
    initializeApp: jest.fn(),
    firestore: firestoreFn,
    messaging: jest.fn(() => ({ send: jest.fn() })),
  };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
const functionsTest = require('firebase-functions-test')();

import { checkSquatCompletion } from '../index';

const NOW_MS = Date.parse('2026-07-06T00:20:00.000Z'); // 2026-07-06 09:20 JST

const userDoc = (id: string, data: Record<string, unknown>) => {
  usersStore[id] = data;
  return {
    id,
    data: () => usersStore[id],
  };
};

const connectedXUser = {
  snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
  settings: { language: 'ja', autoPostConsent: true },
};

describe('checkSquatCompletion - duplicate prevention (Problem 20/21/26)', () => {
  const wrapped = functionsTest.wrap(checkSquatCompletion);

  beforeEach(() => {
    jest.clearAllMocks();
    usersStore = {};
    jest.useFakeTimers({ now: NOW_MS });
    mockUserDocUpdate.mockResolvedValue(undefined);
    mockPenaltyPostsAdd.mockResolvedValue(undefined);
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: { id: 'tweet-123' } }),
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  afterAll(() => {
    functionsTest.cleanup();
  });

  it('should NOT post a penalty before the 5-minute window (no client failure reported)', async () => {
    mockUsersGet.mockResolvedValue({
      docs: [
        userDoc('user-1', {
          ...connectedXUser,
          lastAlarmSentAt: { toMillis: () => NOW_MS - 3 * 60 * 1000 }, // 3 min ago
        }),
      ],
    });

    await wrapped();

    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
  });

  it('should post a penalty once the 5-minute window has elapsed with no completion', async () => {
    mockUsersGet.mockResolvedValue({
      docs: [
        userDoc('user-1', {
          ...connectedXUser,
          lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 }, // 6 min ago
        }),
      ],
    });

    await wrapped();

    expect(mockPenaltyPostsAdd).toHaveBeenCalledTimes(1);
    expect(mockUserDocUpdate).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ penaltyPostedAt: 'MOCK_SERVER_TIMESTAMP' })
    );
  });

  it('should post immediately when the client already reported alarmFailedAt (before the 5-minute window)', async () => {
    mockUsersGet.mockResolvedValue({
      docs: [
        userDoc('user-1', {
          ...connectedXUser,
          lastAlarmSentAt: { toMillis: () => NOW_MS - 2 * 60 * 1000 }, // 2 min ago
          alarmFailedAt: { toMillis: () => NOW_MS - 60 * 1000 }, // reported 1 min ago, after the alarm
        }),
      ],
    });

    await wrapped();

    expect(mockPenaltyPostsAdd).toHaveBeenCalledTimes(1);
  });

  it('should NOT auto-post if the user has not consented (autoPostConsent !== true) (Problem 55)', async () => {
    mockUsersGet.mockResolvedValue({
      docs: [
        userDoc('user-1', {
          ...connectedXUser,
          settings: { language: 'ja', autoPostConsent: false },
          lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 }, // 6 min ago, would otherwise post
        }),
      ],
    });

    await wrapped();

    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
  });

  it('should NOT post a penalty if squats were completed after the alarm', async () => {
    mockUsersGet.mockResolvedValue({
      docs: [
        userDoc('user-1', {
          ...connectedXUser,
          lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
          squatCompletedAt: { toMillis: () => NOW_MS - 5 * 60 * 1000 }, // after the alarm
        }),
      ],
    });

    await wrapped();

    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
  });

  it('should NOT post a duplicate penalty if one was already posted for this alarm', async () => {
    mockUsersGet.mockResolvedValue({
      docs: [
        userDoc('user-1', {
          ...connectedXUser,
          lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
          penaltyPostedAt: { toMillis: () => NOW_MS - 5 * 60 * 1000 }, // after the alarm
        }),
      ],
    });

    await wrapped();

    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
  });

  it('should ignore stale data from a much older alarm (more than 30 minutes ago)', async () => {
    mockUsersGet.mockResolvedValue({
      docs: [
        userDoc('user-1', {
          ...connectedXUser,
          lastAlarmSentAt: { toMillis: () => NOW_MS - 40 * 60 * 1000 },
        }),
      ],
    });

    await wrapped();

    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
  });
});

describe('checkSquatCompletion - server-side failure counting (requirements.md 3-3, Phase 30-6)', () => {
  const wrapped = functionsTest.wrap(checkSquatCompletion);

  beforeEach(() => {
    jest.clearAllMocks();
    usersStore = {};
    jest.useFakeTimers({ now: NOW_MS });
    mockUserDocUpdate.mockResolvedValue(undefined);
    mockPenaltyPostsAdd.mockResolvedValue(undefined);
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: { id: 'tweet-123' } }),
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  afterAll(() => {
    functionsTest.cleanup();
  });

  const statsPatchFor = (id: string) =>
    mockUserDocUpdate.mock.calls.find(
      ([callId, patch]) => callId === id && Object.prototype.hasOwnProperty.call(patch, 'stats.totalFailures')
    )?.[1];

  it('increments totalFailures/monthlyFailures by exactly 1 for one oversleep, regardless of consent/X connection', async () => {
    userDoc('user-1', {
      settings: { language: 'ja', autoPostConsent: false, timezone: 'Asia/Tokyo' },
      snsConnections: { x: { connected: false } },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 }, // 6 min ago -> overslept
      stats: { totalFailures: 5, monthlyFailures: 2, currentMonth: '2026-07', monthlySquats: 30 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    const patch = statsPatchFor('user-1');
    expect(patch).toEqual(
      expect.objectContaining({
        'stats.totalFailures': 6,
        'stats.monthlyFailures': 3,
        'stats.currentMonth': '2026-07',
        'stats.monthlySquats': 30,
        failureCountedAt: 'MOCK_SERVER_TIMESTAMP',
      })
    );
    // Not posted: no consent and X not connected.
    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
  });

  it('does NOT double count on repeated runs for the same alarm (re-run / retried penalty post)', async () => {
    userDoc('user-1', {
      settings: { language: 'ja', autoPostConsent: true, timezone: 'Asia/Tokyo' },
      // X not connected -> post never succeeds -> penaltyPostedAt never set,
      // so every run retries the post, but failure stats must count once.
      snsConnections: { x: { connected: false } },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 0, monthlyFailures: 0, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();
    await wrapped();
    await wrapped();

    const statsUpdateCalls = mockUserDocUpdate.mock.calls.filter(
      ([id, patch]) => id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'stats.totalFailures')
    );
    expect(statsUpdateCalls).toHaveLength(1);
    expect(statsUpdateCalls[0][1]).toEqual(
      expect.objectContaining({ 'stats.totalFailures': 1, 'stats.monthlyFailures': 1 })
    );
  });

  it('resets monthlyFailures to 1 and monthlySquats to 0 when the month changes (user timezone)', async () => {
    userDoc('user-1', {
      settings: { language: 'ja', autoPostConsent: false, timezone: 'Asia/Tokyo' },
      snsConnections: { x: { connected: false } },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 10, monthlyFailures: 5, currentMonth: '2026-06', monthlySquats: 20 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    const patch = statsPatchFor('user-1');
    expect(patch).toEqual(
      expect.objectContaining({
        'stats.totalFailures': 11,
        'stats.monthlyFailures': 1,
        'stats.currentMonth': '2026-07',
        'stats.monthlySquats': 0,
      })
    );
  });

  it('determines the month boundary using the user timezone, not UTC', async () => {
    // At this instant it is still 2026-07-31 in UTC/Asia-Tokyo, but already
    // 2026-08-01 in Pacific/Kiritimati (UTC+14).
    const boundaryNow = Date.parse('2026-07-31T11:00:00.000Z');
    jest.useFakeTimers({ now: boundaryNow });

    userDoc('user-1', {
      settings: { language: 'ja', autoPostConsent: false, timezone: 'Pacific/Kiritimati' },
      snsConnections: { x: { connected: false } },
      lastAlarmSentAt: { toMillis: () => boundaryNow - 6 * 60 * 1000 },
      stats: { totalFailures: 3, monthlyFailures: 1, currentMonth: '2026-07', monthlySquats: 10 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    const patch = statsPatchFor('user-1');
    expect(patch).toEqual(
      expect.objectContaining({
        'stats.totalFailures': 4,
        'stats.monthlyFailures': 1,
        'stats.currentMonth': '2026-08',
        'stats.monthlySquats': 0,
      })
    );
  });
});
