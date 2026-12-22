import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Camera, Loader2, X } from "lucide-react";
import { useModalAccessibility } from "../../../hooks/useModalAccessibility";

export const QRScannerModal = ({ isOpen, onClose, onScan }) => {
  const dialogRef = useRef(null);
  const videoRef = useRef(null);
  const onScanRef = useRef(onScan);
  const [status, setStatus] = useState("Đang mở camera...");
  const [error, setError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  onScanRef.current = onScan;
  useModalAccessibility(isOpen, onClose, dialogRef);

  useEffect(() => {
    if (!isOpen) return undefined;

    let active = true;
    let lastScannedValue = "";
    let controls;
    let mediaStream;

    const startCamera = async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError("Cần mở ứng dụng bằng HTTPS và cho phép truy cập camera để quét mã.");
        return;
      }

      try {
        // Request camera access before loading the decoder so mobile browsers can
        // associate the permission prompt with the user's tap on the scan button.
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } }
        });
        if (!active) {
          mediaStream.getTracks().forEach((track) => track.stop());
          return;
        }

        const { BrowserQRCodeReader } = await import("@zxing/browser");
        if (!active) {
          mediaStream.getTracks().forEach((track) => track.stop());
          return;
        }
        const reader = new BrowserQRCodeReader();
        controls = await reader.decodeFromStream(
          mediaStream,
          videoRef.current,
          (result) => {
            if (!active || !result) return;
            const value = result.getText();
            if (!value || value === lastScannedValue) return;

            lastScannedValue = value;
            try {
              if (onScanRef.current(value) !== false) {
                active = false;
                controls?.stop();
              } else {
                setStatus("Mã QR không phải mã phòng Karaoke. Hướng camera vào mã khác.");
              }
            } catch (scanError) {
              console.error("Could not handle the scanned QR code:", scanError);
              active = false;
              controls?.stop();
              setError("Không thể xử lý mã QR này. Hãy thử quét lại.");
            }
          }
        );
        if (!active) {
          controls.stop();
          return;
        }
        setStatus("Hướng camera vào mã QR của phòng.");
      } catch (cameraError) {
        mediaStream?.getTracks().forEach((track) => track.stop());
        if (!active) return;
        console.warn("Could not start QR scanner:", cameraError);
        controls?.stop();
        const cameraErrors = {
          NotAllowedError: "Bạn chưa cấp quyền camera. Hãy cho phép camera trong cài đặt trình duyệt rồi thử lại.",
          NotFoundError: "Không tìm thấy camera trên thiết bị này.",
          NotReadableError: "Camera đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi thử lại.",
          OverconstrainedError: "Không tìm được camera phù hợp trên thiết bị này. Hãy thử lại."
        };
        setError(cameraErrors[cameraError.name] || "Không thể mở camera. Hãy kiểm tra thiết bị và thử lại.");
      }
    };

    startCamera();

    return () => {
      active = false;
      controls?.stop();
      mediaStream?.getTracks().forEach((track) => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [isOpen, retryCount]);

  useEffect(() => {
    if (!isOpen) {
      setStatus("Đang mở camera...");
      setError("");
    }
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-scanner-title"
        tabIndex={-1}
        className="relative w-full max-w-md overflow-hidden rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng trình quét QR"
          className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 pr-10">
          <h2 id="qr-scanner-title" className="text-lg font-bold text-white">Quét mã QR vào phòng</h2>
          <p className="mt-1 text-xs text-slate-400">Cho phép camera rồi hướng camera vào mã QR phòng hát.</p>
        </div>

        <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-slate-700 bg-slate-950">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Hình ảnh camera để quét mã QR"
            className="h-full w-full object-cover"
          />
          {!error && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-52 w-52 max-h-[75%] max-w-[75%] rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_999px_rgba(2,6,23,0.35)]" />
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <Camera className="h-9 w-9 text-slate-500" />
              <p className="text-sm text-slate-300">{error}</p>
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setRetryCount((count) => count + 1);
                }}
                className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700"
              >
                Thử mở lại camera
              </button>
            </div>
          )}
        </div>

        <div aria-live="polite" className="mt-4 flex min-h-10 items-center justify-center gap-2 text-center text-xs text-slate-400">
          {error
            ? <AlertCircle className="h-4 w-4 flex-shrink-0 text-amber-400" />
            : status.startsWith("Đang")
              ? <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin text-emerald-300" />
              : <Camera className="h-4 w-4 flex-shrink-0 text-emerald-300" />}
          <span>{error ? "Bạn vẫn có thể đóng cửa sổ và nhập mã phòng." : status}</span>
        </div>
      </div>
    </div>
  );
};
