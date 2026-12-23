import test from "node:test";
import assert from "node:assert/strict";
import {
  addLicenseDuration,
  addLicenseMonths,
  getActiveLicense,
  getLicenseDurationLabel,
  hashLicenseKey,
  isValidLicenseDuration,
  normalizeLicenseKey
} from "./license.js";

const timestamp = (value) => Date.parse(value);
const iso = (value) => new Date(value).toISOString();

test("adds one calendar month using the actual month length", () => {
  assert.equal(iso(addLicenseMonths(timestamp("2025-01-01T12:34:56.789Z"), 1)), "2025-02-01T12:34:56.789Z");
  assert.equal(iso(addLicenseMonths(timestamp("2025-04-01T12:34:56.789Z"), 1)), "2025-05-01T12:34:56.789Z");
  assert.equal(iso(addLicenseMonths(timestamp("2025-02-01T12:34:56.789Z"), 1)), "2025-03-01T12:34:56.789Z");
});

test("clamps month-end activation to the last day of shorter target months", () => {
  assert.equal(iso(addLicenseMonths(timestamp("2025-01-31T08:00:00.000Z"), 1)), "2025-02-28T08:00:00.000Z");
  assert.equal(iso(addLicenseMonths(timestamp("2024-01-31T08:00:00.000Z"), 1)), "2024-02-29T08:00:00.000Z");
  assert.equal(iso(addLicenseMonths(timestamp("2025-01-31T08:00:00.000Z"), 3)), "2025-04-30T08:00:00.000Z");
});

test("handles longer license plans across leap years and preserves activation time", () => {
  assert.equal(iso(addLicenseMonths(timestamp("2023-03-01T22:15:00.000Z"), 12)), "2024-03-01T22:15:00.000Z");
  assert.equal(iso(addLicenseMonths(timestamp("2024-02-29T22:15:00.000Z"), 12)), "2025-02-28T22:15:00.000Z");
  assert.equal(iso(addLicenseMonths(timestamp("2023-08-31T22:15:00.000Z"), 6)), "2024-02-29T22:15:00.000Z");
});

test("keeps one-day trial licenses at exactly 24 hours", () => {
  const activatedAt = timestamp("2025-01-31T23:59:59.000Z");
  assert.equal(addLicenseDuration(activatedAt, { months: 0, durationDays: 1 }), activatedAt + 24 * 60 * 60 * 1000);
});

test("validates supported license durations and rejects invalid months", () => {
  assert.equal(isValidLicenseDuration({ months: 1 }), true);
  assert.equal(isValidLicenseDuration({ months: 3 }), true);
  assert.equal(isValidLicenseDuration({ months: 6 }), true);
  assert.equal(isValidLicenseDuration({ months: 12 }), true);
  assert.equal(isValidLicenseDuration({ months: 0, durationDays: 1 }), true);

  assert.equal(isValidLicenseDuration({ months: 2 }), false);
  assert.equal(isValidLicenseDuration({ months: 0 }), false);
  assert.equal(isValidLicenseDuration({ months: 1, durationDays: 1 }), false);
  assert.equal(isValidLicenseDuration({ months: "", durationDays: 1 }), false);
  assert.equal(isValidLicenseDuration({ months: null, durationDays: 1 }), false);
  assert.equal(isValidLicenseDuration({ months: false, durationDays: 1 }), false);
  assert.equal(isValidLicenseDuration(null), false);
});

test("formats license duration labels correctly", () => {
  assert.equal(getLicenseDurationLabel({ months: 0, durationDays: 1 }), "1 ngày dùng thử");
  assert.equal(getLicenseDurationLabel({ months: 6 }), "6 tháng");
});

test("normalizes and hashes license keys deterministically", async () => {
  assert.equal(normalizeLicenseKey("ab12-cd34 ef"), "AB12CD34EF");
  const hashA = await hashLicenseKey("ab12-cd34");
  const hashB = await hashLicenseKey("AB12CD34");
  assert.equal(hashA, hashB);
  assert.equal(hashA.length, 64);
  await assert.rejects(() => hashLicenseKey("   ---  "), /Vui lòng nhập license key/);
});

test("selects the active non-revoked license with the latest expiration", () => {
  const now = 100000;
  const active = getActiveLicense([
    { id: "expired", expiresAt: now - 10 },
    { id: "revoked", expiresAt: now + 9999, revokedAt: now - 5 },
    { id: "soon", expiresAt: now + 100 },
    { id: "latest", expiresAt: now + 500 }
  ], now);
  assert.equal(active?.id, "latest");
  assert.equal(getActiveLicense([{ id: "expired", expiresAt: now }], now), null);
});
