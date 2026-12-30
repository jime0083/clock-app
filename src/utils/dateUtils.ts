/**
 * Date helpers shared across services.
 *
 * `stats.currentMonth` (users.stats) must be computed from the device's local
 * time, not UTC: requirements.md 3-3 says the server (Cloud Functions
 * checkSquatCompletion, Phase 30-6) judges the month using the user's
 * timezone (users.settings.timezone). Using `toISOString()` (UTC) here would
 * make the app and server disagree on the month for roughly the first 9
 * hours of every month for JST users (00:00-09:00 JST is still the previous
 * day in UTC), causing monthlyFailures/monthlySquats to reset at the wrong
 * time (Problem: 30-7 follow-up).
 */

/**
 * Returns the "YYYY-MM" month string for the given date, using the device's
 * local time (not UTC).
 */
export const getLocalYearMonth = (date: Date = new Date()): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
};
