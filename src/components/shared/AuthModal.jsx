import React, { useRef, useState } from "react";
import { X, User, LogIn, AlertCircle, AlertTriangle, PlusCircle } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useModalAccessibility } from "../../hooks/useModalAccessibility";

export const AuthModal = ({ isOpen, onClose, requiredGoogle = false, title = "Đăng nhập" }) => {
  const { loginWithGoogle, loginAsGuest, isConfigured } = useAuth();
  const [guestName, setGuestName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const dialogRef = useRef(null);
  useModalAccessibility(isOpen, onClose, dialogRef);

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    try {
      setLoading(true);
      setError("");
      await loginWithGoogle();
      onClose(true);
    } catch (err) {
      console.error(err);
      let msg = "Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại hoặc dùng tên khách.";
      if (err.code === "auth/unauthorized-domain") {
        msg = "Đăng nhập Google chưa được hỗ trợ tại địa chỉ này. Vui lòng dùng tên khách hoặc liên hệ hỗ trợ.";
      } else if (err.code === "auth/operation-not-allowed") {
        msg = "Đăng nhập Google tạm thời chưa khả dụng. Vui lòng dùng tên khách hoặc liên hệ hỗ trợ.";
      } else if (err.code === "auth/popup-closed-by-user") {
        msg = "Bạn đã đóng cửa sổ đăng nhập Google. Hãy thử lại khi sẵn sàng.";
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGuestLogin = async (e) => {
    e.preventDefault();
    if (!guestName.trim()) {
      setError("Vui lòng nhập tên hiển thị của bạn!");
      return;
    }
    try {
      setLoading(true);
      setError("");
      await loginAsGuest(guestName);
      onClose(false);
    } catch (err) {
      console.error(err);
      setError("Không thể đăng nhập bằng tên khách lúc này. Vui lòng kiểm tra kết nối rồi thử lại.");
    } finally {
      setLoading(false);
    }
  };

  const isCreatingRoom = title.toLowerCase().includes("tạo phòng");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" tabIndex={-1} className="modal-panel-enter bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between p-4 border-b border-slate-800 bg-slate-800/50 flex-shrink-0">
          <h3 id="auth-modal-title" className="font-bold text-white text-base">{title}</h3>
          <button
            type="button"
            onClick={() => onClose(false)}
            aria-label="Đóng cửa sổ đăng nhập"
            className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {error && (
            <div role="alert" className="p-3.5 bg-rose-500/10 border border-rose-500/20 text-rose-300 rounded-xl text-xs space-y-2">
              <div className="flex items-center gap-2 font-medium">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>

            </div>
          )}

          {!isConfigured && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-400" aria-hidden="true" />
              <span>Firebase chưa được cấu hình. Vui lòng bấm vào biểu tượng bánh răng ở góc trên để nhập thông tin Firebase.</span>
            </div>
          )}

          {/* Google Sign In */}
          <div>
            <button
              onClick={handleGoogleLogin}
              disabled={loading || !isConfigured}
              className="w-full flex items-center justify-center gap-3 bg-white hover:bg-slate-100 text-slate-800 font-semibold py-3 px-4 rounded-xl transition shadow-md disabled:opacity-50 active:scale-[0.98] text-sm"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
                />
              </svg>
              <span>Đăng nhập với Google</span>
            </button>
            <p className="text-center text-[11px] text-slate-400 mt-2">
              Đăng nhập Google giúp lưu quyền tạo phòng trên tài khoản của bạn.
            </p>
          </div>

          {!requiredGoogle && <>
          <div className="relative flex items-center justify-center pt-1">
            <hr className="w-full border-slate-800" />
            <span className="absolute bg-slate-900 px-3 text-xs text-slate-500 uppercase tracking-wider font-semibold">
              Hoặc
            </span>
          </div>

          {/* Guest Sign In (Works everywhere including phone LAN IP without domain whitelist) */}
          <form onSubmit={handleGuestLogin} className="space-y-3">
            <div>
              <label htmlFor="auth-guest-name" className="block text-xs font-semibold text-slate-300 mb-1.5">
                {isCreatingRoom ? "Tạo phòng nhanh bằng tên hiển thị (Không cần Google):" : "Tham gia nhanh bằng tên Khách:"}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-guest-name"
                  type="text"
                  placeholder="Nhập tên của bạn (VD: Tuấn Ca Sĩ)..."
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700/80 rounded-xl pl-10 pr-4 py-3 text-base text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || !isConfigured}
              className="ui-primary-button min-h-12 w-full flex items-center justify-center gap-2 font-semibold py-2.5 px-4 rounded-xl transition-colors disabled:cursor-not-allowed disabled:opacity-50 text-sm"
            >
              {isCreatingRoom ? (
                <>
                  <PlusCircle className="w-4 h-4" />
                  <span>Tạo phòng ngay với tên này</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Vào phòng với tên Khách</span>
                </>
              )}
            </button>
          </form>
          </>}
        </div>
      </div>
    </div>
  );
};
