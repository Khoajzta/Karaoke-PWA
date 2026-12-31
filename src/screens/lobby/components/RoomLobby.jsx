import React, { lazy, Suspense, useState, useEffect, useRef } from "react";
import { 
  PlusCircle, 
  ArrowRight, 
  Sparkles, 
  Music, 
  Smartphone, 
  Monitor, 
  Radio, 
  HelpCircle,
  LogIn,
  QrCode
} from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { rtdb, ref, get, runTransaction, getServerTime } from "../../../firebase/database";
import { useLicense } from "../../../context/LicenseContext";
import { GuestNameDialog } from "./GuestNameDialog";
import { getRoomCodeFromQR, getRoomOwnerName, isGuestUser, shouldPromptForGuestName } from "../../../utils/roomJoin";
import { getLicenseDurationLabel } from "../../../utils/license";
import { createInitialRoomSettings } from "../../../utils/roomSettings";

const LicenseAdminPanel = lazy(() => import("./LicenseAdminPanel").then((module) => ({
  default: module.LicenseAdminPanel
})));
const QRScannerModal = lazy(() => import("./QRScannerModal").then((module) => ({
  default: module.QRScannerModal
})));

const GUEST_NAME_STORAGE_KEY = "karaoke_saved_guest_name";

const getSavedGuestName = () => {
  try {
    return localStorage.getItem(GUEST_NAME_STORAGE_KEY) || "";
  } catch (error) {
    console.warn("Could not read the saved guest name:", error);
    return "";
  }
};

export const RoomLobby = ({ onJoinRoom, onRequireAuth, onNotify, urlRoomCode, pendingCreateRoom, onClearPendingCreate }) => {
  const { user, isConfigured, loginAsGuest } = useAuth();
  const { activeLicense, isLicenseAdmin, loading: licenseLoading, refreshLicense, redeemLicense } = useLicense();
  const [joinCode, setJoinCode] = useState(urlRoomCode || "");
  const [guestName, setGuestName] = useState(getSavedGuestName);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [joinPrompt, setJoinPrompt] = useState(null);
  const joinPromptRequestRef = useRef(0);
  const [licenseKey, setLicenseKey] = useState("");
  const [showLicensePrices, setShowLicensePrices] = useState(false);
  const [showLicensePanel, setShowLicensePanel] = useState(false);
  const [redeemingLicense, setRedeemingLicense] = useState(false);
  const [licenseFeedback, setLicenseFeedback] = useState(null);
  const [isLicenseAdminOpen, setIsLicenseAdminOpen] = useState(false);
  const hadSavedGuestNameOnOpen = useRef(null);
  const autoJoinAttemptedCode = useRef("");

  if (hadSavedGuestNameOnOpen.current === null) {
    hadSavedGuestNameOnOpen.current = Boolean(getSavedGuestName());
  }

  const guestTrialActive = Boolean(
    user?.isAnonymous &&
    Number(activeLicense?.durationDays) === 1 &&
    Number(activeLicense?.expiresAt) > getServerTime()
  );

  useEffect(() => {
    if (urlRoomCode) {
      setJoinCode(urlRoomCode.toUpperCase());
    }
  }, [urlRoomCode]);

  // Generate random 6-character uppercase alphanumeric room code (e.g. KARA88)
  const generateRoomCode = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  };

  // Host creates room
  const handleCreateRoom = async () => {
    if (!isConfigured) {
      setError("Vui lòng cấu hình Firebase trước khi tạo phòng!");
      return;
    }

    if (!user || (user.isAnonymous && !guestTrialActive)) {
      onRequireAuth({ 
        requiredGoogle: true, 
        title: "Đăng nhập để tạo phòng (Host)",
        pendingAction: "create"
      });
      return;
    }

    try {
      setLoading(true);
      setError("");

      const roomLicense = await refreshLicense();
      if (!roomLicense || Number(roomLicense.expiresAt) <= getServerTime()) {
        onNotify?.("Tài khoản chưa có license còn hạn. Hãy nhập mã dùng thử 1 ngày hoặc license key để tiếp tục.", "Cần kích hoạt license");
        return;
      }

      const roomData = {
        info: {
          hostUid: user.uid,
          hostName: user.displayName || "Host",
          licenseKeyHash: roomLicense.keyHash,
          createdAt: Date.now()
        },
        playback: {
          videoId: null,
          title: "",
          state: "idle",
          anchorServerTime: null,
          pausedAt: 0,
          advanceToken: "",
          duration: null,
          memberMuted: false
        },
        queueSequence: 0,
        queueSettings: {
          maxSongsPerMember: 1
        },
        roomSettings: createInitialRoomSettings()
      };

      let roomId = "";
      let created = false;
      for (let attempt = 0; attempt < 5 && !created; attempt += 1) {
        roomId = generateRoomCode();
        const result = await runTransaction(ref(rtdb, `rooms/${roomId}`), (existingRoom) => {
          if (existingRoom != null) return;
          return roomData;
        });
        created = result.committed;
      }
      if (!created) throw new Error("Không tạo được mã phòng mới. Vui lòng thử lại.");

      onJoinRoom(roomId, true);
    } catch (err) {
      console.error("Lỗi tạo phòng:", err);
      const msg = err.message || "";
      if (msg.toLowerCase().includes("permission_denied") || msg.toLowerCase().includes("permission denied")) {
        setError("Tài khoản chưa được cấp quyền tạo phòng. Vui lòng thử lại sau hoặc liên hệ hỗ trợ.");
      } else {
        setError("Không thể tạo phòng lúc này. Vui lòng kiểm tra kết nối rồi thử lại.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRedeemLicense = async (event) => {
    event.preventDefault();
    setRedeemingLicense(true);
    setLicenseFeedback(null);
    try {
      const licenseUser = user || await loginAsGuest("");
      const redeemed = await redeemLicense(licenseKey, licenseUser);
      setLicenseKey("");
      setLicenseFeedback({
        type: "success",
        message: `Đã kích hoạt ${getLicenseDurationLabel(redeemed)}. License có hiệu lực đến ${new Date(redeemed.expiresAt).toLocaleString("vi-VN")}.`
      });
    } catch (err) {
      setLicenseFeedback({ type: "error", message: err.message || "Không thể kích hoạt license key." });
    } finally {
      setRedeemingLicense(false);
    }
  };

  // Auto-trigger create room if user just logged in from "Tạo Phòng" request
  useEffect(() => {
    if (pendingCreateRoom && user && !user.isAnonymous) {
      onClearPendingCreate();
      handleCreateRoom();
    }
  }, [pendingCreateRoom, user]);

  // Join existing room
  const handleJoinRoom = async (e, roomCode = joinCode, guestNameOverride) => {
    e?.preventDefault();
    const formattedCode = roomCode.trim().toUpperCase();
    const roomGuestName = guestNameOverride ?? guestName;
    if (!formattedCode) {
      setError("Vui lòng nhập mã phòng!");
      return;
    }
    const needsGuestName = isGuestUser(user);
    if (needsGuestName && !roomGuestName.trim()) {
      setError("Vui lòng nhập tên khách trước khi vào phòng!");
      return;
    }

    try {
      setLoading(true);
      setError("");

      // Guests authenticate anonymously, but their name is only stored in this room.
      if (needsGuestName) {
        try {
          localStorage.setItem(GUEST_NAME_STORAGE_KEY, roomGuestName.trim());
        } catch (storageError) {
          console.warn("Could not save the guest name:", storageError);
        }
        try {
          await loginAsGuest(roomGuestName);
        } catch (authErr) {
          console.warn("Guest sign in error:", authErr);
          setError("Không thể đăng nhập bằng tên khách lúc này. Vui lòng kiểm tra kết nối rồi thử lại.");
          return;
        }
      }

      const roomRef = ref(rtdb, `rooms/${formattedCode}`);
      const snapshot = await get(roomRef);

      if (!snapshot.exists()) {
        setError(`Phòng "${formattedCode}" không tồn tại hoặc đã đóng!`);
        setLoading(false);
        return;
      }
      if (snapshot.val()?.members?._state === "deleting") {
        setError("Phòng này đang được đóng vì không còn người tham gia.");
        setLoading(false);
        return;
      }

      setJoinPrompt(null);
      setError("");
      onJoinRoom(formattedCode, false, needsGuestName ? roomGuestName : "");
    } catch (err) {
      console.error("Lỗi vào phòng:", err);
      const msg = err.message || "";
      if (msg.toLowerCase().includes("permission_denied") || msg.toLowerCase().includes("permission denied")) {
        setError("Bạn chưa được cấp quyền vào phòng này. Hãy kiểm tra mã phòng hoặc liên hệ hỗ trợ.");
      } else {
        setError("Không thể vào phòng lúc này. Vui lòng kiểm tra kết nối rồi thử lại.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const roomCode = urlRoomCode?.trim().toUpperCase();
    if (
      !roomCode ||
      !hadSavedGuestNameOnOpen.current ||
      !guestName.trim() ||
      user?.isAnonymous === false ||
      !isConfigured ||
      loading ||
      autoJoinAttemptedCode.current === roomCode
    ) return;

    autoJoinAttemptedCode.current = roomCode;
    handleJoinRoom(undefined, roomCode);
  }, [urlRoomCode, guestName, user, isConfigured, loading]);

  const handleGuestNameChange = (event) => {
    const nextName = event.target.value;
    setGuestName(nextName);
    try {
      if (nextName.trim()) localStorage.setItem(GUEST_NAME_STORAGE_KEY, nextName.trim());
      else localStorage.removeItem(GUEST_NAME_STORAGE_KEY);
    } catch (error) {
      console.warn("Could not save the guest name:", error);
    }
  };

  const prepareGuestNamePrompt = async (roomCode) => {
    const requestId = ++joinPromptRequestRef.current;
    setJoinCode("");
    setError("");
    setJoinPrompt({ roomCode, ownerName: "", loadingOwner: true });

    try {
      // Room reads require authentication; start an anonymous session before looking up the host.
      if (!user || user.isAnonymous) await loginAsGuest("");

      const snapshot = await get(ref(rtdb, `rooms/${roomCode}`));
      if (joinPromptRequestRef.current !== requestId) return;

      if (!snapshot.exists()) {
        setJoinPrompt({ roomCode, ownerName: "", loadingOwner: false });
        setError("Phòng không tồn tại hoặc đã đóng.");
        return;
      }

      const room = snapshot.val();
      if (room?.members?._state === "deleting") {
        setJoinPrompt({ roomCode, ownerName: "", loadingOwner: false });
        setError("Phòng này đang được đóng vì không còn người tham gia.");
        return;
      }

      setJoinPrompt({
        roomCode,
        ownerName: getRoomOwnerName(room),
        loadingOwner: false
      });
    } catch (lookupError) {
      if (joinPromptRequestRef.current !== requestId) return;
      console.warn("Could not load the scanned room owner:", lookupError);
      setJoinPrompt({ roomCode, ownerName: "", loadingOwner: false });
      setError("Không thể tải thông tin phòng. Vui lòng kiểm tra kết nối rồi thử lại.");
    }
  };

  const closeGuestNamePrompt = () => {
    if (loading) return;
    joinPromptRequestRef.current += 1;
    setJoinPrompt(null);
    setGuestName("");
    setError("");
  };

  const handleGuestNamePromptSubmit = (event) => {
    event.preventDefault();
    if (!joinPrompt?.roomCode) return;
    handleJoinRoom(event, joinPrompt.roomCode, guestName);
  };

  const handleQRScan = (value) => {
    const roomCode = getRoomCodeFromQR(value);
    if (!roomCode) {
      setError("Mã QR không chứa mã phòng Karaoke hợp lệ. Vui lòng thử mã khác hoặc nhập mã phòng.");
      return false;
    }
    setError("");
    setIsScannerOpen(false);
    if (shouldPromptForGuestName(user, guestName)) {
      prepareGuestNamePrompt(roomCode);
    } else {
      setJoinCode(roomCode);
      handleJoinRoom(undefined, roomCode);
    }
    return true;
  };

  return (
    <div className="lobby-page mx-auto flex min-h-[calc(100dvh-4rem)] flex-col justify-center py-8 md:py-12">
      {/* Hero Header */}
      <div className="lobby-hero mb-7 space-y-3 text-center md:mb-9 md:text-left">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-200">
          <Sparkles className="w-3.5 h-3.5" />
          <span>Phòng hát đồng bộ theo thời gian thực</span>
        </div>
        <h1 className="lobby-title font-display text-4xl leading-tight tracking-normal text-white sm:text-5xl md:max-w-3xl md:text-6xl">
          Cả phòng cùng hát.{" "}
          <br className="hidden sm:block" />
          <span className="text-emerald-400">
            Mọi thiết bị cùng nhịp.
          </span>
        </h1>
        <p className="mx-auto max-w-xl text-sm leading-6 text-slate-300 md:mx-0 md:text-base md:leading-7">
          Mở video trên máy tính hoặc TV, mọi người dùng điện thoại để xem lời và chọn bài hát cùng nhau.
        </p>
        {(!user || user.isAnonymous) && !guestTrialActive && (
          <div className="pt-1">
            <p className="mb-2 text-xs text-slate-400">
              Host đã tạo phòng trên thiết bị khác? Đăng nhập cùng tài khoản Google để dùng quyền Host ở đây.
            </p>
            <button
              type="button"
              onClick={() => onRequireAuth({
                requiredGoogle: true,
                title: "Đăng nhập Host trên thiết bị này",
                pendingRoomCode: !urlRoomCode ? joinCode.trim().toUpperCase() || null : null
              })}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-4 py-2.5 text-xs font-semibold text-indigo-100 transition-colors duration-200 hover:border-indigo-300/60 hover:bg-indigo-500/20 hover:text-white"
            >
              <LogIn className="h-4 w-4 text-emerald-300" />
              <span>Đăng nhập Host</span>
            </button>
          </div>
        )}
      </div>

      {user && !user.isAnonymous && (
        <section className="ambient-card lobby-license mx-auto mb-4 w-full max-w-5xl rounded-2xl px-3 py-2.5 sm:px-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <span className={`h-2 w-2 flex-shrink-0 rounded-full ${activeLicense ? "bg-emerald-400" : licenseLoading ? "animate-pulse bg-amber-300" : "bg-amber-300"}`} />
              <span className="font-semibold text-slate-200">License</span>
              <span className={`truncate ${activeLicense ? "text-emerald-300" : "text-slate-400"}`}>
                {licenseLoading
                  ? "Đang kiểm tra"
                  : activeLicense
                    ? `Có hiệu lực đến ${new Date(activeLicense.expiresAt).toLocaleDateString("vi-VN")}`
                    : "Chưa kích hoạt"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isLicenseAdmin && (
                <button type="button" onClick={() => setIsLicenseAdminOpen(true)} className="rounded-lg border border-amber-400/20 bg-amber-400/10 px-2.5 py-1.5 text-[10px] font-bold text-amber-200 transition-all duration-200 hover:bg-amber-400/20">
                  Quản lý
                </button>
              )}
              {!licenseLoading && !activeLicense && (
                <button
                  type="button"
                  onClick={() => setShowLicensePanel((visible) => !visible)}
                  aria-expanded={showLicensePanel}
                  className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[10px] font-semibold text-slate-200 transition-all duration-200 hover:bg-white/10 hover:text-white"
                >
                  {showLicensePanel ? "Đóng" : "Nhập license key"}
                </button>
              )}
            </div>
          </div>
          {showLicensePanel && !licenseLoading && !activeLicense && (
            <div className="lobby-panel-enter mt-3 border-t border-white/10 pt-3">
              <p className="text-xs text-slate-400">
                Muốn mua license key? Liên hệ Zalo{" "}
                <a href="https://zalo.me/0383184941" target="_blank" rel="noreferrer" className="font-semibold text-sky-300 underline decoration-sky-300/40 underline-offset-2 transition hover:text-sky-200">
                  Khoa · 0383184941
                </a>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowLicensePrices((visible) => !visible)}
                  aria-expanded={showLicensePrices}
                  className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[10px] font-semibold text-slate-200 transition-all duration-200 hover:bg-white/10"
                >
                  {showLicensePrices ? "Ẩn giá các gói" : "Xem giá các gói"}
                </button>
              </div>
              {showLicensePrices && (
                <div className="lobby-panel-enter mt-3 overflow-hidden rounded-xl border border-white/10 bg-slate-950/50">
                  <div className="grid grid-cols-3 gap-2 border-b border-white/10 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    <span>Thời hạn</span><span className="text-right">Giá gói</span><span className="text-right">Mỗi tháng</span>
                  </div>
                  {[
                    { months: 1, price: "58.000đ", monthly: "58.000đ" },
                    { months: 3, price: "158.000đ", monthly: "52.700đ" },
                    { months: 6, price: "278.000đ", monthly: "46.300đ" },
                    { months: 12, price: "478.000đ", monthly: "39.800đ" },
                  ].map((plan) => (
                    <div key={plan.months} className="grid grid-cols-3 gap-2 border-b border-white/5 px-3 py-2.5 text-xs last:border-0">
                      <span className="text-slate-300">{plan.months} tháng</span><span className="text-right font-semibold text-white">{plan.price}</span><span className="text-right text-slate-400">{plan.monthly}</span>
                    </div>
                  ))}
                </div>
              )}
              <form onSubmit={handleRedeemLicense} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={licenseKey}
                  onChange={(event) => setLicenseKey(event.target.value.toUpperCase())}
                  placeholder="Nhập license key"
                  autoComplete="off"
                  aria-label="License key"
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3.5 py-3 font-mono text-base tracking-wider text-white placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                />
                <button type="submit" disabled={redeemingLicense || !licenseKey.trim() || !isConfigured} className="ui-primary-button min-h-11 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50">
                  {redeemingLicense ? "Đang kích hoạt..." : "Kích hoạt key"}
                </button>
              </form>
            </div>
          )}
          {licenseFeedback && <p className={`lobby-feedback mt-2 text-xs ${licenseFeedback.type === "success" ? "text-emerald-300" : "text-rose-300"}`}>{licenseFeedback.message}</p>}
        </section>
      )}

      {isLicenseAdminOpen && (
        <Suspense fallback={null}>
          <LicenseAdminPanel open onClose={() => setIsLicenseAdminOpen(false)} />
        </Suspense>
      )}

      {error && (
        <div className="lobby-feedback mx-auto mb-4 max-w-md rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-center text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Main Action Cards */}
      <div className="mx-auto grid w-full max-w-5xl items-stretch gap-4 md:grid-cols-2">
        {/* Create Room (Host) */}
        <div className="ambient-card lobby-card flex h-full flex-col justify-between rounded-2xl p-5 sm:p-6">
          <div className="space-y-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-300/20">
              <Monitor className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                Tạo Phòng Hát Mới
                <span className="text-[10px] font-bold bg-indigo-500/15 text-indigo-200 px-2 py-0.5 rounded-full uppercase border border-indigo-300/20">
                  Chủ phòng
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Dành cho người mở video và điều khiển buổi hát. Cần đăng nhập Google.
              </p>
            </div>

            <ul className="text-xs text-slate-400 space-y-1.5 pt-2">
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                <span>Điều khiển phát, tạm dừng, tua nhạc</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                <span>Kéo thả sắp xếp danh sách chờ</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                <span>Hiển thị mã QR để khách quét nhanh</span>
              </li>
            </ul>
          </div>

          <button
            onClick={handleCreateRoom}
            disabled={loading}
            className="ui-primary-button mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-all duration-200 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{loading ? "Đang tạo phòng..." : "Tạo phòng hát"}</span>
          </button>
        </div>

        {/* Join Room (Member) */}
        <div className="ambient-card lobby-card flex h-full flex-col justify-between rounded-2xl p-5 sm:p-6">
          <div className="space-y-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-300/20">
              <Smartphone className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white flex flex-wrap items-center gap-2">
                Vào Phòng Đang Hát
                <span className="text-[10px] font-bold bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full uppercase border border-slate-700 whitespace-nowrap flex-shrink-0">
                  Người tham gia
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Dùng điện thoại hoặc máy tính bảng để xem lời và chọn bài hát.
              </p>
            </div>

            <form onSubmit={handleJoinRoom} className="space-y-3 pt-2">
              <div>
                <label htmlFor="room-code" className="mb-1 block text-xs font-medium text-slate-400">
                  Nhập mã phòng 6 ký tự
                </label>
                <input
                  id="room-code"
                  type="text"
                  maxLength={6}
                  placeholder="VD: KARA88"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 text-center font-mono text-lg font-bold tracking-widest text-emerald-200 placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setIsScannerOpen(true)}
                  className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-indigo-300/25 bg-indigo-500/10 px-4 py-2.5 text-sm font-semibold text-indigo-100 transition-colors duration-200 hover:border-indigo-300/50 hover:bg-indigo-500/20"
                >
                  <QrCode className="h-4 w-4" />
                  <span>Quét mã QR phòng bằng camera</span>
                </button>
              </div>

              {(!user || user.isAnonymous) && (
                <div>
                  <label htmlFor="guest-name" className="block text-xs text-slate-400 mb-1 font-medium">
                    Tên hiển thị trong phòng (bắt buộc)
                  </label>
                  <input
                    id="guest-name"
                    type="text"
                    maxLength={32}
                    autoComplete="off"
                    placeholder="Nhập tên của bạn"
                    value={guestName}
                    onChange={handleGuestNameChange}
                    className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 text-center text-base text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !joinCode || ((!user || user.isAnonymous) && !guestName.trim())}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-100 transition-colors duration-200 hover:bg-emerald-500/20 active:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span>{loading ? "Đang vào..." : "Tham gia phòng"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="mt-4 border-t border-white/10 pt-3 text-center text-xs text-slate-400">
            Tên khách được lưu trên thiết bị này để lần sau vào phòng nhanh hơn.
          </div>
        </div>
      </div>

      {isScannerOpen && (
        <Suspense fallback={null}>
          <QRScannerModal
            isOpen
            onClose={() => setIsScannerOpen(false)}
            onScan={handleQRScan}
          />
        </Suspense>
      )}

      <GuestNameDialog
        isOpen={Boolean(joinPrompt)}
        ownerName={joinPrompt?.ownerName}
        loadingOwner={Boolean(joinPrompt?.loadingOwner)}
        loading={loading}
        error={joinPrompt ? error : ""}
        value={guestName}
        onChange={(event) => setGuestName(event.target.value)}
        onSubmit={handleGuestNamePromptSubmit}
        onClose={closeGuestNamePrompt}
      />

      {/* Feature highlights */}
      <div className="mx-auto mt-6 grid w-full max-w-5xl grid-cols-1 gap-4 text-center sm:grid-cols-3 sm:gap-6">
        <div className="lobby-feature flex items-start gap-3 text-left sm:justify-center">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-300/15"><Radio className="h-4 w-4" /></div>
          <div><div className="mb-1 text-sm font-bold text-slate-200">Video khớp trên mọi thiết bị</div><p className="text-xs text-slate-400">Mọi người cùng xem video ở gần như một thời điểm.</p></div>
        </div>
        <div className="lobby-feature flex items-start gap-3 text-left sm:justify-center">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-200 ring-1 ring-indigo-300/15"><Music className="h-4 w-4" /></div>
          <div><div className="mb-1 text-sm font-bold text-slate-200">Âm thanh dễ điều chỉnh</div><p className="text-xs text-slate-400">Mỗi người có thể tự bật hoặc tắt tiếng trên điện thoại.</p></div>
        </div>
        <div className="lobby-feature flex items-start gap-3 text-left sm:justify-center">
          <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-200 ring-1 ring-indigo-300/15"><HelpCircle className="h-4 w-4" /></div>
          <div><div className="mb-1 text-sm font-bold text-slate-200">Giữ màn hình luôn sáng</div><p className="text-xs text-slate-400">Màn hình điện thoại hạn chế tự tắt khi bạn đang hát.</p></div>
        </div>
      </div>
    </div>
  );
};
