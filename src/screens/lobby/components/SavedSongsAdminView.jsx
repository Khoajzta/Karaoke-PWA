import React, { useCallback, useEffect, useMemo, useState } from "react";
import { collection, getDocs, limit, orderBy, query, startAfter } from "firebase/firestore";
import { Database, ExternalLink, Loader2, Music2, RefreshCw, Search } from "lucide-react";
import { firestore } from "../../../firebase/firestore";
import { isKaraokeSearchResult } from "../../../utils/youtube";

const PAGE_SIZE = 50;

const loadSearchCachePage = async (cursor = null) => {
  const constraints = [orderBy("cachedAt", "desc"), limit(PAGE_SIZE)];
  if (cursor) constraints.splice(1, 0, startAfter(cursor));
  const snapshot = await getDocs(query(collection(firestore, "searchCache"), ...constraints));
  return {
    entries: snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })),
    lastVisible: snapshot.docs[snapshot.docs.length - 1] || null,
    hasMore: snapshot.docs.length === PAGE_SIZE
  };
};

const formatDate = (timestamp) => Number.isFinite(timestamp)
  ? new Date(timestamp).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })
  : "—";

export const SavedSongsAdminView = () => {
  const [entries, setEntries] = useState([]);
  const [lastVisible, setLastVisible] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const refresh = useCallback(async () => {
    if (!firestore) {
      setError("Firebase Firestore chưa được cấu hình.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const page = await loadSearchCachePage();
      setEntries(page.entries);
      setLastVisible(page.lastVisible);
      setHasMore(page.hasMore);
    } catch (loadError) {
      console.error("Không thể tải cache tìm kiếm:", loadError);
      setError("Không thể tải bài hát đã lưu. Hãy kiểm tra kết nối và quyền Firestore.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const videos = useMemo(() => {
    const byVideoId = new Map();
    entries.forEach((entry) => {
      if (!Array.isArray(entry.results)) return;
      entry.results.forEach((song) => {
        if (!song?.videoId || !song?.title || !isKaraokeSearchResult(song)) return;
        const existing = byVideoId.get(song.videoId);
        const entryQuery = String(entry.query || "");
        if (existing) {
          if (entryQuery && !existing.queries.includes(entryQuery)) existing.queries.push(entryQuery);
          return;
        }
        byVideoId.set(song.videoId, {
          videoId: song.videoId,
          title: song.title,
          thumbnail: song.thumbnail || `https://img.youtube.com/vi/${song.videoId}/hqdefault.jpg`,
          channelTitle: song.channelTitle || song.authorName || "YouTube",
          queries: entryQuery ? [entryQuery] : [],
          cachedAt: entry.cachedAt
        });
      });
    });
    return Array.from(byVideoId.values());
  }, [entries]);

  const filteredVideos = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("vi");
    if (!term) return videos;
    return videos.filter((song) => [
      song.title,
      song.channelTitle,
      song.videoId,
      ...song.queries
    ].some((value) => String(value).toLocaleLowerCase("vi").includes(term)));
  }, [search, videos]);

  const handleLoadMore = async () => {
    if (!lastVisible || loading || loadingMore) return;
    setLoadingMore(true);
    setError("");
    try {
      const page = await loadSearchCachePage(lastVisible);
      setEntries((current) => [...current, ...page.entries]);
      setLastVisible(page.lastVisible);
      setHasMore(page.hasMore);
    } catch (loadError) {
      console.error("Không thể tải thêm cache tìm kiếm:", loadError);
      setError("Không thể tải thêm bài hát đã lưu. Hãy thử lại.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section role="tabpanel" id="admin-saved-songs-panel" className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 sm:p-6" aria-labelledby="saved-songs-title">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-emerald-300">
            <Database className="h-4 w-4" />
            <h3 id="saved-songs-title" className="text-sm font-bold text-white">Bài hát đã lưu</h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {entries.length} lượt tìm đã tải · {videos.length} video duy nhất
          </p>
        </div>
        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1 sm:w-72 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm bài, kênh, video ID..."
              aria-label="Tìm bài hát đã lưu"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={refresh}
            disabled={loading || loadingMore}
            aria-label="Tải lại danh sách bài hát đã lưu"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700 text-slate-300 transition hover:bg-slate-800 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {error && <p role="alert" className="mb-3 rounded-xl border border-rose-500/20 bg-rose-500/5 p-3 text-xs text-rose-200">{error}</p>}

      <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-slate-800 bg-slate-950/50">
        {loading && entries.length === 0 ? (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Đang tải...</div>
        ) : filteredVideos.length === 0 ? (
          <div className="flex min-h-48 flex-col items-center justify-center gap-2 px-4 text-center text-sm text-slate-400">
            <Music2 className="h-6 w-6 text-slate-600" />
            {entries.length === 0 ? "Chưa có bài hát nào được lưu trong cache tìm kiếm." : "Không tìm thấy bài hát phù hợp."}
          </div>
        ) : (
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-950 text-[10px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-20 px-3 py-2.5 font-semibold">Video</th>
                <th className="min-w-56 px-3 py-2.5 font-semibold">Bài hát</th>
                <th className="min-w-48 px-3 py-2.5 font-semibold">Truy vấn lưu</th>
                <th className="w-36 px-3 py-2.5 font-semibold">Lưu gần nhất</th>
                <th className="w-24 px-3 py-2.5 text-right font-semibold">Mở</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {filteredVideos.map((song) => (
                <tr key={song.videoId} className="align-middle text-slate-300">
                  <td className="px-3 py-2.5">
                    <img src={song.thumbnail} alt="" loading="lazy" className="h-10 w-16 rounded-lg object-cover" />
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="max-w-80 truncate font-semibold text-white" title={song.title}>{song.title}</p>
                    <p className="mt-1 truncate text-[10px] text-slate-500">{song.channelTitle} · {song.videoId}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="max-w-72 truncate text-slate-300" title={song.queries.join(" · ")}>
                      {song.queries[0] || "Không rõ truy vấn"}
                    </p>
                    {song.queries.length > 1 && <p className="mt-1 text-[10px] text-slate-500">Còn {song.queries.length - 1} truy vấn khác</p>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-400">{formatDate(song.cachedAt)}</td>
                  <td className="px-3 py-2.5 text-right">
                    <a
                      href={`https://www.youtube.com/watch?v=${encodeURIComponent(song.videoId)}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Mở ${song.title} trên YouTube`}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1.5 font-semibold text-emerald-300 transition hover:bg-emerald-500/10"
                    >
                      Mở <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {hasMore && (
        <button
          type="button"
          onClick={handleLoadMore}
          disabled={loadingMore || loading}
          className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 self-center rounded-xl border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
        >
          {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {loadingMore ? "Đang tải thêm..." : "Tải truy vấn cũ hơn"}
        </button>
      )}
    </section>
  );
};
