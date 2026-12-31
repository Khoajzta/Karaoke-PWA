import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Mic2, Plus, X } from "lucide-react";
import { useModalAccessibility } from "../../../hooks/useModalAccessibility";

export const SingerNameDialog = ({
  isOpen,
  song,
  defaultName = "Host",
  value,
  onChange,
  onSubmit,
  onClose
}) => {
  const dialogRef = useRef(null);
  const inputRef = useRef(null);

  useModalAccessibility(isOpen, onClose, dialogRef);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
    }
  }, [isOpen]);

  if (!isOpen || !song) return null;

  const trimmedDefault = defaultName.trim() || "Host";

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="singer-name-dialog-title"
        className="modal-panel-enter relative w-full max-w-sm rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl sm:p-6"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng hộp thoại"
          className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 pr-8">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-400/25 bg-emerald-500/10 text-emerald-300">
            <Mic2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 id="singer-name-dialog-title" className="text-lg font-bold text-white">
            Thêm bài hát karaoke
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Nhập tên ca sĩ hoặc bỏ trống để dùng tên chủ phòng ({trimmedDefault}).
          </p>
        </div>

        <div className="mb-4 flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-2.5">
          {song.thumbnail && (
            <img
              src={song.thumbnail}
              alt={song.title}
              className="h-11 w-16 flex-shrink-0 rounded-lg border border-slate-800 bg-slate-900 object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-xs font-semibold leading-5 text-white" title={song.title}>
              {song.title}
            </h3>
          </div>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label htmlFor="host-singer-name-input" className="mb-1.5 block text-xs font-medium text-slate-300">
              Tên ca sĩ (tùy chọn)
            </label>
            <input
              ref={inputRef}
              id="host-singer-name-input"
              type="text"
              maxLength={40}
              autoFocus
              autoComplete="off"
              placeholder={`Để trống để lấy "${trimmedDefault}"`}
              value={value}
              onChange={(e) => onChange(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-base text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:bg-slate-700"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="ui-primary-button flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-bold transition"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Thêm vào danh sách</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
