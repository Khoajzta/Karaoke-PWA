import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Settings,
  X,
  Search,
  Mic2,
  UserPlus,
  Link2,
  PlayCircle,
  QrCode,
  VolumeX,
  Maximize2,
  ListMusic,
  RotateCcw,
  Check
} from "lucide-react";
import { useModalAccessibility } from "../../../hooks/useModalAccessibility";
import { MAX_MEMBER_QUEUE_LIMIT } from "../../../utils/roomQueue";

const SettingSwitchRow = ({
  id,
  icon: Icon,
  iconTone = "text-emerald-300 bg-emerald-500/10 border-emerald-400/20",
  title,
  description,
  checked,
  disabled = false,
  onChange
}) => (
  <div className="flex items-start justify-between gap-3 rounded-2xl border border-white/5 bg-slate-950/60 p-3.5 transition-colors hover:border-white/10">
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <div className={`mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border ${iconTone}`}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <label
          htmlFor={id}
          className={`block text-sm font-semibold text-white ${disabled ? "opacity-60" : "cursor-pointer"}`}
        >
          {title}
        </label>
        <p className="mt-0.5 text-xs leading-5 text-slate-400">
          {description}
        </p>
      </div>
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={title}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={`relative mt-1 flex h-7 w-12 flex-shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? "border-emerald-400/60 bg-emerald-500"
          : "border-slate-700 bg-slate-800"
      }`}
    >
      <span
        className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  </div>
);

export const HostSettingsModal = ({
  isOpen,
  roomId,
  roomSettings,
  playback,
  queueLimit = 1,
  onClose,
  onUpdateSetting,
  onResetSettings,
  onQueueLimitChange,
  onToggleFullscreenQR,
  onToggleMemberMute,
  onToggleMemberFullscreen
}) => {
  const dialogRef = useRef(null);
  const [busyKey, setBusyKey] = useState(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const savedTimerRef = useRef(null);

  useModalAccessibility(isOpen, onClose, dialogRef);

  if (!isOpen) return null;

  const markSaved = () => {
    setSavedNotice(true);
    clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setSavedNotice(false), 1800);
  };

  const runAction = async (key, fn) => {
    if (!fn || busyKey) return;
    setBusyKey(key);
    try {
      await fn();
      markSaved();
    } finally {
      setBusyKey(null);
    }
  };

  const isFullscreenQRShown = playback?.showFullscreenQR !== false;
  const isMemberMuted = Boolean(playback?.memberMuted);
  const isMemberFullscreen = Boolean(playback?.memberFullscreen);

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm animate-fade-in sm:items-center sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="host-settings-title"
        className="modal-panel-enter flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-slate-700/80 bg-slate-900 shadow-2xl sm:max-h-[86dvh] sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex flex-shrink-0 items-center justify-between gap-3 border-b border-slate-800 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/10 text-emerald-300">
              <Settings className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id="host-settings-title" className="truncate text-base font-bold text-white sm:text-lg">
                  Cài đặt phòng (Host)
                </h2>
                {roomId && (
                  <span className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                    #{roomId}
                  </span>
                )}
              </div>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-400">
                {savedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-300">Đã lưu thay đổi</span>
                  </>
                ) : (
                  <span>Thay đổi được đồng bộ ngay cho toàn bộ phòng</span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt phòng"
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {/* Section 1: Search & Adding Songs */}
          <section className="space-y-2.5">
            <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-400">
              Tìm kiếm & thêm bài
            </h3>

            <SettingSwitchRow
              id="setting-allow-non-karaoke"
              icon={Search}
              title="Cho phép tìm bài không karaoke"
              description="Cho phép host và khách tìm nhạc thường (không kèm từ khóa karaoke) và xem danh sách nhạc thường yêu thích."
              checked={roomSettings?.allowNonKaraokeSearch}
              disabled={busyKey === "allowNonKaraokeSearch"}
              onChange={(nextValue) =>
                runAction("allowNonKaraokeSearch", () => onUpdateSetting?.("allowNonKaraokeSearch", nextValue))
              }
            />

            <SettingSwitchRow
              id="setting-allow-host-singer-name"
              icon={Mic2}
              title="Cho phép host nhập tên ca sĩ"
              description="Khi host bấm thêm bài, mở hộp thoại nhập tên ca sĩ. Nếu tắt, bài sẽ tự gán tên host."
              checked={roomSettings?.allowHostSingerNameInput}
              disabled={busyKey === "allowHostSingerNameInput"}
              onChange={(nextValue) =>
                runAction("allowHostSingerNameInput", () => onUpdateSetting?.("allowHostSingerNameInput", nextValue))
              }
            />

            <SettingSwitchRow
              id="setting-allow-guest-add"
              icon={UserPlus}
              iconTone="text-indigo-200 bg-indigo-500/10 border-indigo-400/20"
              title="Cho phép khách thêm bài hát"
              description="Tắt để tạm khóa thành viên thêm bài vào danh sách chờ. Host vẫn thêm và phát nhạc bình thường."
              checked={roomSettings?.allowGuestAddSongs}
              disabled={busyKey === "allowGuestAddSongs"}
              onChange={(nextValue) =>
                runAction("allowGuestAddSongs", () => onUpdateSetting?.("allowGuestAddSongs", nextValue))
              }
            />

            <SettingSwitchRow
              id="setting-allow-guest-url"
              icon={Link2}
              iconTone="text-indigo-200 bg-indigo-500/10 border-indigo-400/20"
              title="Cho phép khách dán link YouTube"
              description="Hiển thị tab Dán link cho thành viên để thêm video trực tiếp từ đường dẫn YouTube."
              checked={roomSettings?.allowGuestUrlPaste}
              disabled={busyKey === "allowGuestUrlPaste"}
              onChange={(nextValue) =>
                runAction("allowGuestUrlPaste", () => onUpdateSetting?.("allowGuestUrlPaste", nextValue))
              }
            />
          </section>

          {/* Section 2: Queue & Playback */}
          <section className="space-y-2.5">
            <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-400">
              Hàng chờ & phát nhạc
            </h3>

            <SettingSwitchRow
              id="setting-autoplay-first"
              icon={PlayCircle}
              title="Tự động phát bài đầu tiên"
              description="Tự phát ngay khi có bài được thêm vào hàng chờ lúc phòng đang nghỉ."
              checked={roomSettings?.autoPlayFirstSong}
              disabled={busyKey === "autoPlayFirstSong"}
              onChange={(nextValue) =>
                runAction("autoPlayFirstSong", () => onUpdateSetting?.("autoPlayFirstSong", nextValue))
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/5 bg-slate-950/60 p-3.5">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-500/10 text-emerald-300">
                  <ListMusic className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white">Giới hạn bài chờ mỗi người</p>
                  <p className="mt-0.5 text-xs text-slate-400">Số bài tối đa một thành viên được xếp hàng cùng lúc.</p>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => runAction("queueLimit", () => onQueueLimitChange?.(queueLimit - 1))}
                  disabled={queueLimit <= 1 || busyKey === "queueLimit"}
                  aria-label="Giảm giới hạn bài chờ mỗi người"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-base font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  −
                </button>
                <span className="min-w-[4.5rem] text-center text-xs font-bold text-emerald-300">
                  {queueLimit} bài
                </span>
                <button
                  type="button"
                  onClick={() => runAction("queueLimit", () => onQueueLimitChange?.(queueLimit + 1))}
                  disabled={queueLimit >= MAX_MEMBER_QUEUE_LIMIT || busyKey === "queueLimit"}
                  aria-label="Tăng giới hạn bài chờ mỗi người"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-base font-bold text-slate-200 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>
          </section>

          {/* Section 3: Screen & Member Devices */}
          <section className="space-y-2.5">
            <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-400">
              Màn hình & thiết bị thành viên
            </h3>

            <SettingSwitchRow
              id="setting-show-fullscreen-qr"
              icon={QrCode}
              iconTone="text-amber-300 bg-amber-500/10 border-amber-400/20"
              title="Hiện mã QR khi toàn màn hình"
              description="Hiển thị mã QR mời vào phòng ở góc trái màn hình khi đang mở toàn màn hình."
              checked={isFullscreenQRShown}
              disabled={busyKey === "showFullscreenQR"}
              onChange={() => runAction("showFullscreenQR", onToggleFullscreenQR)}
            />

            <SettingSwitchRow
              id="setting-member-muted"
              icon={VolumeX}
              iconTone="text-amber-300 bg-amber-500/10 border-amber-400/20"
              title="Tắt tiếng thiết bị thành viên"
              description="Tắt âm thanh từ xa trên tất cả điện thoại thành viên đang xem."
              checked={isMemberMuted}
              disabled={busyKey === "memberMuted"}
              onChange={() => runAction("memberMuted", onToggleMemberMute)}
            />

            <SettingSwitchRow
              id="setting-member-fullscreen"
              icon={Maximize2}
              iconTone="text-indigo-200 bg-indigo-500/10 border-indigo-400/20"
              title="Phóng to thiết bị thành viên"
              description="Yêu cầu tất cả thiết bị thành viên chuyển sang chế độ xem toàn màn hình."
              checked={isMemberFullscreen}
              disabled={busyKey === "memberFullscreen"}
              onChange={() => runAction("memberFullscreen", onToggleMemberFullscreen)}
            />
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-shrink-0 items-center justify-between gap-3 border-t border-slate-800 bg-slate-950/60 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => runAction("reset", onResetSettings)}
            disabled={busyKey === "reset"}
            className="flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:bg-slate-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Mặc định</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ui-primary-button min-h-10 rounded-xl px-5 py-2 text-xs font-bold transition sm:text-sm"
          >
            Xong
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
