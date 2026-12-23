export const LICENSE_PLANS = [1, 3, 6, 12];
const DAY_MS = 24 * 60 * 60 * 1000;

export const isValidLicenseDuration = (license) => {
  const rawMonths = license?.months;
  const hasExplicitMonths = rawMonths !== undefined && rawMonths !== null && rawMonths !== "" && typeof rawMonths !== "boolean";
  const hasNoDurationDays = license?.durationDays === undefined || license?.durationDays === null;
  if (!hasExplicitMonths) return false;
  return (LICENSE_PLANS.includes(Number(rawMonths)) && hasNoDurationDays) ||
    (Number(rawMonths) === 0 && Number(license?.durationDays) === 1);
};

export const addLicenseMonths = (timestamp, months) => {
  const startedAt = Number(timestamp);
  const monthCount = Number(months);
  const date = new Date(startedAt);
  if (!Number.isFinite(startedAt) || !Number.isInteger(monthCount) || Number.isNaN(date.getTime())) {
    return Number.NaN;
  }

  const startDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + monthCount);

  const finalDayOfTargetMonth = new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    0
  )).getUTCDate();

  date.setUTCDate(Math.min(startDay, finalDayOfTargetMonth));
  return date.getTime();
};

export const addLicenseDuration = (timestamp, license) => {
  const startedAt = Number(timestamp);
  return Number(license?.durationDays) === 1
    ? startedAt + DAY_MS
    : addLicenseMonths(startedAt, Number(license?.months));
};

export const getLicenseDurationLabel = (license) =>
  Number(license?.durationDays) === 1 ? "1 ngày dùng thử" : `${license?.months} tháng`;

export const normalizeLicenseKey = (value) =>
  String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export const hashLicenseKey = async (value) => {
  const normalized = normalizeLicenseKey(value);
  if (!normalized) throw new Error("Vui lòng nhập license key.");
  if (!globalThis.crypto?.subtle) throw new Error("Trình duyệt không hỗ trợ bảo mật license key.");

  const bytes = new TextEncoder().encode(normalized);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

export const getActiveLicense = (licenses, now = Date.now()) =>
  (licenses || [])
    .filter((license) => !license?.revokedAt && Number(license?.expiresAt) > now)
    .sort((a, b) => Number(b.expiresAt) - Number(a.expiresAt))[0] || null;
