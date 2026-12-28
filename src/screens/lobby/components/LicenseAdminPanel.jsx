import React, { useEffect, useMemo, useState } from "react";
import { Check, Clipboard, KeyRound, Loader2, Music2, RotateCcw, ShieldAlert, Trash2, X } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLicense } from "../../../context/LicenseContext";
import { onValue, ref, rtdb, runTransaction, serverTimestamp, set, update } from "../../../firebase/database";
import { hashLicenseKey, LICENSE_PLANS, normalizeLicenseKey } from "../../../utils/license";
import { SavedSongsAdminView } from "./SavedSongsAdminView";

const LICENSE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_BATCH_SIZE = 50;

const generateLicenseCode = () => {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  const characters = Array.from(bytes, (byte) => LICENSE_ALPHABET[byte % LICENSE_ALPHABET.length]).join("");
  return characters.match(/.{1,5}/g).join("-");
};

const getLicenseStatus = (record, now) => {
  if (record.revokedAt) return "Đã thu hồi";
  if (!record.uid) return "Chưa kích hoạt";
  if (Number(record.expiresAt) <= now) return "Đã hết hạn";
  return "Đang hoạt động";
};

const getManagementErrorMessage = (error, action) => {
  const message = String(error?.message || "").toLowerCase();
  if (message.includes("permission_denied") || message.includes("permission denied")) {
    return `Firebase từ chối ${action}. Hãy cập nhật database.rules.json và kiểm tra tài khoản có quyền admin.`;
  }
  return `Không thể ${action}. Hãy kiểm tra kết nối và thử lại.`;
};

export const LicenseAdminPanel = ({ open, onClose }) => {
  const { user } = useAuth();
  const { isLicenseAdmin } = useLicense();
  const [records, setRecords] = useState({});
  const [loading, setLoading] = useState(true);
  const [months, setMonths] = useState(1);
  const [count, setCount] = useState(1);
  const [generating, setGenerating] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState([]);
  const [trialCode, setTrialCode] = useState("");
  const [createdTrialCode, setCreatedTrialCode] = useState("");
  const [creatingTrialCode, setCreatingTrialCode] = useState(false);
  const [copiedTrialCode, setCopiedTrialCode] = useState(false);
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState("");
  const [copied, setCopied] = useState(false);
  const [processingKeyHash, setProcessingKeyHash] = useState("");
  const [activeAdminTab, setActiveAdminTab] = useState("licenses");

  useEffect(() => {
    if (!open || !isLicenseAdmin || !rtdb) return undefined;
    setLoading(true);
    return onValue(ref(rtdb, "licenseKeys"), (snapshot) => {
      setRecords(snapshot.val() || {});
      setLoading(false);
    }, (error) => {
      console.error("Không thể tải danh sách license:", error);
      setFeedback("Không thể tải danh sách license. Hãy kiểm tra kết nối và thử lại.");
      setLoading(false);
    });
  }, [open, isLicenseAdmin]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return Object.entries(records)
      .map(([keyHash, record]) => ({ keyHash, ...record }))
      .filter((record) => !query || String(record.uid || "").toLowerCase().includes(query))
      .sort((a, b) => Number(b.redeemedAt || 0) - Number(a.redeemedAt || 0));
  }, [records, search]);

  if (!open || !isLicenseAdmin) return null;

  const handleGenerate = async (event) => {
    event.preventDefault();
    const requestedCount = Number(count);
    if (!LICENSE_PLANS.includes(Number(months)) || !Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > MAX_BATCH_SIZE) {
      setFeedback(`Mỗi lần tạo từ 1 đến ${MAX_BATCH_SIZE} key.`);
      return;
    }

    setGenerating(true);
    setFeedback("");
    setGeneratedCodes([]);
    const created = [];
    try {
      while (created.length < requestedCount) {
        const code = generateLicenseCode();
        const keyHash = await hashLicenseKey(code);
        if (records[keyHash] || created.some((item) => item.keyHash === keyHash)) continue;

        const result = await runTransaction(ref(rtdb, `licenseKeys/${keyHash}`), (current) => {
          if (current != null) return;
          return { months: Number(months) };
        });
        if (result.committed) created.push({ code, keyHash, months: Number(months) });
      }

      setGeneratedCodes(created);
      setFeedback(`Đã tạo ${created.length} license key. Hãy sao chép và lưu key gốc trước khi đóng trang.`);
    } catch (error) {
      console.error("Không thể tạo license key:", error);
      setGeneratedCodes(created);
      setFeedback(created.length
        ? `Đã tạo được ${created.length}/${requestedCount} key trước khi gặp lỗi. Hãy lưu các key đang hiển thị.`
        : "Không thể tạo license key. Hãy kiểm tra kết nối và quyền quản trị rồi thử lại.");
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateTrialCode = async (event) => {
    event.preventDefault();
    const code = normalizeLicenseKey(trialCode);
    if (code.length < 8 || code.length > 32) {
      setFeedback("Mã dùng thử cần có từ 8 đến 32 ký tự chữ hoặc số.");
      return;
    }

    setCreatingTrialCode(true);
    setFeedback("");
    setCreatedTrialCode("");
    try {
      const keyHash = await hashLicenseKey(code);
      const result = await runTransaction(ref(rtdb, `licenseKeys/${keyHash}`), (current) => {
        if (current != null) return;
        return { months: 0, durationDays: 1 };
      });
      if (!result.committed) {
        setFeedback("Mã này đã tồn tại. Hãy chọn một mã khác.");
        return;
      }

      setCreatedTrialCode(code);
      setTrialCode("");
      setFeedback("Đã tạo mã dùng thử 1 ngày. Hãy sao chép và gửi mã cho người dùng.");
    } catch (error) {
      console.error("Không thể tạo mã dùng thử:", error);
      setFeedback("Không thể tạo mã dùng thử. Hãy kiểm tra kết nối và quyền quản trị rồi thử lại.");
    } finally {
      setCreatingTrialCode(false);
    }
  };

  const handleCopyTrialCode = async () => {
    if (!createdTrialCode) return;
    try {
      await navigator.clipboard.writeText(createdTrialCode);
      setCopiedTrialCode(true);
      window.setTimeout(() => setCopiedTrialCode(false), 1800);
    } catch (error) {
      setFeedback("Không thể sao chép mã. Hãy sao chép thủ công rồi lưu lại.");
    }
  };

  const handleCopy = async () => {
    if (generatedCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.map(({ code }) => code).join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch (error) {
      setFeedback("Không thể sao chép key. Hãy thử lại hoặc sao chép thủ công.");
    }
  };

  const handleRevoke = async (record) => {
    const description = record.uid ? `license đang gắn với tài khoản ${record.uid}` : "license chưa kích hoạt";
    if (!window.confirm(`Thu hồi ${description}? Key này sẽ không thể kích hoạt hoặc dùng để tạo phòng.`)) return;
    setProcessingKeyHash(record.keyHash);
    try {
      await set(ref(rtdb, `licenseKeys/${record.keyHash}/revokedAt`), serverTimestamp());
      setFeedback("Đã thu hồi license key.");
    } catch (error) {
      console.error("Không thể thu hồi license:", error);
      setFeedback(getManagementErrorMessage(error, "thu hồi license key"));
    } finally {
      setProcessingKeyHash("");
    }
  };

  const handleRestore = async (record) => {
    if (!window.confirm("Khôi phục license key này? Nếu tài khoản còn hạn, key sẽ lại dùng được để tạo phòng.")) return;
    setProcessingKeyHash(record.keyHash);
    try {
      await set(ref(rtdb, `licenseKeys/${record.keyHash}/revokedAt`), null);
      setFeedback("Đã khôi phục license key.");
    } catch (error) {
      console.error("Không thể khôi phục license:", error);
      setFeedback(getManagementErrorMessage(error, "khôi phục license key"));
    } finally {
      setProcessingKeyHash("");
    }
  };

  const handleDelete = async (record) => {
    const description = record.uid ? `license của tài khoản ${record.uid}` : "mã license chưa kích hoạt";
    if (!window.confirm(`Xóa vĩnh viễn ${description}? Không thể khôi phục mã này.`)) return;

    setProcessingKeyHash(record.keyHash);
    try {
      const updates = { [`licenseKeys/${record.keyHash}`]: null };
      if (record.uid) updates[`userLicenses/${record.uid}/${record.keyHash}`] = null;
      await update(ref(rtdb), updates);
      setFeedback("Đã xóa license và liên kết khỏi tài khoản.");
    } catch (error) {
      console.error("Không thể xóa license:", error);
      setFeedback(getManagementErrorMessage(error, "xóa license"));
    } finally {
      setProcessingKeyHash("");
    }
  };

  const now = Date.now();

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-hidden bg-slate-950/90 p-2 backdrop-blur-sm sm:p-3 md:p-4" role="dialog" aria-modal="true" aria-labelledby="license-admin-title">
      <div className="flex h-[calc(100dvh-1rem)] w-full max-w-[1800px] flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl sm:h-[calc(100dvh-1.5rem)] sm:rounded-3xl md:h-[calc(100dvh-2rem)]">
        <div className="flex flex-shrink-0 items-start justify-between gap-4 border-b border-slate-800 px-4 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2 text-amber-300">
              <KeyRound className="h-5 w-5" />
              <h2 id="license-admin-title" className="text-lg font-bold text-white">{activeAdminTab === "licenses" ? "Quản lý license" : "Bài hát đã lưu"}</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">Admin: {user?.email || user?.uid}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng quản lý license" className="rounded-xl border border-slate-700 p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div role="tablist" aria-label="Khu vực quản trị" className="tab-frame mx-4 mb-2 flex flex-shrink-0 gap-2 rounded-xl border border-white/10 bg-slate-950/50 p-1 sm:mx-6">
          <button
            type="button"
            role="tab"
            id="admin-licenses-tab"
            aria-controls="admin-licenses-panel"
            aria-selected={activeAdminTab === "licenses"}
            onClick={() => setActiveAdminTab("licenses")}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${activeAdminTab === "licenses" ? "bg-amber-400/10 text-amber-200" : "text-slate-400 hover:bg-slate-800 hover:text-white"}`}
          >
            License
          </button>
          <button
            type="button"
            role="tab"
            id="admin-saved-songs-tab"
            aria-controls="admin-saved-songs-panel"
            aria-selected={activeAdminTab === "songs"}
            onClick={() => setActiveAdminTab("songs")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${activeAdminTab === "songs" ? "bg-emerald-400/10 text-emerald-200" : "text-slate-400 hover:bg-slate-800 hover:text-white"}`}
          >
            <Music2 className="h-3.5 w-3.5" /> Bài hát đã lưu
          </button>
        </div>

        {activeAdminTab === "songs" ? <SavedSongsAdminView /> : (
        <div role="tabpanel" id="admin-licenses-panel" aria-labelledby="admin-licenses-tab" className="grid min-h-0 flex-1 grid-cols-1 gap-5 overflow-y-auto p-4 sm:p-6 lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.2fr)] lg:overflow-hidden xl:grid-cols-[minmax(340px,0.8fr)_minmax(0,1.5fr)]">
          <section className="space-y-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
            <div>
              <h3 className="text-sm font-bold text-white">Tạo license key</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">Key gốc chỉ xuất hiện sau khi tạo. Sao chép và lưu lại; hệ thống chỉ lưu bản băm.</p>
            </div>
            <form onSubmit={handleGenerate} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
              <label className="block text-xs font-medium text-slate-300">
                Gói thời hạn
                <select value={months} onChange={(event) => setMonths(Number(event.target.value))} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none">
                  {LICENSE_PLANS.map((plan) => <option key={plan} value={plan}>{plan} tháng</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-300">
                Số lượng (tối đa {MAX_BATCH_SIZE})
              <input type="number" min="1" max={MAX_BATCH_SIZE} value={count} onChange={(event) => setCount(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-emerald-400 focus:outline-none" />
              </label>
              <button type="submit" disabled={generating} className="ui-primary-button min-h-11 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60">
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                {generating ? "Đang tạo..." : "Tạo key"}
              </button>
            </form>

            <div className="space-y-3 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
              <div>
                <h3 className="text-sm font-bold text-white">Tạo mã dùng thử 1 ngày</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">Admin tự đặt mã. Mã chỉ dùng được một lần và chỉ hiển thị sau khi tạo.</p>
              </div>
              <form onSubmit={handleCreateTrialCode} className="space-y-3">
                <label className="block text-xs font-medium text-slate-300">
                  Mã do admin đặt (8–32 ký tự)
                  <input
                    type="text"
                    value={trialCode}
                    onChange={(event) => setTrialCode(event.target.value.toUpperCase())}
                    placeholder="VD: HATTHU2026"
                    autoComplete="off"
                    maxLength={40}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 font-mono text-sm tracking-wider text-white placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </label>
                <button type="submit" disabled={creatingTrialCode || !trialCode.trim()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2.5 text-sm font-semibold text-emerald-100 transition-colors hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-60">
                  {creatingTrialCode ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  {creatingTrialCode ? "Đang tạo mã..." : "Tạo mã dùng thử"}
                </button>
              </form>
              {createdTrialCode && (
                <div className="rounded-xl border border-emerald-500/20 bg-slate-950 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[10px] font-semibold text-emerald-200">Mã mới · 1 ngày dùng thử · chỉ hiển thị lần này</p>
                    <button type="button" onClick={handleCopyTrialCode} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-500/30 px-2 py-1 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-500/10">
                      {copiedTrialCode ? <Check className="h-3 w-3" /> : <Clipboard className="h-3 w-3" />}
                      {copiedTrialCode ? "Đã sao chép" : "Sao chép"}
                    </button>
                  </div>
                  <p className="mt-2 break-all font-mono text-sm tracking-wider text-white">{createdTrialCode}</p>
                </div>
              )}
            </div>

            {generatedCodes.length > 0 && (
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-amber-200">Key mới · {generatedCodes[0]?.months} tháng · chỉ hiển thị lần này</p>
                  <button type="button" onClick={handleCopy} className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 px-2 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/10">
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Clipboard className="h-3.5 w-3.5" />}
                    {copied ? "Đã sao chép" : "Sao chép"}
                  </button>
                </div>
                <div className="max-h-52 space-y-1 overflow-auto rounded-xl bg-slate-950 p-2 font-mono text-[11px] text-slate-200">
                  {generatedCodes.map((item) => <div key={item.keyHash}>{item.code}</div>)}
                </div>
              </div>
            )}

            {feedback && <p className="text-xs leading-relaxed text-slate-300" role="status">{feedback}</p>}
          </section>

          <section className="flex min-w-0 flex-col lg:min-h-0">
            <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <h3 className="text-sm font-bold text-white">Danh sách key</h3>
                <p className="mt-1 text-xs text-slate-400">{loading ? "Đang tải..." : `${rows.length} license`}</p>
              </div>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo UID" aria-label="Tìm license theo UID" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none sm:max-w-72" />
            </div>

            <div className="max-h-[55dvh] overflow-auto rounded-2xl border border-slate-800 lg:min-h-0 lg:max-h-none lg:flex-1">
              <table className="w-full min-w-[760px] table-fixed border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-950 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="w-[18%] px-3 py-2.5 font-semibold">Gói / trạng thái</th>
                    <th className="w-[22%] px-3 py-2.5 font-semibold">Tên tài khoản</th>
                    <th className="w-[42%] min-w-[320px] px-3 py-2.5 font-semibold">UID / hết hạn</th>
                    <th className="w-[18%] px-3 py-2.5 text-right font-semibold">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {!loading && rows.length === 0 && (
                    <tr><td colSpan="4" className="px-3 py-8 text-center text-slate-500">Chưa có license key.</td></tr>
                  )}
                  {rows.map((record) => {
                    const status = getLicenseStatus(record, now);
                    const revoked = Boolean(record.revokedAt);
                    return (
                      <tr key={record.keyHash} className="align-top text-slate-300">
                        <td className="w-[18%] px-3 py-3">
                          <div className="font-semibold text-white">{Number(record.durationDays) === 1 ? "1 ngày dùng thử" : `${record.months} tháng`}</div>
                          <div className={`mt-1 ${revoked ? "text-rose-300" : status === "Đang hoạt động" ? "text-emerald-300" : "text-slate-400"}`}>{status}</div>
                        </td>
                        <td className="w-[22%] px-3 py-3 font-medium text-slate-200">
                          <div className="truncate" title={record.displayName || (record.uid ? "Tên sẽ đồng bộ khi người dùng đăng nhập lại" : "Chưa kích hoạt")}>
                            {record.displayName || (record.uid ? "Chưa đồng bộ tên" : "—")}
                          </div>
                        </td>
                        <td className="w-[42%] min-w-[320px] break-all px-3 py-3 text-xs text-slate-300">
                          <div className="font-mono">{record.uid || "—"}</div>
                          {record.expiresAt && <div className="mt-1">{new Date(record.expiresAt).toLocaleDateString("vi-VN")}</div>}
                        </td>
                        <td className="w-[18%] px-3 py-3 text-right">
                          <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                            {revoked ? (
                              <button type="button" onClick={() => handleRestore(record)} disabled={processingKeyHash === record.keyHash} title="Khôi phục key" aria-label="Khôi phục key" className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-lg border border-emerald-500/30 px-1.5 py-1.5 text-[9px] font-semibold text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50">
                                <RotateCcw className="h-3 w-3" /> Khôi phục
                              </button>
                            ) : (
                              <button type="button" onClick={() => handleRevoke(record)} disabled={processingKeyHash === record.keyHash} title="Thu hồi key" aria-label="Thu hồi key" className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-lg border border-amber-500/30 px-1.5 py-1.5 text-[9px] font-semibold text-amber-300 hover:bg-amber-500/10 disabled:opacity-50">
                                <ShieldAlert className="h-3 w-3" /> Thu hồi
                              </button>
                            )}
                            <button type="button" onClick={() => handleDelete(record)} disabled={processingKeyHash === record.keyHash} title="Xóa license vĩnh viễn" aria-label="Xóa license vĩnh viễn" className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-lg border border-rose-500/30 px-1.5 py-1.5 text-[9px] font-semibold text-rose-300 hover:bg-rose-500/10 disabled:opacity-50">
                              <Trash2 className="h-3 w-3" /> Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-[10px] leading-relaxed text-slate-400">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <p>Thu hồi key đang hoạt động sẽ chặn tạo phòng mới ngay; xóa sẽ gỡ hẳn key và liên kết khỏi tài khoản. Phòng đã mở vẫn chạy đến khi đóng. Key gốc không thể xem lại sau khi rời màn hình tạo.</p>
            </div>
          </section>
        </div>
        )}
      </div>
    </div>
  );
};
