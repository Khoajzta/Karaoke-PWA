import React, { useEffect, useRef } from "react";
import { ArrowRight, LoaderCircle, Music2, X } from "lucide-react";
import { useModalAccessibility } from "../../../hooks/useModalAccessibility";

export const GuestNameDialog = ({
  isOpen,
  ownerName,
  loadingOwner,
  loading,
  error,
  value,
  onChange,
  onSubmit,
  onClose
}) => {
  const dialogRef = useRef(null);
  const nameInputRef = useRef(null);

  useModalAccessibility(isOpen, onClose, dialogRef);

  useEffect(() => {
    if (!isOpen) return undefined;
    nameInputRef.current?.focus();
    const frame = requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm animate-fade-in">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guest-name-dialog-title"
        className="modal-panel-enter relative w-full max-w-sm rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng hộp thoại"
          className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-5 pr-8">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-300/20 bg-indigo-500/10 text-indigo-200">
            <Music2 className="h-5 w-5" />
          </div>
          <h2 id="guest-name-dialog-title" className="text-xl font-bold text-white">
            Cùng hát với mọi người
          </h2>
          <p className="mt-1 text-sm text-slate-400">Nhập tên để mọi người biết bạn là ai.</p>
        </div>

        <div className="mb-4 rounded-xl border border-slate-700 bg-slate-950/70 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Chủ phòng</p>
          <p className="mt-1 flex min-h-5 items-center gap-2 text-sm font-semibold text-slate-100">
            {loadingOwner ? (
              <>
                <LoaderCircle className="h-4 w-4 animate-spin text-emerald-300" />
                Đang tìm chủ phòng...
              </>
            ) : ownerName || "Chủ phòng"}
          </p>
        </div>

        <form onSubmit={onSubmit} className="space-y-4">
          <div>
            <label htmlFor="qr-guest-name" className="mb-1.5 block text-xs font-medium text-slate-300">
              Tên hiển thị của bạn
            </label>
            <input
              ref={nameInputRef}
              id="qr-guest-name"
              type="text"
              maxLength={32}
              autoFocus
              autoComplete="name"
              placeholder="Nhập tên của bạn"
              value={value}
              onChange={onChange}
              disabled={loading}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-center text-base text-white placeholder:text-slate-600 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
            />
          </div>

          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}

          <button
            type="submit"
            disabled={loading || loadingOwner || !value.trim()}
            className="ui-primary-button min-h-12 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{loading ? "Đang vào phòng..." : "Vào phòng"}</span>
            {loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="w-full rounded-xl px-4 py-2 text-sm font-medium text-slate-400 transition hover:text-white disabled:opacity-50"
          >
            Để sau
          </button>
        </form>
      </div>
    </div>
  );
};
