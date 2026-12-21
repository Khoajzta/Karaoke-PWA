import test from "node:test";
import assert from "node:assert/strict";
import { addLicenseDuration, addLicenseMonths } from "./license.js";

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
