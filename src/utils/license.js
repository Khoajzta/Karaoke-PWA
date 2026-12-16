export const LICENSE_PLANS = [1, 3, 6, 12];
const DAY_MS = 24 * 60 * 60 * 1000;

export const isValidLicenseDuration = (license) => {
  const hasNoDurationDays = license?.durationDays === undefined || license?.durationDays === null;
  return (LICENSE_PLANS.includes(Number(license?.months)) && hasNoDurationDays) ||
    (Number(license?.months) === 0 && Number(license?.durationDays) === 1);
};

export const addLicenseDuration = (timestamp, license) =>
  timestamp + (Number(license?.durationDays) === 1
    ? DAY_MS
    : Number(license?.months) * 30 * DAY_MS);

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

export const addLicenseMonths = (timestamp, months) => timestamp + months * 30 * DAY_MS;

export const getActiveLicense = (licenses, now = Date.now()) =>
  (licenses || [])
    .filter((license) => !license?.revokedAt && Number(license?.expiresAt) > now)
    .sort((a, b) => Number(b.expiresAt) - Number(a.expiresAt))[0] || null;
