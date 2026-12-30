"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteUserData = exports.checkSquatCompletion = exports.testAlarm = exports.checkAlarms = void 0;
exports.getLocalTimeAndDay = getLocalTimeAndDay;
exports.isUserSubscribed = isUserSubscribed;
const admin = __importStar(require("firebase-admin"));
const scheduler_1 = require("firebase-functions/v2/scheduler");
const https_1 = require("firebase-functions/v2/https");
const params_1 = require("firebase-functions/params");
// Version: 2026-07-05-v12 (Timezone-aware alarms, localized notifications,
// robust alarm matching, default credentials, deleteUserData callable)
// X API configuration from environment
const xClientId = (0, params_1.defineString)("X_CLIENT_ID");
// API key for test-only HTTP endpoints (testAlarm)
const testApiKey = (0, params_1.defineString)("TEST_API_KEY");
/**
 * Verify the x-api-key header for test-only endpoints.
 * Rejects all requests when TEST_API_KEY is not configured.
 */
function isAuthorizedTestRequest(req) {
    const configuredKey = testApiKey.value();
    if (!configuredKey) {
        return false;
    }
    return req.headers["x-api-key"] === configuredKey;
}
// Penalty post window: 5 minutes in milliseconds
const PENALTY_WINDOW_MS = 5 * 60 * 1000;
// Penalty messages
// Penalty post templates (requirements.md 3-4). {time} is replaced with the
// user's scheduled alarm time (HH:mm). {N}/{N_UNIT} is this month's oversleep
// count (stats.monthlyFailures, including today) and {M}/{M_UNIT} is the
// all-time count (stats.totalFailures, including today) — both are the
// post-increment values from recordFailureForUser (Phase 30-8). The counts
// change every post, so the same wording is never duplicate content (replaces
// the Problem 52 "append a timestamp" workaround). Neutral, non-defamatory
// wording (Problem 55 / Guideline 1.1.1).
const PENALTY_MESSAGES = {
    ja: "本日{time}に起きる予定でしたが寝坊しました\n" +
        "明日は寝坊しないようにします\n" +
        "#寝坊してないかフォロワーがチェック\n" +
        "#スクワットで確実に起きる目覚ましアプリ\n" +
        "#オキロヤ\n" +
        "#今月{N}回目の寝坊\n" +
        "#累計{M}回目の寝坊",
    en: "I planned to wake up at {time} today, but I overslept.\n" +
        "I won't oversleep tomorrow.\n" +
        "#FollowersCheckIfIOverslept\n" +
        "#SquatAlarmThatWakesYouUp\n" +
        "#WakeCheckSquat\n" +
        "Overslept {N} {N_UNIT} this month\n" +
        "Overslept {M} {M_UNIT} in total",
};
/**
 * English pluralization for the oversleep count lines (requirements.md 3-4):
 * "1 time" but "2 times" / "0 times".
 */
function englishTimesUnit(count) {
    return count === 1 ? "time" : "times";
}
/**
 * Build the localized penalty post text, substituting the alarm time and the
 * post-increment oversleep counts (requirements.md 3-4).
 */
function buildPenaltyMessage(language, alarmTime, monthlyFailures, totalFailures) {
    const template = PENALTY_MESSAGES[language] ||
        PENALTY_MESSAGES.ja;
    return template
        .replace("{time}", alarmTime)
        .replace("{N}", String(monthlyFailures))
        .replace("{M}", String(totalFailures))
        .replace("{N_UNIT}", englishTimesUnit(monthlyFailures))
        .replace("{M_UNIT}", englishTimesUnit(totalFailures));
}
// Alarm notification messages (localized by user's language setting)
const ALARM_MESSAGES = {
    ja: {
        title: "起床時間となりました",
        body: "アプリを開きスクワットを行ってください",
    },
    en: {
        title: "Time to wake up!",
        body: "Open the app and do your squats",
    },
};
// Fallback timezone for users who have not saved settings.timezone yet
const DEFAULT_TIMEZONE = "Asia/Tokyo";
// requirements.md 3-5: the saved subscription.expiresAt is treated as still
// active for this many days afterwards, since the app may not reopen (and
// refresh expiresAt from RevenueCat) immediately after an auto-renewal.
const SUBSCRIPTION_GRACE_PERIOD_DAYS = 3;
const SUBSCRIPTION_GRACE_PERIOD_MS = SUBSCRIPTION_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;
// Alarm dedupe is keyed per occurrence (local date + alarm time) via
// lastAlarmOccurrence — see checkAlarms. A time-based window is NOT used:
// it blocked legitimate consecutive alarms set minutes apart (Problem 40).
// Uses Application Default Credentials — the function's runtime service
// account (okiroya-9af3f@appspot.gserviceaccount.com) already has the
// required Firestore / FCM roles
admin.initializeApp();
const db = admin.firestore();
const messaging = admin.messaging();
const WEEKDAY_TO_NUMBER = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
};
/**
 * Get the local time ("HH:mm"), day of week (0 = Sunday) and local date
 * ("YYYY-MM-DD") for a given IANA timezone at the given instant. Falls back
 * to Asia/Tokyo for invalid/unknown timezones. The dateKey is used to build
 * the per-occurrence alarm dedupe key (Problem 40).
 */
function getLocalTimeAndDay(timezone, date) {
    try {
        const parts = new Intl.DateTimeFormat("en-US", {
            timeZone: timezone,
            hour12: false,
            weekday: "short",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
        }).formatToParts(date);
        const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
        // Some ICU versions format midnight as "24" with hour12: false
        let hour = get("hour");
        if (hour === "24") {
            hour = "00";
        }
        return {
            time: `${hour}:${get("minute")}`,
            day: WEEKDAY_TO_NUMBER[get("weekday")] ?? 0,
            dateKey: `${get("year")}-${get("month")}-${get("day")}`,
        };
    }
    catch (error) {
        console.warn(`Invalid timezone "${timezone}", falling back to ${DEFAULT_TIMEZONE}`);
        return getLocalTimeAndDay(DEFAULT_TIMEZONE, date);
    }
}
/**
 * Reads the adminUsers collection's "uid" fields once per scheduled run
 * (not once per user), so admin status can be checked via Set.has() instead
 * of a Firestore read per user (requirements.md 3-5 / Problem 57). The
 * document ID is NOT assumed to equal the uid — only the "uid" field is
 * authoritative (requirements.md 5).
 */
async function getAdminUserIds() {
    const snapshot = await db.collection("adminUsers").get();
    const uids = new Set();
    for (const doc of snapshot.docs) {
        const uid = doc.data().uid;
        if (typeof uid === "string" && uid) {
            uids.add(uid);
        }
    }
    return uids;
}
/**
 * Whether a user should be treated as subscribed on the server
 * (requirements.md 3-5): subscription.expiresAt plus a grace period
 * (SUBSCRIPTION_GRACE_PERIOD_MS) must be after `nowMs`, since the app may
 * not have refreshed expiresAt yet right after an auto-renewal. A
 * missing/null expiresAt (never purchased, or not yet saved by the app) is
 * NOT subscribed. Admins (adminUsers) are always treated as subscribed,
 * even past their own expiresAt. Shared by checkAlarms (32-3) and
 * checkSquatCompletion (32-4) so the two schedules never disagree on who is
 * subscribed.
 */
function isUserSubscribed(userId, userData, adminUserIds, nowMs) {
    if (adminUserIds.has(userId)) {
        return true;
    }
    const expiresAt = userData.subscription?.expiresAt;
    if (!expiresAt) {
        return false;
    }
    const expiresAtMs = expiresAt.toMillis?.() ?? new Date(expiresAt).getTime();
    if (Number.isNaN(expiresAtMs)) {
        return false;
    }
    return expiresAtMs + SUBSCRIPTION_GRACE_PERIOD_MS > nowMs;
}
/**
 * Send alarm notification to a user
 *
 * Uses APNs-specific payload for iOS (no top-level notification).
 * This ensures alert and sound are in the same aps object.
 */
async function sendAlarmNotification(fcmToken, userId, language) {
    const alarmMessage = ALARM_MESSAGES[language] ||
        ALARM_MESSAGES.ja;
    try {
        const message = {
            token: fcmToken,
            data: {
                type: "alarm",
                userId: userId,
                timestamp: new Date().toISOString(),
            },
            // iOS: APNs payload with alert and sound together
            apns: {
                headers: {
                    "apns-priority": "10",
                    "apns-push-type": "alert",
                },
                payload: {
                    aps: {
                        alert: {
                            title: alarmMessage.title,
                            body: alarmMessage.body,
                        },
                        sound: "alarm.caf",
                        badge: 1,
                        "interruption-level": "time-sensitive",
                    },
                },
            },
            // Android: notification with sound
            android: {
                priority: "high",
                notification: {
                    title: alarmMessage.title,
                    body: alarmMessage.body,
                    sound: "default",
                    channelId: "alarm-channel",
                },
            },
        };
        const response = await messaging.send(message);
        console.log(`Successfully sent alarm to ${userId}:`, response);
        return true;
    }
    catch (error) {
        console.error(`Error sending alarm to ${userId}:`, error);
        return false;
    }
}
/**
 * Scheduled function that runs every minute to check for alarms
 */
exports.checkAlarms = (0, scheduler_1.onSchedule)({
    schedule: "* * * * *",
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    serviceAccount: "okiroya-9af3f@appspot.gserviceaccount.com",
}, async () => {
    const now = new Date();
    // Match against the current minute AND the previous minute so an alarm is
    // not missed when the scheduler runs late or skips a minute.
    // lastAlarmSentAt dedupe below prevents double sends.
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);
    console.log(`Checking alarms at ${now.toISOString()}`);
    try {
        const [allUsersSnapshot, adminUserIds] = await Promise.all([
            db.collection("users").get(),
            getAdminUserIds(),
        ]);
        const sendPromises = [];
        for (const doc of allUsersSnapshot.docs) {
            const userId = doc.id;
            const userData = doc.data();
            // requirements.md 3-5: a user whose subscription has expired (past
            // the 3-day grace period) and who is not an admin gets neither the
            // initial alarm notification nor re-alerts.
            if (!isUserSubscribed(userId, userData, adminUserIds, now.getTime())) {
                console.log(`User ${userId}: Not subscribed, skipping alarm`);
                continue;
            }
            const alarmTimeValue = userData.settings?.alarmTime;
            const fcmToken = userData.fcmToken;
            const language = userData.settings?.language || "ja";
            // ----- Pass 1: initial send for a newly matching occurrence -----
            let matched;
            if (alarmTimeValue) {
                // Evaluate the alarm in the user's own timezone (Problem 26)
                const timezone = userData.settings?.timezone || DEFAULT_TIMEZONE;
                const candidates = [
                    getLocalTimeAndDay(timezone, now),
                    getLocalTimeAndDay(timezone, oneMinuteAgo),
                ];
                matched = candidates.find((c) => c.time === alarmTimeValue);
                if (matched) {
                    // Empty alarmDays means "every day" (same behavior as the client)
                    const alarmDays = userData.settings?.alarmDays || [];
                    const daysToCheck = alarmDays.length > 0 ? alarmDays : [0, 1, 2, 3, 4, 5, 6];
                    if (!daysToCheck.includes(matched.day)) {
                        console.log(`User ${userId}: Alarm not set for today (day ${matched.day})`);
                        matched = undefined;
                    }
                }
                // Dedupe per alarm occurrence (local date + alarm time). The time
                // match spans a 2-minute window (current + previous minute), so the
                // same occurrence can match on two consecutive runs — but a *new*
                // occurrence (e.g. the user re-set the alarm a few minutes later)
                // must always fire (Problem 40). An already-sent occurrence falls
                // through to the re-alert pass below.
                if (matched) {
                    const occurrenceKey = `${matched.dateKey} ${alarmTimeValue}`;
                    if (userData.lastAlarmOccurrence === occurrenceKey) {
                        console.log(`User ${userId}: Alarm already sent for ${occurrenceKey}`);
                    }
                    else if (!fcmToken) {
                        console.log(`User ${userId}: No FCM token found`);
                        continue;
                    }
                    else {
                        console.log(`User ${userId}: Sending alarm (${alarmTimeValue} in ${timezone})`);
                        const currentTime = alarmTimeValue;
                        const currentDay = matched.day;
                        // Record the occurrence BEFORE sending FCM: even if the push
                        // fails (e.g. stale token), the alarm did occur, so the
                        // client's window check and the penalty check must still
                        // work (Problem 40).
                        const sendPromise = db
                            .collection("users")
                            .doc(userId)
                            .update({
                            lastAlarmOccurrence: occurrenceKey,
                            lastAlarmSentAt: admin.firestore.FieldValue.serverTimestamp(),
                            squatCompletedAt: null, // Reset squat completion status
                            alarmFailedAt: null, // Reset failure status for the new alarm
                            alarmAcknowledgedAt: null, // Reset ack for re-alerts (Problem 43)
                        })
                            .then(() => sendAlarmNotification(fcmToken, userId, language))
                            .then(async (success) => {
                            if (success) {
                                // Record alarm history (delivery log — successful sends only)
                                await db.collection("alarmHistory").add({
                                    userId: userId,
                                    sentAt: admin.firestore.FieldValue.serverTimestamp(),
                                    alarmTime: currentTime,
                                    dayOfWeek: currentDay,
                                });
                            }
                        })
                            .catch((error) => {
                            console.error(`User ${userId}: Error processing alarm:`, error);
                        });
                        sendPromises.push(sendPromise);
                        continue;
                    }
                }
            }
            // ----- Pass 2: re-alert until the squat screen is opened (Problem 43) -----
            // iOS plays a notification sound only once (max 30s), so "keep
            // ringing" is implemented by resending the alarm every cron run
            // while the 5-minute window is open and the user has not yet opened
            // the squat screen (alarmAcknowledgedAt), completed squats, or been
            // marked as failed. State is NOT updated here — notification only.
            if (!fcmToken)
                continue;
            const lastAlarmSentAt = userData.lastAlarmSentAt;
            if (!lastAlarmSentAt)
                continue;
            const lastSentMs = lastAlarmSentAt.toMillis?.() || new Date(lastAlarmSentAt).getTime();
            const elapsedMs = now.getTime() - lastSentMs;
            if (elapsedMs < 0 || elapsedMs > PENALTY_WINDOW_MS)
                continue;
            // These are reset to null on every initial send, so any value means
            // this occurrence was already handled
            if (userData.alarmAcknowledgedAt)
                continue;
            if (userData.squatCompletedAt)
                continue;
            if (userData.alarmFailedAt)
                continue;
            console.log(`User ${userId}: Re-alerting unacknowledged alarm ` +
                `(${Math.round(elapsedMs / 1000)}s elapsed)`);
            sendPromises.push(sendAlarmNotification(fcmToken, userId, language).then(() => undefined));
        }
        await Promise.all(sendPromises);
        console.log("Alarm check completed");
    }
    catch (error) {
        console.error("Error checking alarms:", error);
        throw error;
    }
});
/**
 * HTTP endpoint for testing alarm notifications
 * Usage: POST /testAlarm with body: { "userId": "xxx" }
 */
exports.testAlarm = (0, https_1.onRequest)({
    region: "asia-northeast1",
    invoker: "public",
    serviceAccount: "okiroya-9af3f@appspot.gserviceaccount.com",
}, async (req, res) => {
    if (!isAuthorizedTestRequest(req)) {
        res.status(403).send("Forbidden");
        return;
    }
    if (req.method !== "POST") {
        res.status(405).send("Method not allowed");
        return;
    }
    const { userId } = req.body;
    if (!userId) {
        res.status(400).send("userId is required");
        return;
    }
    try {
        const userDoc = await db.collection("users").doc(userId).get();
        if (!userDoc.exists) {
            res.status(404).send("User not found");
            return;
        }
        const userData = userDoc.data();
        const fcmToken = userData?.fcmToken;
        if (!fcmToken) {
            res.status(400).send("User has no FCM token");
            return;
        }
        const language = userData?.settings?.language || "ja";
        const success = await sendAlarmNotification(fcmToken, userId, language);
        if (success) {
            res.status(200).send("Alarm notification sent successfully");
        }
        else {
            res.status(500).send("Failed to send alarm notification");
        }
    }
    catch (error) {
        console.error("Error in testAlarm:", error);
        res.status(500).send("Internal server error");
    }
});
/**
 * Refresh X access token using refresh token
 */
async function refreshXToken(refreshToken) {
    try {
        const clientId = xClientId.value();
        const params = new URLSearchParams();
        params.set("grant_type", "refresh_token");
        params.set("refresh_token", refreshToken);
        params.set("client_id", clientId);
        const response = await fetch("https://api.twitter.com/2/oauth2/token", {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: params.toString(),
        });
        if (!response.ok) {
            const errorData = await response.json();
            return {
                success: false,
                error: errorData.error_description || "Token refresh failed",
            };
        }
        const tokens = await response.json();
        return { success: true, tokens };
    }
    catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";
        return { success: false, error: errorMessage };
    }
}
/**
 * Post a tweet using the X API v2
 */
async function postTweet(accessToken, text) {
    try {
        const response = await fetch("https://api.twitter.com/2/tweets", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ text }),
        });
        if (!response.ok) {
            const errorData = await response.json();
            return {
                success: false,
                error: errorData.detail || `HTTP ${response.status}`,
                status: response.status,
            };
        }
        const data = await response.json();
        return {
            success: true,
            tweetId: data.data?.id,
        };
    }
    catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown error";
        return { success: false, error: errorMessage };
    }
}
/**
 * Post penalty tweet for a user who failed to complete squats. `failureStats`
 * must be the post-increment counts from recordFailureForUser for this same
 * alarm occurrence (requirements.md 3-4, Phase 30-8) — the oversleep counts
 * in the post text change every time, so the same wording is never rejected
 * by X as duplicate content (replaces the Problem 52 timestamp workaround).
 */
async function postPenaltyTweetForUser(userId, userData, failureStats) {
    const xConnection = userData.snsConnections?.x;
    console.log(`User ${userId}: X connection status - connected: ${xConnection?.connected}, hasAccessToken: ${!!xConnection?.accessToken}, hasRefreshToken: ${!!xConnection?.refreshToken}`);
    if (!xConnection?.connected || !xConnection?.accessToken) {
        console.log(`User ${userId}: X not connected, skipping penalty post`);
        return false;
    }
    const refreshToken = xConnection.refreshToken;
    const language = userData.settings?.language || "ja";
    // Get penalty message based on user's language, the scheduled alarm time
    // ({time}) and this alarm's post-increment oversleep counts ({N}/{M}).
    const alarmTime = userData.settings?.alarmTime || "--:--";
    const penaltyMessage = buildPenaltyMessage(language, alarmTime, failureStats.monthlyFailures, failureStats.totalFailures);
    // Try the stored access token first. X refresh tokens are single-use
    // (rotated on every refresh), so refreshing on every attempt risks
    // permanently breaking the rotation chain (Problem 41) — only refresh
    // when the access token is actually rejected (401).
    let postResult = await postTweet(xConnection.accessToken, penaltyMessage);
    if (!postResult.success && postResult.status === 401 && refreshToken) {
        console.log(`User ${userId}: Access token rejected, refreshing X token...`);
        const refreshResult = await refreshXToken(refreshToken);
        if (refreshResult.success && refreshResult.tokens) {
            // Persist the rotated tokens BEFORE using them: if this write failed
            // after posting, the new (single-use) refresh token would be lost
            // and the chain would break permanently.
            await db.collection("users").doc(userId).update({
                "snsConnections.x.accessToken": refreshResult.tokens.access_token,
                "snsConnections.x.refreshToken": refreshResult.tokens.refresh_token,
                "snsConnections.x.needsReauth": admin.firestore.FieldValue.delete(),
            });
            console.log(`User ${userId}: X tokens refreshed successfully`);
            postResult = await postTweet(refreshResult.tokens.access_token, penaltyMessage);
        }
        else {
            console.error(`User ${userId}: X token refresh failed: ${refreshResult.error}`);
            // The stored refresh token is dead — only an in-app X reconnect can
            // recover. Flag it so the client can prompt the user to re-connect.
            await db.collection("users").doc(userId).update({
                "snsConnections.x.needsReauth": true,
            });
            return false;
        }
    }
    if (postResult.success) {
        console.log(`User ${userId}: Penalty tweet posted successfully (${postResult.tweetId})`);
        // Record penalty post. lastAlarmSentAt can be undefined (e.g. the App Review
        // demo account never went through checkAlarms); Firestore rejects undefined,
        // so fall back to null (Problem 52).
        await db.collection("penaltyPosts").add({
            userId: userId,
            tweetId: postResult.tweetId,
            postedAt: admin.firestore.FieldValue.serverTimestamp(),
            alarmSentAt: userData.lastAlarmSentAt ?? null,
        });
        // Failure stats (stats.totalFailures / monthlyFailures) were already
        // recorded by recordFailureForUser before this post (Phase 30-6/30-8).
        // penaltyPostedAt prevents duplicate penalty posts for the same alarm.
        await db.collection("users").doc(userId).update({
            penaltyPostedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return true;
    }
    else {
        console.error(`User ${userId}: Failed to post penalty tweet: ${postResult.error}`);
        return false;
    }
}
/**
 * Count one oversleep (stats.totalFailures / stats.monthlyFailures) for this
 * alarm occurrence, exactly once (requirements.md 3-3, Phase 30-6).
 *
 * Runs in a Firestore transaction so it cannot race with the app's own
 * stats writes (historyService.recordWakeUpHistory squat-count updates) and
 * so repeated checkSquatCompletion runs / penalty-post retries for the same
 * alarm never double count. Dedup marker is `failureCountedAt`, compared
 * against the alarm's `lastAlarmSentAt` the same way `penaltyPostedAt` and
 * `squatCompletedAt` are already compared elsewhere in this file.
 *
 * Counting happens regardless of auto-post consent / X connection / posting
 * outcome — it must run before the posting decision (3-4 is a separate,
 * later condition).
 */
async function recordFailureForUser(userId, alarmSentAtMillis, timezone) {
    const userRef = db.collection("users").doc(userId);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(userRef);
        const data = snap.data() || {};
        const failureCountedAt = data.failureCountedAt;
        const stats = data.stats || {};
        const prevTotalFailures = stats.totalFailures || 0;
        const prevMonthlyFailures = stats.monthlyFailures || 0;
        const prevMonthlySquats = stats.monthlySquats || 0;
        const prevCurrentMonth = stats.currentMonth;
        if (failureCountedAt) {
            const countedMillis = failureCountedAt.toMillis?.() || new Date(failureCountedAt).getTime();
            if (countedMillis > alarmSentAtMillis) {
                // Already counted for this alarm occurrence (re-run within the same
                // 5-minute window, or a retried/failed penalty post).
                return {
                    totalFailures: prevTotalFailures,
                    monthlyFailures: prevMonthlyFailures,
                };
            }
        }
        // Local year-month ("YYYY-MM") in the user's timezone, same rollover
        // rule the app uses (historyService.recordWakeUpHistory): a new month
        // resets monthlyFailures to this failure (1) and monthlySquats to 0.
        const currentMonth = getLocalTimeAndDay(timezone, new Date()).dateKey.slice(0, 7);
        const totalFailures = prevTotalFailures + 1;
        let monthlyFailures;
        let monthlySquats;
        if (prevCurrentMonth !== currentMonth) {
            monthlyFailures = 1;
            monthlySquats = 0;
        }
        else {
            monthlyFailures = prevMonthlyFailures + 1;
            monthlySquats = prevMonthlySquats;
        }
        tx.update(userRef, {
            "stats.totalFailures": totalFailures,
            "stats.monthlyFailures": monthlyFailures,
            "stats.monthlySquats": monthlySquats,
            "stats.currentMonth": currentMonth,
            failureCountedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        return { totalFailures, monthlyFailures };
    });
}
/**
 * Scheduled function that runs every minute to check for squat completion
 * If user hasn't completed squats within 5 minutes of alarm, post penalty tweet
 * Posts within ~1 minute of the 5-minute deadline
 */
exports.checkSquatCompletion = (0, scheduler_1.onSchedule)({
    schedule: "* * * * *",
    timeZone: "Asia/Tokyo",
    region: "asia-northeast1",
    serviceAccount: "okiroya-9af3f@appspot.gserviceaccount.com",
}, async () => {
    const now = Date.now();
    // Users who had alarm sent 5+ minutes ago are eligible for penalty
    const fiveMinutesAgo = now - PENALTY_WINDOW_MS;
    // Limit to alarms sent within last 30 minutes to avoid processing old data
    const thirtyMinutesAgo = now - 30 * 60 * 1000;
    console.log(`Checking squat completion: alarms before ${new Date(fiveMinutesAgo).toISOString()}`);
    try {
        // Get all users
        const [allUsersSnapshot, adminUserIds] = await Promise.all([
            db.collection("users").get(),
            getAdminUserIds(),
        ]);
        const penaltyPromises = [];
        for (const doc of allUsersSnapshot.docs) {
            const userId = doc.id;
            const userData = doc.data();
            // requirements.md 3-5: the server never sends an alarm notification
            // to a user whose subscription has expired (past the 3-day grace
            // period) and who is not an admin (checkAlarms / 32-3), so that user
            // never actually overslept a delivered alarm — do not count a
            // failure or post a penalty for them here either.
            if (!isUserSubscribed(userId, userData, adminUserIds, now)) {
                console.log(`User ${userId}: Not subscribed, skipping penalty check`);
                continue;
            }
            const lastAlarmSentAt = userData.lastAlarmSentAt;
            const squatCompletedAt = userData.squatCompletedAt;
            const penaltyPostedAt = userData.penaltyPostedAt;
            const alarmFailedAt = userData.alarmFailedAt;
            // Skip if no alarm was sent
            if (!lastAlarmSentAt) {
                continue;
            }
            // Convert Firestore timestamp to milliseconds
            const alarmTime = lastAlarmSentAt.toMillis?.() ||
                new Date(lastAlarmSentAt).getTime();
            // Skip if alarm is too old (more than 30 minutes)
            if (alarmTime < thirtyMinutesAgo) {
                continue;
            }
            // Client records alarmFailedAt when the 5-minute squat timer expires.
            // If present for this alarm, post the penalty immediately (no need to
            // wait for the 5-minute window on the server side)
            const failedForThisAlarm = (() => {
                if (!alarmFailedAt)
                    return false;
                const failedTime = alarmFailedAt.toMillis?.() || new Date(alarmFailedAt).getTime();
                return failedTime > alarmTime;
            })();
            // Skip if alarm is too recent (less than 5 minutes) and the client
            // has not reported a failure yet
            if (alarmTime > fiveMinutesAgo && !failedForThisAlarm) {
                continue;
            }
            // Check if squats were already completed after this alarm
            if (squatCompletedAt) {
                const completedTime = squatCompletedAt.toMillis?.() ||
                    new Date(squatCompletedAt).getTime();
                if (completedTime > alarmTime) {
                    console.log(`User ${userId}: Squats completed, skipping penalty`);
                    continue;
                }
            }
            // Check if penalty was already posted for this alarm
            if (penaltyPostedAt) {
                const penaltyTime = penaltyPostedAt.toMillis?.() ||
                    new Date(penaltyPostedAt).getTime();
                if (penaltyTime > alarmTime) {
                    console.log(`User ${userId}: Penalty already posted, skipping`);
                    continue;
                }
            }
            // Oversleep confirmed for this alarm (5+ minutes elapsed, or the
            // client already reported a failure) — count it exactly once,
            // regardless of auto-post consent / X connection (requirements.md
            // 3-3), then (if the user consents) post using the post-increment
            // counts. recordFailureForUser is awaited before posting so the post
            // text always carries the up-to-date {N}/{M} counts (requirements.md
            // 3-4, Phase 30-8): if counting fails, this run does not post either
            // — the next minute's run retries both (failureCountedAt makes the
            // retry idempotent, so there is no double counting).
            const timezone = userData.settings?.timezone || DEFAULT_TIMEZONE;
            penaltyPromises.push((async () => {
                let failureStats;
                try {
                    failureStats = await recordFailureForUser(userId, alarmTime, timezone);
                }
                catch (error) {
                    console.error(`User ${userId}: Failed to record failure stats:`, error);
                    return;
                }
                // Auto-posting requires explicit user consent (opt-in). Users who
                // have not consented (or turned it off in settings) are never
                // auto-posted. This is the opt-out Apple requires (Guideline
                // 1.1.1 / Problem 55).
                if (userData.settings?.autoPostConsent !== true) {
                    console.log(`User ${userId}: auto-post not consented, skipping penalty`);
                    return;
                }
                // User hasn't completed squats within 5 minutes - post penalty
                console.log(`User ${userId}: Squats not completed, posting penalty tweet`);
                const success = await postPenaltyTweetForUser(userId, userData, failureStats);
                if (!success) {
                    console.log(`User ${userId}: Penalty post failed or X not connected`);
                }
            })());
        }
        await Promise.all(penaltyPromises);
        console.log("Squat completion check completed");
    }
    catch (error) {
        console.error("Error checking squat completion:", error);
        throw error;
    }
});
/**
 * Deletes all Firestore data for the authenticated user (account deletion,
 * Problem 29). The Firebase Auth account itself is deleted client-side
 * immediately after this call succeeds.
 */
exports.deleteUserData = (0, https_1.onCall)({
    region: "asia-northeast1",
    invoker: "public",
}, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
        throw new https_1.HttpsError("unauthenticated", "Authentication required");
    }
    try {
        // Deletes the user document and all its subcollections (e.g. history)
        const userRef = db.collection("users").doc(uid);
        await db.recursiveDelete(userRef);
        // Delete this user's records in top-level collections
        const [alarmHistorySnapshot, penaltyPostsSnapshot] = await Promise.all([
            db.collection("alarmHistory").where("userId", "==", uid).get(),
            db.collection("penaltyPosts").where("userId", "==", uid).get(),
        ]);
        const batch = db.batch();
        alarmHistorySnapshot.docs.forEach((docSnapshot) => batch.delete(docSnapshot.ref));
        penaltyPostsSnapshot.docs.forEach((docSnapshot) => batch.delete(docSnapshot.ref));
        await batch.commit();
        console.log(`User ${uid}: account data deleted`);
        return { success: true };
    }
    catch (error) {
        console.error(`User ${uid}: Error deleting account data:`, error);
        throw new https_1.HttpsError("internal", "Failed to delete account data");
    }
});
//# sourceMappingURL=index.js.map