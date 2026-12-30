/**
 * checkSquatCompletion tests:
 * - duplicate-prevention of penalty tweets (Problem 20/21/26)
 * - server-side oversleep counting (stats.totalFailures / monthlyFailures,
 *   requirements.md 3-3, Phase 30-6)
 */

const mockUsersGet = jest.fn();
const mockUserDocUpdate = jest.fn();
const mockPenaltyPostsAdd = jest.fn();
const mockAdminUsersGet = jest.fn();

// In-memory per-test store backing `db.collection('users').doc(id)`. This
// lets a transaction's tx.get() see the same fixture data the test set up
// via userDoc(), and lets tx.update()/doc().update() mutate it so a second
// wrapped() call in the same test (re-run / retry scenarios) observes the
// previous run's writes (e.g. failureCountedAt).
let usersStore: Record<string, Record<string, unknown>> = {};

// When set to a user id, that user's `doc(id).get()` (used by
// recordFailureForUser's transaction) rejects, simulating a failed stats
// increment so a test can assert the post is skipped for that run.
let forceGetErrorForUserId: string | null = null;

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
            get: () => {
              if (id === forceGetErrorForUserId) {
                return Promise.reject(new Error('Simulated Firestore get failure'));
              }
              return Promise.resolve({ data: () => usersStore[id] });
            },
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
      if (name === 'adminUsers') {
        return { get: mockAdminUsersGet };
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

// Subscribed well within the paid period (requirements.md 3-5), used as the
// default for tests that are not about subscription gating itself (32-4).
const ACTIVE_SUBSCRIPTION = {
  expiresAt: { toMillis: () => NOW_MS + 30 * 24 * 60 * 60 * 1000 },
};

const connectedXUser = {
  snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
  settings: { language: 'ja', autoPostConsent: true },
  subscription: ACTIVE_SUBSCRIPTION,
};

describe('checkSquatCompletion - duplicate prevention (Problem 20/21/26)', () => {
  const wrapped = functionsTest.wrap(checkSquatCompletion);

  beforeEach(() => {
    jest.clearAllMocks();
    usersStore = {};
    jest.useFakeTimers({ now: NOW_MS });
    mockUserDocUpdate.mockResolvedValue(undefined);
    mockPenaltyPostsAdd.mockResolvedValue(undefined);
    mockAdminUsersGet.mockResolvedValue({ docs: [] });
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
    mockAdminUsersGet.mockResolvedValue({ docs: [] });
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
      subscription: ACTIVE_SUBSCRIPTION,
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
      subscription: ACTIVE_SUBSCRIPTION,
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
      subscription: ACTIVE_SUBSCRIPTION,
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
      subscription: ACTIVE_SUBSCRIPTION,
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

describe('checkSquatCompletion - penalty post content (requirements.md 3-4, Phase 30-8)', () => {
  const wrapped = functionsTest.wrap(checkSquatCompletion);

  beforeEach(() => {
    jest.clearAllMocks();
    usersStore = {};
    forceGetErrorForUserId = null;
    jest.useFakeTimers({ now: NOW_MS });
    mockUserDocUpdate.mockResolvedValue(undefined);
    mockPenaltyPostsAdd.mockResolvedValue(undefined);
    mockAdminUsersGet.mockResolvedValue({ docs: [] });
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

  // Reads the tweet text posted via the mocked X API call (POST /2/tweets).
  const postedText = (): string => {
    const fetchMock = (global as unknown as { fetch: jest.Mock }).fetch;
    const call = fetchMock.mock.calls.find(
      ([url]: [string]) => url === 'https://api.twitter.com/2/tweets'
    );
    if (!call) {
      throw new Error('No tweet was posted');
    }
    const body = JSON.parse((call[1] as { body: string }).body);
    return body.text as string;
  };

  // X's weighted character count (twitter-text's default config): code
  // points 0-4351 weigh 1, everything else (including CJK) weighs 2.
  const weightedLength = (text: string): number => {
    let total = 0;
    for (const ch of text) {
      const codePoint = ch.codePointAt(0) ?? 0;
      total += codePoint <= 4351 ? 1 : 2;
    }
    return total;
  };

  it('posts the exact Japanese penalty text from requirements.md 3-4, using post-increment N/M', async () => {
    userDoc('user-1', {
      subscription: ACTIVE_SUBSCRIPTION,
      snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
      settings: { language: 'ja', autoPostConsent: true, alarmTime: '07:00', timezone: 'Asia/Tokyo' },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 0, monthlyFailures: 0, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    expect(postedText()).toBe(
      '本日07:00に起きる予定でしたが寝坊しました\n' +
        '明日は寝坊しないようにします\n' +
        '#寝坊してないかフォロワーがチェック\n' +
        '#スクワットで確実に起きる目覚ましアプリ\n' +
        '#オキロヤ\n' +
        '#今月1回目の寝坊\n' +
        '#累計1回目の寝坊'
    );
  });

  it('posts the exact English penalty text with singular "time" when N=1 and M=1', async () => {
    userDoc('user-1', {
      subscription: ACTIVE_SUBSCRIPTION,
      snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
      settings: { language: 'en', autoPostConsent: true, alarmTime: '07:00', timezone: 'Asia/Tokyo' },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 0, monthlyFailures: 0, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    expect(postedText()).toBe(
      'I planned to wake up at 07:00 today, but I overslept.\n' +
        "I won't oversleep tomorrow.\n" +
        '#FollowersCheckIfIOverslept\n' +
        '#SquatAlarmThatWakesYouUp\n' +
        '#WakeCheckSquat\n' +
        'Overslept 1 time this month\n' +
        'Overslept 1 time in total'
    );
  });

  it('posts the exact English penalty text with plural "times" when N=2 and M=5', async () => {
    userDoc('user-1', {
      subscription: ACTIVE_SUBSCRIPTION,
      snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
      settings: { language: 'en', autoPostConsent: true, alarmTime: '07:00', timezone: 'Asia/Tokyo' },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 4, monthlyFailures: 1, currentMonth: '2026-07', monthlySquats: 10 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    expect(postedText()).toBe(
      'I planned to wake up at 07:00 today, but I overslept.\n' +
        "I won't oversleep tomorrow.\n" +
        '#FollowersCheckIfIOverslept\n' +
        '#SquatAlarmThatWakesYouUp\n' +
        '#WakeCheckSquat\n' +
        'Overslept 2 times this month\n' +
        'Overslept 5 times in total'
    );
  });

  it('does not post the penalty when recordFailureForUser fails (retried together next run)', async () => {
    userDoc('user-1', {
      subscription: ACTIVE_SUBSCRIPTION,
      snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
      settings: { language: 'ja', autoPostConsent: true, alarmTime: '07:00', timezone: 'Asia/Tokyo' },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 0, monthlyFailures: 0, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });
    forceGetErrorForUserId = 'user-1';

    await wrapped();

    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
    expect(
      mockUserDocUpdate.mock.calls.some(
        ([id, patch]) =>
          id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'stats.totalFailures')
      )
    ).toBe(false);
    expect(
      mockUserDocUpdate.mock.calls.some(
        ([id, patch]) => id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'penaltyPostedAt')
      )
    ).toBe(false);
  });

  it('when counting succeeds but the X post itself fails, does not double count on the retry and posts with the original N/M', async () => {
    userDoc('user-1', {
      subscription: ACTIVE_SUBSCRIPTION,
      snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
      settings: { language: 'ja', autoPostConsent: true, alarmTime: '07:00', timezone: 'Asia/Tokyo' },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 0, monthlyFailures: 0, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    // First run: X API rejects the tweet (e.g. transient 500) after the
    // stats increment already succeeded.
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ detail: 'Internal error' }),
    });

    await wrapped();

    const statsUpdateCallsAfterFirstRun = mockUserDocUpdate.mock.calls.filter(
      ([id, patch]) => id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'stats.totalFailures')
    );
    expect(statsUpdateCallsAfterFirstRun).toHaveLength(1);
    expect(statsUpdateCallsAfterFirstRun[0][1]).toEqual(
      expect.objectContaining({ 'stats.totalFailures': 1, 'stats.monthlyFailures': 1 })
    );
    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
    expect(
      mockUserDocUpdate.mock.calls.some(
        ([id, patch]) => id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'penaltyPostedAt')
      )
    ).toBe(false);

    // Second run (next minute): X API now succeeds.
    (global as unknown as { fetch: jest.Mock }).fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ data: { id: 'tweet-456' } }),
    });

    await wrapped();

    // Stats must not have been incremented a second time.
    const statsUpdateCallsAfterSecondRun = mockUserDocUpdate.mock.calls.filter(
      ([id, patch]) => id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'stats.totalFailures')
    );
    expect(statsUpdateCallsAfterSecondRun).toHaveLength(1);

    // The retried post must have gone out, carrying the original (not
    // re-incremented) N/M values from the first run.
    expect(mockPenaltyPostsAdd).toHaveBeenCalledTimes(1);
    expect(postedText()).toBe(
      '本日07:00に起きる予定でしたが寝坊しました\n' +
        '明日は寝坊しないようにします\n' +
        '#寝坊してないかフォロワーがチェック\n' +
        '#スクワットで確実に起きる目覚ましアプリ\n' +
        '#オキロヤ\n' +
        '#今月1回目の寝坊\n' +
        '#累計1回目の寝坊'
    );
    expect(
      mockUserDocUpdate.mock.calls.some(
        ([id, patch]) => id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'penaltyPostedAt')
      )
    ).toBe(true);
  });

  it('keeps the Japanese penalty post within 280 X-weighted characters at max values (23:59, N=31, M=9999)', async () => {
    userDoc('user-1', {
      subscription: ACTIVE_SUBSCRIPTION,
      snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
      settings: { language: 'ja', autoPostConsent: true, alarmTime: '23:59', timezone: 'Asia/Tokyo' },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 9998, monthlyFailures: 30, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    const text = postedText();
    expect(text).toContain('#今月31回目の寝坊');
    expect(text).toContain('#累計9999回目の寝坊');
    expect(weightedLength(text)).toBeLessThanOrEqual(280);
  });

  it('keeps the English penalty post within 280 X-weighted characters at max values (23:59, N=31, M=9999)', async () => {
    userDoc('user-1', {
      subscription: ACTIVE_SUBSCRIPTION,
      snsConnections: { x: { connected: true, accessToken: 'tok', refreshToken: null } },
      settings: { language: 'en', autoPostConsent: true, alarmTime: '23:59', timezone: 'Asia/Tokyo' },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 9998, monthlyFailures: 30, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    const text = postedText();
    expect(text).toContain('Overslept 31 times this month');
    expect(text).toContain('Overslept 9999 times in total');
    expect(weightedLength(text)).toBeLessThanOrEqual(280);
  });
});

describe('checkSquatCompletion - subscription gating (requirements.md 3-5 / Problem 57, Phase 32-4)', () => {
  const wrapped = functionsTest.wrap(checkSquatCompletion);

  beforeEach(() => {
    jest.clearAllMocks();
    usersStore = {};
    forceGetErrorForUserId = null;
    jest.useFakeTimers({ now: NOW_MS });
    mockUserDocUpdate.mockResolvedValue(undefined);
    mockPenaltyPostsAdd.mockResolvedValue(undefined);
    mockAdminUsersGet.mockResolvedValue({ docs: [] });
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

  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  it('does NOT post or count a failure once the 3-day grace period has lapsed (猶予切れ)', async () => {
    userDoc('user-1', {
      ...connectedXUser,
      // Expired 4 days ago - past the 3-day grace period.
      subscription: { expiresAt: { toMillis: () => NOW_MS - 4 * ONE_DAY_MS } },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 }, // 6 min ago -> would otherwise oversleep
      stats: { totalFailures: 5, monthlyFailures: 2, currentMonth: '2026-07', monthlySquats: 30 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    expect(mockPenaltyPostsAdd).not.toHaveBeenCalled();
    expect(
      mockUserDocUpdate.mock.calls.some(
        ([id, patch]) =>
          id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'stats.totalFailures')
      )
    ).toBe(false);
  });

  it('still posts and counts a failure for an admin even past their own expiresAt (管理者)', async () => {
    mockAdminUsersGet.mockResolvedValue({
      docs: [{ data: () => ({ uid: 'user-1' }) }],
    });
    userDoc('user-1', {
      ...connectedXUser,
      settings: { language: 'ja', autoPostConsent: true, alarmTime: '07:00' },
      // Expired 100 days ago - far past the grace period, but admin.
      subscription: { expiresAt: { toMillis: () => NOW_MS - 100 * ONE_DAY_MS } },
      lastAlarmSentAt: { toMillis: () => NOW_MS - 6 * 60 * 1000 },
      stats: { totalFailures: 0, monthlyFailures: 0, currentMonth: '2026-07', monthlySquats: 0 },
    });
    mockUsersGet.mockResolvedValue({ docs: [{ id: 'user-1', data: () => usersStore['user-1'] }] });

    await wrapped();

    expect(mockPenaltyPostsAdd).toHaveBeenCalledTimes(1);
    expect(
      mockUserDocUpdate.mock.calls.some(
        ([id, patch]) =>
          id === 'user-1' && Object.prototype.hasOwnProperty.call(patch, 'stats.totalFailures')
      )
    ).toBe(true);
  });
});
