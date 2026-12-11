import React, { useEffect, useMemo, useState } from "react";
import { Check, Clipboard, KeyRound, Loader2, RotateCcw, ShieldAlert, Trash2, X } from "lucide-react";
import { useAuth } from "../../../context/AuthContext";
import { useLicense } from "../../../context/LicenseContext";
import { onValue, ref, rtdb, runTransaction, serverTimestamp, set } from "../../../firebase";
import { hashLicenseKey, LICENSE_PLANS } from "../../../utils/license";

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

export const LicenseAdminPanel = ({ open, onClose }) => {
  const { user } = useAuth();
  const { isLicenseAdmin } = useLicense();
  const [records, setRecords] = useState({});
  const [loading, setLoading] = useState(true);
  const [months, setMonths] = useState(1);
  const [count, setCount] = useState(1);
  const [generating, setGenerating] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState([]);
  const [search, setSearch] = useState("");
  const [exactKeyHash, setExactKeyHash] = useState("");
  const [feedback, setFeedback] = useState("");
  const [copied, setCopied] = useState(false);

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

  useEffect(() => {
    const isFormattedKey = /^(?:[A-Z0-9]{5}-){3}[A-Z0-9]{5}$/i.test(search.trim());
    if (!isFormattedKey) {
      setExactKeyHash("");
      return undefined;
    }

    let cancelled = false;
    hashLicenseKey(search).then((hash) => {
      if (!cancelled) setExactKeyHash(hash);
    }).catch(() => {
      if (!cancelled) setExactKeyHash("");
    });
    return () => { cancelled = true; };
  }, [search]);

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return Object.entries(records)
      .map(([keyHash, record]) => ({ keyHash, ...record }))
      .filter((record) => exactKeyHash
        ? record.keyHash === exactKeyHash
        : !query ||
        record.keyHash.toLowerCase().includes(query) ||
        String(record.uid || "").toLowerCase().includes(query))
      .sort((a, b) => Number(b.redeemedAt || 0) - Number(a.redeemedAt || 0));
  }, [exactKeyHash, records, search]);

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
    try {
      await set(ref(rtdb, `licenseKeys/${record.keyHash}/revokedAt`), serverTimestamp());
      setFeedback("Đã thu hồi license key.");
    } catch (error) {
      console.error("Không thể thu hồi license:", error);
      setFeedback("Không thể thu hồi license key. Hãy kiểm tra kết nối và thử lại.");
    }
  };

  const handleRestore = async (record) => {
    if (!window.confirm("Khôi phục license key này? Nếu tài khoản còn hạn, key sẽ lại dùng được để tạo phòng.")) return;
    try {
      await set(ref(rtdb, `licenseKeys/${record.keyHash}/revokedAt`), null);
      setFeedback("Đã khôi phục license key.");
    } catch (error) {
      console.error("Không thể khôi phục license:", error);
      setFeedback("Không thể khôi phục license key. Hãy kiểm tra kết nối và thử lại.");
    }
  };

  const now = Date.now();

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-slate-950/90 p-3 backdrop-blur-sm sm:p-6" role="dialog" aria-modal="true" aria-labelledby="license-admin-title">
      <div className="mx-auto my-2 max-w-5xl overflow-hidden rounded-3xl border border-slate-700 bg-slate-900 shadow-2xl sm:my-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-4 py-4 sm:px-6">
          <div>
            <div className="flex items-center gap-2 text-amber-300">
              <KeyRound className="h-5 w-5" />
              <h2 id="license-admin-title" className="text-lg font-bold text-white">Quản lý license</h2>
            </div>
            <p className="mt-1 text-xs text-slate-400">Admin: {user?.email || user?.uid}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng quản lý license" className="rounded-xl border border-slate-700 p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.2fr)]">
          <section className="space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white">Tạo license key</h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">Key gốc chỉ xuất hiện sau khi tạo. Sao chép và lưu lại; hệ thống chỉ lưu bản băm.</p>
            </div>
            <form onSubmit={handleGenerate} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
              <label className="block text-xs font-medium text-slate-300">
                Gói thời hạn
                <select value={months} onChange={(event) => setMonths(Number(event.target.value))} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-red-500 focus:outline-none">
                  {LICENSE_PLANS.map((plan) => <option key={plan} value={plan}>{plan} tháng</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-300">
                Số lượng (tối đa {MAX_BATCH_SIZE})
                <input type="number" min="1" max={MAX_BATCH_SIZE} value={count} onChange={(event) => setCount(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-red-500 focus:outline-none" />
              </label>
              <button type="submit" disabled={generating} className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-600 disabled:opacity-60">
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                {generating ? "Đang tạo..." : "Tạo key"}
              </button>
            </form>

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

          <section className="min-w-0">
            <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
              <div>
                <h3 className="text-sm font-bold text-white">Danh sách key</h3>
                <p className="mt-1 text-xs text-slate-400">{loading ? "Đang tải..." : `${rows.length} license`}</p>
              </div>
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm theo UID, hash hoặc key" aria-label="Tìm license" className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-red-500 focus:outline-none sm:max-w-64" />
            </div>

            <div className="max-h-[55vh] overflow-auto rounded-2xl border border-slate-800">
              <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-950 text-[10px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Key hash</th>
                    <th className="px-3 py-2.5 font-semibold">Gói / trạng thái</th>
                    <th className="px-3 py-2.5 font-semibold">Tài khoản / hết hạn</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Thao tác</th>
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
                        <td className="px-3 py-3 font-mono text-[10px] text-slate-400" title={record.keyHash}>{record.keyHash.slice(0, 14)}…</td>
                        <td className="px-3 py-3">
                          <div className="font-semibold text-white">{record.months} tháng</div>
                          <div className={`mt-1 ${revoked ? "text-rose-300" : status === "Đang hoạt động" ? "text-emerald-300" : "text-slate-400"}`}>{status}</div>
                        </td>
                        <td className="max-w-44 break-all px-3 py-3 text-[10px] text-slate-400">
                          <div>{record.uid || "—"}</div>
                          {record.expiresAt && <div className="mt-1">{new Date(record.expiresAt).toLocaleDateString("vi-VN")}</div>}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {revoked ? (
                            <button type="button" onClick={() => handleRestore(record)} title="Khôi phục key" aria-label="Khôi phục key" className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 px-2 py-1.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/10">
                              <RotateCcw className="h-3 w-3" /> Khôi phục
                            </button>
                          ) : (
                            <button type="button" onClick={() => handleRevoke(record)} title="Thu hồi key" aria-label="Thu hồi key" className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2 py-1.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/10">
                              <Trash2 className="h-3 w-3" /> Thu hồi
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-3 flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/50 p-3 text-[10px] leading-relaxed text-slate-400">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <p>Thu hồi key đang hoạt động sẽ chặn tạo phòng mới ngay. Phòng đã mở vẫn chạy đến khi đóng; license không thể xem lại key gốc sau khi rời khỏi màn hình tạo.</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
