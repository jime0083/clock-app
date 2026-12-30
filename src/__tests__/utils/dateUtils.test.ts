import { getLocalYearMonth } from '../../utils/dateUtils';

// jest.config.js pins the test process to TZ=Asia/Tokyo (UTC+9, no DST) so
// these assertions are deterministic regardless of the host/CI's own
// timezone, and so the boundary cases below actually exercise the
// local-time-vs-UTC distinction (under TZ=UTC, "local" and "UTC" months
// always coincide, which would let a regression to
// `date.toISOString().slice(0, 7)` pass unnoticed).
describe('getLocalYearMonth', () => {
  it('runs with the local timezone fixed to Asia/Tokyo (UTC+9) by jest.config.js', () => {
    // getTimezoneOffset() is "minutes to add to local time to get UTC", so
    // UTC+9 reports -540. This guards the other tests' assumptions in case
    // the jest.config.js timezone pin ever stops taking effect.
    expect(new Date().getTimezoneOffset()).toBe(-540);
  });

  it('returns the local year-month for a date in the middle of the month', () => {
    const date = new Date(2026, 5, 15); // June 15, 2026 (local time)

    expect(getLocalYearMonth(date)).toBe('2026-06');
  });

  it('pads single-digit months with a leading zero', () => {
    const date = new Date(2026, 0, 1); // January 1, 2026 (local time)

    expect(getLocalYearMonth(date)).toBe('2026-01');
  });

  it('uses the local month, not the UTC month, just after midnight on the 1st (JST is UTC+9)', () => {
    // 00:30 local (JST) on Feb 1 is 15:30 UTC on Jan 31: a UTC-based
    // implementation (e.g. `date.toISOString().slice(0, 7)`) would
    // (incorrectly) report '2026-01' here.
    const date = new Date(2026, 1, 1, 0, 30, 0);

    // Sanity-check that this instant really falls in a different UTC month,
    // so this test is actually exercising the local-vs-UTC distinction.
    expect(date.toISOString().slice(0, 7)).toBe('2026-01');
    expect(getLocalYearMonth(date)).toBe('2026-02');
  });

  it('still uses the local month at the far edge of the UTC-mismatch window (08:59 JST, UTC is still the previous month)', () => {
    // JST is UTC+9, so the whole 00:00-08:59 JST window on the 1st is still
    // the previous month in UTC. 08:59 JST on Feb 1 is 23:59 UTC on Jan 31.
    const date = new Date(2026, 1, 1, 8, 59, 0);

    expect(date.toISOString().slice(0, 7)).toBe('2026-01');
    expect(getLocalYearMonth(date)).toBe('2026-02');
  });

  it('rolls over the year at a year boundary (Dec 31 -> Jan 1) using local time', () => {
    const dec31 = new Date(2026, 11, 31, 23, 59, 0);
    const jan1 = new Date(2027, 0, 1, 0, 1, 0);

    // Sanity-check the UTC-mismatch at the year boundary too: 00:01 JST on
    // Jan 1, 2027 is still Dec 31, 2026 in UTC.
    expect(jan1.toISOString().slice(0, 7)).toBe('2026-12');
    expect(getLocalYearMonth(dec31)).toBe('2026-12');
    expect(getLocalYearMonth(jan1)).toBe('2027-01');
  });

  it('defaults to the current local date when no argument is given', () => {
    const now = new Date();
    const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    expect(getLocalYearMonth()).toBe(expected);
  });
});
