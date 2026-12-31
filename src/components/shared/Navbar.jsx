import React, { useState, useEffect, useRef } from "react";
import { 
  Mic2, 
  LogOut, 
  User, 
  QrCode, 
  Copy, 
  Check, 
  Radio, 
  ShieldCheck, 
  Zap,
  Smartphone,
  Users,
  KeyRound,
  Loader2,
  Video,
  VideoOff,
  X,
  Settings
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useLicense } from "../../context/LicenseContext";
import { onValue, ref, rtdb, subscribeServerTimeOffset } from "../../firebase/database";
import { getLicenseDurationLabel } from "../../utils/license";

export const Navbar = React.memo(({
  roomId, 
  isHost, 
  isRoomOwner = false,
  ownerUid,
  onOpenQR, 
  onOpenSettings,
  onLeaveRoom,
  onLogout,
  onAddHost,
  onRemoveHost,
  onSetMemberVolume,
  onSetMemberVideoDisabled,
  wakeLockActive,
  memberCount = 1,
  membersList = []
}) => {
  const { user, logout, loginAsGuest, isConfigured } = useAuth();
  const { activeLicense, isLicenseAdmin, redeemLicense } = useLicense();
  const [copied, setCopied] = useState(false);
  const [uidCopied, setUidCopied] = useState(false);
  const [offsetMs, setOffsetMs] = useState(0);
  const [isMembersOpen, setIsMembersOpen] = useState(false);
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [licenseCode, setLicenseCode] = useState("");
  const [redeemingLicense, setRedeemingLicense] = useState(false);
  const [licenseFeedback, setLicenseFeedback] = useState(null);
  const [searchCallsToday, setSearchCallsToday] = useState(0);
  const [searchUsageDayKey, setSearchUsageDayKey] = useState(() => new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date()));
  const accountActionsRef = useRef(null);
  const accountTriggerRef = useRef(null);
  const membersMenuRef = useRef(null);
  const membersTriggerRef = useRef(null);

  useEffect(() => {
    if (!isAccountOpen) return undefined;
    const handlePointerDown = (event) => {
      if (!accountActionsRef.current?.contains(event.target)) setIsAccountOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setIsAccountOpen(false);
        accountTriggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isAccountOpen]);

  useEffect(() => {
    if (!isMembersOpen) return undefined;
    const handlePointerDown = (event) => {
      if (!membersMenuRef.current?.contains(event.target)) setIsMembersOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setIsMembersOpen(false);
        membersTriggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMembersOpen]);

  useEffect(() => {
    const unsub = subscribeServerTimeOffset((val) => {
      setOffsetMs(Math.round(val));
    });
    return unsub;
  }, []);

  useEffect(() => {
    const refreshDayKey = () => setSearchUsageDayKey(new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Los_Angeles",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date()));
    const timer = window.setInterval(refreshDayKey, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isLicenseAdmin || !rtdb) {
      setSearchCallsToday(0);
      return undefined;
    }
    return onValue(ref(rtdb, `youtubeSearchUsage/${searchUsageDayKey}`), (snapshot) => {
      const perUserCounts = snapshot.val() || {};
      setSearchCallsToday(Object.values(perUserCounts).reduce((total, count) => total + (Number(count) || 0), 0));
    }, (error) => console.error("Could not read YouTube search usage:", error));
  }, [isLicenseAdmin, searchUsageDayKey]);

  const handleCopyRoom = () => {
    if (!roomId) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${roomId}`;
    navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyUid = async () => {
    if (!user?.uid) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(user.uid);
      } else {
        const temporaryInput = document.createElement("textarea");
        temporaryInput.value = user.uid;
        temporaryInput.setAttribute("readonly", "");
        temporaryInput.style.position = "fixed";
        temporaryInput.style.opacity = "0";
        document.body.appendChild(temporaryInput);
        let didCopy = false;
        try {
          temporaryInput.select();
          didCopy = document.execCommand("copy");
        } finally {
          temporaryInput.remove();
        }
        if (!didCopy) throw new Error("Clipboard copy was not available");
      }
      setUidCopied(true);
      window.setTimeout(() => setUidCopied(false), 2000);
    } catch (error) {
      console.error("Không thể sao chép UID:", error);
    }
  };

  const handleAccountLogout = () => {
    setIsAccountOpen(false);
    return (onLogout || logout)();
  };

  const handleRedeemLicense = async (event) => {
    event.preventDefault();
    setRedeemingLicense(true);
    setLicenseFeedback(null);
    try {
      const licenseUser = user || await loginAsGuest("");
      const redeemed = await redeemLicense(licenseCode, licenseUser);
      setLicenseCode("");
      setLicenseFeedback({
        type: "success",
        message: `Đã kích hoạt ${getLicenseDurationLabel(redeemed)}, hết hạn ${new Date(redeemed.expiresAt).toLocaleString("vi-VN")}.`
      });
    } catch (error) {
      setLicenseFeedback({ type: "error", message: error.message || "Không thể kích hoạt mã." });
    } finally {
      setRedeemingLicense(false);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-indigo-400/20 bg-slate-900 px-2 py-1.5 sm:px-4 sm:py-2.5">
      <div className={`mx-auto flex min-w-0 items-center justify-between gap-1 sm:gap-2 ${roomId ? "w-full max-w-none" : "max-w-7xl"}`}>

        {/* Brand */}
        <div className="flex flex-shrink-0 items-center gap-2">
            <div className="w-8 h-8 sm:w-8 sm:h-8 rounded-xl bg-emerald-500 flex items-center justify-center text-slate-950">
            <Mic2 className="w-4 h-4" />
          </div>
          {!roomId && (
            <span className="font-display text-sm tracking-normal text-emerald-300 sm:text-base">
              KOL - KARAOKE
            </span>
          )}
        </div>

        {/* Center: Room & Sync Info (if in room) */}
        {roomId && (
          <div className="navbar-room-center flex min-w-0 flex-1 items-center justify-center gap-1 sm:gap-2">
            {/* Room code badge */}
            <div className="room-code-badge flex h-9 min-w-0 items-center gap-1 rounded-xl border border-white/10 bg-white/5 px-1 text-xs sm:px-2">
              <span className="room-code-value min-w-0 flex-1 truncate font-mono text-[11px] font-bold tracking-wider text-emerald-300 sm:text-xs">#{roomId}</span>
              <button
                onClick={handleCopyRoom}
                aria-label="Sao chép liên kết mời"
                title="Sao chép link mời"
                className="room-code-action flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-700/70 hover:text-white"
              >
                {copied ? <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400" /> : <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5" />}
              </button>
              <button
                onClick={onOpenQR}
                aria-label="Mở mã QR phòng"
                title="Mã QR phòng"
                className="room-code-action flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-700/70 hover:text-white"
              >
                <QrCode className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-300" />
              </button>
            </div>

            {/* Member count badge */}
            <div className="relative" ref={membersMenuRef}>
              <button
                ref={membersTriggerRef}
                type="button"
                onClick={() => setIsMembersOpen(!isMembersOpen)}
                aria-label={`Xem thành viên, ${memberCount} người`}
                aria-expanded={isMembersOpen}
                title="Bấm để xem danh sách thành viên"
                className="w-9 h-9 sm:w-auto sm:min-w-10 sm:h-9 flex items-center justify-center gap-1 bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/80 px-1 sm:px-2 rounded-xl text-xs text-white transition active:scale-95 flex-shrink-0"
              >
                <Users className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-300" />
                <span className="font-bold text-emerald-300 font-mono text-[11px] sm:text-xs">{memberCount}</span>
              </button>

              {/* Dropdown members list */}
              {isMembersOpen && (
                <div className="absolute top-full right-0 z-50 mt-2 w-56 max-w-[calc(100vw-1rem)] rounded-2xl border border-white/10 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-xl sm:w-64">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800 mb-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <Users className="w-3.5 h-3.5 text-emerald-300" />
                      <span>Thành viên ({memberCount})</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsMembersOpen(false)}
                      aria-label="Đóng danh sách thành viên"
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-white"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto">
                    {membersList.length > 0 ? membersList.map((m) => (
                      <div key={m.uid} className="flex flex-col gap-1.5 p-1.5 rounded-xl hover:bg-slate-800/60 transition">
                       <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          {m.photoURL ? (
                            <img src={m.photoURL} alt={m.name} className="w-6 h-6 rounded-full flex-shrink-0" />
                          ) : (
                            <div className="w-6 h-6 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 flex-shrink-0">
                              <User className="w-3.5 h-3.5" />
                            </div>
                          )}
                          <span className="text-xs text-slate-200 truncate font-medium">{m.name || "Khách"}</span>
                        </div>
                        {m.isHost && (
                          <span className="text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded flex-shrink-0">HOST</span>
                        )}
                        {isHost && !m.isHost && (
                          <button
                            onClick={async () => {
                              const added = await onAddHost?.(m);
                              if (added) setIsMembersOpen(false);
                            }}
                            title={`Thêm ${m.name || "khách"} làm host`}
                            aria-label={`Thêm ${m.name || "khách"} làm host`}
                            className="flex-shrink-0 flex items-center gap-1 px-1.5 py-1 rounded-lg border border-amber-500/30 text-amber-300 hover:bg-amber-500/10 text-[10px] font-semibold transition"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Thêm host</span>
                          </button>
                        )}
                        {isRoomOwner && m.isHost && m.uid !== ownerUid && (
                          <button
                            onClick={async () => {
                              const removed = await onRemoveHost?.(m);
                              if (removed) setIsMembersOpen(false);
                            }}
                            title={`Gỡ quyền host của ${m.name || "thành viên"}`}
                            aria-label={`Gỡ quyền host của ${m.name || "thành viên"}`}
                            className="flex-shrink-0 flex items-center gap-1 px-1.5 py-1 rounded-lg border border-rose-500/30 text-rose-300 hover:bg-rose-500/10 text-[10px] font-semibold transition"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Gỡ host</span>
                          </button>
                        )}
                       </div>
                       {isHost && !m.isHost && (
                         <button
                           type="button"
                           onClick={() => onSetMemberVideoDisabled?.(m, !m.videoDisabled)}
                           title={m.videoDisabled ? `Bật lại video và âm thanh của ${m.name || "khách"}` : `Tắt video và âm thanh của ${m.name || "khách"}`}
                           aria-label={m.videoDisabled ? `Bật lại video và âm thanh của ${m.name || "khách"}` : `Tắt video và âm thanh của ${m.name || "khách"}`}
                           aria-pressed={Boolean(m.videoDisabled)}
                           className={`ml-8 flex min-h-8 w-[calc(100%-2rem)] items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${m.videoDisabled ? "border-rose-500/30 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" : "border-slate-700 bg-slate-800/70 text-slate-300 hover:bg-slate-700"}`}
                         >
                           {m.videoDisabled ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
                           <span>{m.videoDisabled ? "Bật lại video và âm thanh" : "Tắt video và âm thanh"}</span>
                         </button>
                       )}
                       {isHost && !m.isHost && (
                         <label className="flex items-center gap-2 pl-8 text-[10px] text-slate-400">
                           <span className="whitespace-nowrap">Âm lượng {m.hostVolume ?? 100}%</span>
                           <input
                             type="range"
                             min="0"
                             max="100"
                             step="1"
                             value={m.hostVolume ?? 100}
                             onChange={(event) => onSetMemberVolume?.(m, event.target.value)}
                             aria-label={`Điều chỉnh âm lượng của ${m.name || "khách"}`}
                             className="min-w-0 flex-1 accent-emerald-400 h-1 cursor-pointer"
                           />
                         </label>
                       )}
                      </div>
                    )) : (
                      <div className="text-xs text-slate-500 text-center py-2">Đang kết nối...</div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Sync badge — desktop only */}
            <div
              title="Trạng thái phát video trên các thiết bị"
              className="hidden md:flex h-9 items-center gap-1 px-2 rounded-xl bg-slate-800/50 border border-slate-700/50 text-[11px] font-mono text-emerald-400"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 sync-live"></span>
              <span>Đang khớp</span>
            </div>

            {/* Wake lock — desktop only */}
            {wakeLockActive && (
              <div
                title="Màn hình luôn sáng (Wake Lock)"
                className="hidden lg:flex h-9 items-center gap-1 px-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-400"
              >
                <Zap className="w-3 h-3" />
                <span>Luôn sáng</span>
              </div>
            )}
          </div>
        )}

        {/* Right: User + actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
          <div className="relative" ref={accountActionsRef}>
                <button
                  ref={accountTriggerRef}
                  type="button"
                  onClick={() => setIsAccountOpen((open) => !open)}
                  aria-label={`Tài khoản: ${user?.displayName || "Khách"}`}
                  aria-expanded={isAccountOpen}
                  aria-controls="account-actions"
                  title="Tài khoản"
                  className="h-9 flex items-center gap-1 bg-slate-800/60 border border-slate-700/60 px-1.5 sm:px-2 rounded-xl hover:bg-slate-800 transition"
                >
                    {user?.photoURL ? (
                      <img src={user.photoURL} alt="" className="w-5 h-5 rounded-full flex-shrink-0" />
                  ) : (
                    <User className="w-5 h-5 text-slate-400 flex-shrink-0" />
                  )}
                  {isHost && (
                    <span className="text-[9px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1 py-px rounded leading-none">
                      HOST
                    </span>
                  )}
                  <span className={`${user && !user.isAnonymous ? "hidden sm:block" : "block"} text-xs font-medium text-slate-200 max-w-[72px] truncate`}>
                    {user?.displayName || "Khách"}
                  </span>
                </button>

                {isAccountOpen && (
                  <div id="account-actions" className="absolute right-0 top-full z-50 mt-2 max-h-[calc(100dvh-5rem)] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-2 shadow-2xl">
                    <div className="px-3 py-2 text-xs text-slate-400 truncate border-b border-slate-800">
                      {user?.displayName || "Khách"}
                    </div>
                    <div className="mt-2 rounded-xl border border-slate-700/70 bg-slate-800/50 p-3">
                      {activeLicense ? (
                        <p className="text-xs leading-relaxed text-emerald-200">
                          <span className="font-semibold">Đang có quyền sử dụng</span>
                          <br />Hết hạn {new Date(activeLicense.expiresAt).toLocaleString("vi-VN")}
                        </p>
                      ) : (
                        <>
                          <label htmlFor="account-license-code" className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                            <KeyRound className="h-3.5 w-3.5 text-emerald-300" />
                            {!user || user.isAnonymous ? "Nhập mã dùng thử 1 ngày" : "Nhập mã dùng thử / license"}
                          </label>
                          <p className="mt-1 text-[10px] text-slate-400">
                            {!user || user.isAnonymous ? "Dùng 24 giờ trên thiết bị này, không cần đăng nhập Google." : "Mã dùng thử có hiệu lực 24 giờ kể từ lúc kích hoạt."}
                          </p>
                          <form onSubmit={handleRedeemLicense} className="mt-2 space-y-2">
                            <input
                              id="account-license-code"
                              type="text"
                              value={licenseCode}
                              onChange={(event) => setLicenseCode(event.target.value.toUpperCase())}
                              placeholder="Nhập mã của bạn"
                              autoComplete="off"
                              aria-label="Mã dùng thử hoặc license"
                              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs tracking-wider text-white placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                            />
                            <button type="submit" disabled={redeemingLicense || !licenseCode.trim() || !isConfigured} className="flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-emerald-400 px-3 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60">
                              {redeemingLicense && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              {redeemingLicense ? "Đang kích hoạt..." : "Kích hoạt mã"}
                            </button>
                          </form>
                        </>
                      )}
                      {licenseFeedback && <p role="status" className={`mt-2 text-[11px] leading-relaxed ${licenseFeedback.type === "success" ? "text-emerald-300" : "text-rose-300"}`}>{licenseFeedback.message}</p>}
                    </div>
                    {isLicenseAdmin && (
                      <div className="mt-2 rounded-xl border border-slate-700/70 bg-slate-800/60 px-3 py-2.5">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-slate-300">Tìm kiếm YouTube hôm nay</span>
                          <span className="font-mono font-bold text-emerald-300">{searchCallsToday}/100</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-400">
                          Còn ước tính {Math.max(0, 100 - searchCallsToday)} lượt · reset 00:00 giờ Pacific
                        </div>
                      </div>
                    )}
                    {user?.uid && <button
                      type="button"
                      onClick={handleCopyUid}
                      title={user.uid}
                      className="mt-2 w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-slate-200 hover:bg-slate-800 transition"
                    >
                      {uidCopied ? <Check className="w-4 h-4 flex-shrink-0 text-emerald-400" /> : <Copy className="w-4 h-4 flex-shrink-0 text-slate-400" />}
                      <span>{uidCopied ? "Đã sao chép UID" : "Sao chép UID"}</span>
                    </button>}
                    {user && (
                      <button
                        type="button"
                        onClick={handleAccountLogout}
                        className="mt-1 w-full flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-rose-300 hover:bg-rose-500/10 transition"
                      >
                        <LogOut className="w-4 h-4 flex-shrink-0" />
                        <span>{roomId ? isRoomOwner ? "Kết thúc phòng & đăng xuất" : "Rời phòng & đăng xuất" : "Đăng xuất"}</span>
                      </button>
                    )}
                  </div>
                )}
          </div>

          {/* Host Room Settings button */}
          {roomId && isHost && onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title="Cài đặt phòng"
              aria-label="Cài đặt phòng"
              className="h-9 px-2 sm:px-2.5 rounded-xl transition text-[11px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap text-emerald-200 hover:text-white bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/25"
            >
              <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
              <span className="hidden md:inline">Cài đặt</span>
            </button>
          )}

          {/* Keep room exit available if authentication expires while the room is open. */}
          {roomId && (
            <button
              onClick={onLeaveRoom}
              title={isRoomOwner ? "Kết thúc và giải tán phòng cho mọi người" : "Rời phòng"}
              aria-label={isRoomOwner ? "Kết thúc phòng cho mọi người" : "Rời phòng"}
              className={`h-9 px-2 sm:px-3 rounded-xl transition text-[11px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                isRoomOwner
                  ? "text-rose-400 hover:text-white bg-rose-500/10 hover:bg-rose-500 border border-rose-500/30"
                  : "text-slate-400 hover:text-rose-400 hover:bg-slate-800 border border-slate-700/60"
              }`}
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isRoomOwner ? "Kết thúc phòng" : "Rời phòng"}</span>
            </button>
          )}

        </div>
      </div>
    </header>
  );
});

