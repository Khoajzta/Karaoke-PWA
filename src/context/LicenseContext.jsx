import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useAuth } from "./AuthContext";
import { get, getServerTime, onValue, ref, rtdb, runTransaction, set } from "../firebase/database";
import { addLicenseDuration, getActiveLicense, hashLicenseKey, isValidLicenseDuration } from "../utils/license";

const LicenseContext = createContext(null);

const readAccountLicenses = async (uid) => {
  if (!rtdb || !uid) return [];

  const pointerSnapshot = await get(ref(rtdb, `userLicenses/${uid}`));
  const pointers = pointerSnapshot.val() || {};
  const entries = Object.entries(pointers).filter(([, enabled]) => enabled === true);
  const licenses = await Promise.all(entries.map(async ([keyHash]) => {
    const snapshot = await get(ref(rtdb, `licenseKeys/${keyHash}`));
    const record = snapshot.val();
    if (!record || record.uid !== uid) return null;
    return { ...record, keyHash };
  }));

  return licenses.filter(Boolean);
};

export const LicenseProvider = ({ children }) => {
  const { user } = useAuth();
  const [licenses, setLicenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isLicenseAdmin, setIsLicenseAdmin] = useState(false);

  useEffect(() => {
    if (!user || !rtdb) {
      setLicenses([]);
      setIsLicenseAdmin(false);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    let cancelled = false;
    let licenseUnsubscribers = [];
    const unsubscribe = onValue(ref(rtdb, `userLicenses/${user.uid}`), async (snapshot) => {
      licenseUnsubscribers.forEach((unsubscribeLicense) => unsubscribeLicense());
      licenseUnsubscribers = [];
      const entries = Object.entries(snapshot.val() || {}).filter(([, enabled]) => enabled === true);
      const nextLicenses = new Map();
      if (!cancelled) setLicenses([]);
      if (entries.length === 0) {
        if (!cancelled) setLoading(false);
        return;
      }

      for (const [keyHash] of entries) {
        const unsubscribeLicense = onValue(ref(rtdb, `licenseKeys/${keyHash}`), (licenseSnapshot) => {
          const record = licenseSnapshot.val();
          if (record?.uid === user.uid) {
            nextLicenses.set(keyHash, { ...record, keyHash });
            const displayName = user.displayName?.trim().slice(0, 100);
            if (displayName && record.displayName !== displayName) {
              set(ref(rtdb, `licenseKeys/${keyHash}/displayName`), displayName).catch((error) => {
                console.warn("Không thể đồng bộ tên tài khoản với license:", error);
              });
            }
          } else {
            nextLicenses.delete(keyHash);
          }
          if (!cancelled) {
            setLicenses(Array.from(nextLicenses.values()));
            setLoading(false);
          }
        }, (error) => {
          console.error("Không thể đọc license của tài khoản:", error);
          nextLicenses.delete(keyHash);
          if (!cancelled) {
            setLicenses(Array.from(nextLicenses.values()));
            setLoading(false);
          }
        });
        licenseUnsubscribers.push(unsubscribeLicense);
      }
    }, (error) => {
      console.error("Không thể đọc license của tài khoản:", error);
      if (!cancelled) {
        setLicenses([]);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
      licenseUnsubscribers.forEach((unsubscribeLicense) => unsubscribeLicense());
    };
  }, [user?.uid, user?.isAnonymous, user?.displayName]);

  useEffect(() => {
    if (!user || user.isAnonymous || !rtdb) {
      setIsLicenseAdmin(false);
      return undefined;
    }

    return onValue(ref(rtdb, `licenseAdmins/${user.uid}`), (snapshot) => {
      setIsLicenseAdmin(snapshot.val() === true);
    }, (error) => {
      console.error("Không thể kiểm tra quyền quản lý license:", error);
      setIsLicenseAdmin(false);
    });
  }, [user?.uid, user?.isAnonymous]);

  const refreshLicense = useCallback(async (licenseUser = user) => {
    if (!licenseUser || !rtdb) return null;
    const nextLicenses = await readAccountLicenses(licenseUser.uid);
    setLicenses(nextLicenses);
    return getActiveLicense(nextLicenses, getServerTime());
  }, [user?.uid]);

  const redeemLicense = useCallback(async (licenseKey, licenseUser = user) => {
    if (!licenseUser) throw new Error("Không thể xác định tài khoản để kích hoạt mã.");
    if (!rtdb) throw new Error("Firebase chưa được cấu hình.");

    const keyHash = await hashLicenseKey(licenseKey);
    const licenseRef = ref(rtdb, `licenseKeys/${keyHash}`);
    const keySnapshot = await get(licenseRef);
    const keyRecord = keySnapshot.val();
    if (!keyRecord || !isValidLicenseDuration(keyRecord)) {
      throw new Error("License key không hợp lệ.");
    }
    if (licenseUser.isAnonymous && Number(keyRecord.durationDays) !== 1) {
      throw new Error("Khi chưa đăng nhập Google, chỉ có thể dùng mã thử 1 ngày.");
    }
    if (keyRecord.revokedAt) throw new Error("License key này đã bị thu hồi.");

    if (keyRecord.uid && keyRecord.uid !== licenseUser.uid) {
      throw new Error("License key này đã được sử dụng bởi tài khoản khác.");
    }

    if (keyRecord.uid === licenseUser.uid) {
      if (Number(keyRecord.expiresAt) <= getServerTime()) {
        throw new Error("License key này đã được kích hoạt và đã hết hạn. Vui lòng dùng key mới.");
      }
      await set(ref(rtdb, `userLicenses/${licenseUser.uid}/${keyHash}`), true);
      await refreshLicense(licenseUser);
      return keyRecord;
    }

    const activeLicense = getActiveLicense(await readAccountLicenses(licenseUser.uid), getServerTime());
    if (activeLicense) {
      const expiry = new Date(activeLicense.expiresAt).toLocaleDateString("vi-VN");
      throw new Error(`Tài khoản đang có license đến ${expiry}. Hãy kích hoạt key mới sau khi gói hiện tại hết hạn.`);
    }

    const redeemedAt = getServerTime();
    const transaction = await runTransaction(licenseRef, (current) => {
      const latestRecord = current || keyRecord;
      if (latestRecord.uid || latestRecord.revokedAt) return;
      if (!isValidLicenseDuration(latestRecord)) return;
      return {
        ...latestRecord,
        uid: licenseUser.uid,
        redeemedAt,
        expiresAt: addLicenseDuration(redeemedAt, latestRecord),
        ...(licenseUser.displayName?.trim() ? { displayName: licenseUser.displayName.trim().slice(0, 100) } : {})
      };
    });

    const claimedRecord = transaction.snapshot.val();
    if (!transaction.committed) {
      if (claimedRecord?.uid === licenseUser.uid) {
        await set(ref(rtdb, `userLicenses/${licenseUser.uid}/${keyHash}`), true);
        await refreshLicense(licenseUser);
        return { ...claimedRecord, keyHash };
      }
      if (claimedRecord?.uid) {
        throw new Error("License key này đã được kích hoạt bởi tài khoản khác.");
      }
      throw new Error("Không thể xác nhận license key lúc này. Vui lòng thử lại hoặc liên hệ hỗ trợ nếu lỗi vẫn tiếp diễn.");
    }
    if (claimedRecord?.uid !== licenseUser.uid) {
      throw new Error("Không xác nhận được quyền sở hữu license key. Hãy thử tải lại ứng dụng.");
    }

    await set(ref(rtdb, `userLicenses/${licenseUser.uid}/${keyHash}`), true);
    await refreshLicense(licenseUser);
    return { ...claimedRecord, keyHash };
  }, [user?.uid, user?.isAnonymous, user?.displayName, refreshLicense]);

  const activeLicense = getActiveLicense(licenses, getServerTime());

  return (
    <LicenseContext.Provider value={{
      activeLicense,
      isLicenseAdmin,
      licenses,
      loading,
      refreshLicense,
      redeemLicense
    }}>
      {children}
    </LicenseContext.Provider>
  );
};

export const useLicense = () => {
  const context = useContext(LicenseContext);
  if (!context) throw new Error("useLicense must be used within a LicenseProvider");
  return context;
};
