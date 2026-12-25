import { endAt, limitToFirst, orderByChild, query } from "firebase/database";
import { doc as firestoreDoc, getDoc, setDoc as setFirestoreDoc } from "firebase/firestore";
import { auth } from "../firebase/auth";
import { get, getServerTime, ref, remove, rtdb, runTransaction, set } from "../firebase/database";
import { firestore } from "../firebase/firestore";

const SEARCH_CACHE_TTL_MS = 48 * 60 * 60 * 1000;
const MAX_EXPIRED_CACHE_ENTRIES_TO_REMOVE = 100;
const SEARCH_CACHE_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const MAX_IN_MEMORY_SEARCH_CACHE_ENTRIES = 40;
const inMemorySearchCache = new Map();
let lastSearchCacheCleanupAt = 0;
let searchCacheCleanupPromise = null;

const getInMemorySearchResults = (cacheQuery, now) => {
  const entry = inMemorySearchCache.get(cacheQuery);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    inMemorySearchCache.delete(cacheQuery);
    return null;
  }
  inMemorySearchCache.delete(cacheQuery);
  inMemorySearchCache.set(cacheQuery, entry);
  return entry.results;
};

const setInMemorySearchResults = (cacheQuery, results, now) => {
  inMemorySearchCache.delete(cacheQuery);
  inMemorySearchCache.set(cacheQuery, {
    results,
    expiresAt: now + SEARCH_CACHE_TTL_MS
  });
  if (inMemorySearchCache.size > MAX_IN_MEMORY_SEARCH_CACHE_ENTRIES) {
    const oldestKey = inMemorySearchCache.keys().next().value;
    inMemorySearchCache.delete(oldestKey);
  }
};

const throwIfAborted = (signal) => {
  if (!signal?.aborted) return;
  throw signal.reason || new DOMException("The request was aborted", "AbortError");
};
const incrementSearchCallCount = async () => {
  if (!rtdb) return;
  const uid = auth?.currentUser?.uid;
  if (!uid) return;
  const dayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
  await runTransaction(ref(rtdb, `youtubeSearchUsage/${dayKey}/${uid}`), (count) => (count || 0) + 1);
};

const getSearchCacheKey = async (queryText) => {
  const bytes = new TextEncoder().encode(queryText);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const isValidSearchResults = (results) => Array.isArray(results) && results.length <= 15 && results.every(
  (item) => typeof item?.videoId === "string" && typeof item?.title === "string" && typeof item?.thumbnail === "string"
);

export const normalizeSearchQuery = (query, includeKaraokeKeyword = true, preserveTrailingSpace = false) => {
  const rawQuery = String(query || "");
  const hadTrailingSpace = preserveTrailingSpace && /\s$/u.test(rawQuery);
  const queryWords = rawQuery.trim().split(/\s+/u).filter(Boolean);
  const words = queryWords.filter((word) => (
    word.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "").toLocaleLowerCase("vi") !== "karaoke"
  ));
  const hadKaraokeKeyword = words.length !== queryWords.length;
  const normalizedQuery = words.join(" ");
  const normalizedWithKeyword = includeKaraokeKeyword && hadKaraokeKeyword
    ? `${normalizedQuery} karaoke`.trim()
    : normalizedQuery;
  return hadTrailingSpace && normalizedWithKeyword
    ? `${normalizedWithKeyword} `
    : normalizedWithKeyword;
};

export const isKaraokeSearchResult = (song) => {
  const title = song?.title || "";
  return !/^Karaoke Video \(/i.test(title) && /(^|[^\p{L}\p{N}_])karaoke([^\p{L}\p{N}_]|$)/iu.test(title);
};

const getYouTubeSearchQuery = (query, includeKaraokeKeyword) => {
  const normalizedQuery = normalizeSearchQuery(query, includeKaraokeKeyword);
  if (!includeKaraokeKeyword || /(^|\s)karaoke(?:\s|$)/iu.test(normalizedQuery)) return normalizedQuery;
  return `${normalizedQuery} karaoke`.trim();
};

const removeExpiredSearchCacheEntries = async (now) => {
  if (!rtdb) return;
  const expiredEntriesQuery = query(
    ref(rtdb, "searchCache"),
    orderByChild("expiresAt"),
    endAt(now),
    limitToFirst(MAX_EXPIRED_CACHE_ENTRIES_TO_REMOVE)
  );
  const snapshot = await get(expiredEntriesQuery);
  const removals = [];
  snapshot.forEach((entry) => {
    removals.push(remove(ref(rtdb, `searchCache/${entry.key}`)));
  });
  await Promise.all(removals);
};

const scheduleSearchCacheCleanup = (now) => {
  if (!rtdb || searchCacheCleanupPromise || now - lastSearchCacheCleanupAt < SEARCH_CACHE_CLEANUP_INTERVAL_MS) return;
  lastSearchCacheCleanupAt = now;
  searchCacheCleanupPromise = removeExpiredSearchCacheEntries(now)
    .catch((error) => {
      console.warn("Could not clean expired YouTube search cache entries:", error);
    })
    .finally(() => {
      searchCacheCleanupPromise = null;
    });
};

const YOUTUBE_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;

const isYouTubeHostname = (hostname) => {
  const normalized = String(hostname || "").toLowerCase();
  return normalized === "youtube.com" || normalized.endsWith(".youtube.com");
};

const isYouTuBeHostname = (hostname) => {
  const normalized = String(hostname || "").toLowerCase();
  return normalized === "youtu.be" || normalized === "www.youtu.be";
};

// Extract YouTube Video ID from any standard URL, short link, embed, live, shorts, or raw 11-char ID
export const extractYouTubeId = (urlOrId) => {
  if (!urlOrId) return null;
  const str = urlOrId.trim();

  // If already an 11-character YouTube video ID
  if (YOUTUBE_ID_PATTERN.test(str)) {
    return str;
  }

  try {
    const parsed = new URL(str.startsWith("http") ? str : `https://${str}`);
    if (isYouTubeHostname(parsed.hostname)) {
      // e.g. watch?v=...
      if (parsed.searchParams.has("v")) {
        const v = parsed.searchParams.get("v");
        if (v && YOUTUBE_ID_PATTERN.test(v)) return v;
      }
      // e.g. /embed/ID, /v/ID, /shorts/ID, /live/ID
      const pathParts = parsed.pathname.split("/").filter(Boolean);
      if (["embed", "v", "shorts", "live"].includes(pathParts[0]) && pathParts[1]) {
        const candidate = pathParts[1].slice(0, 11);
        if (YOUTUBE_ID_PATTERN.test(candidate)) return candidate;
      }
    } else if (isYouTuBeHostname(parsed.hostname)) {
      // e.g. youtu.be/ID
      const path = parsed.pathname.replace(/^\/+/, "");
      const candidate = path.split("/")[0] || "";
      if (YOUTUBE_ID_PATTERN.test(candidate)) return candidate;
    }
  } catch (e) {
    // URL parsing failed, proceed to regex
  }

  // Regex fallback
  const patterns = [
    /(?:^|\/\/(?:www\.|m\.)?)(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/|live\/))([a-zA-Z0-9_-]{11})(?:[?&#/]|$)/i
  ];

  for (const pattern of patterns) {
    const match = str.match(pattern);
    if (match && match[1] && YOUTUBE_ID_PATTERN.test(match[1])) {
      return match[1];
    }
  }

  return null;
};

// Fetch video info (Multi-tier: YouTube API -> oEmbed -> Direct Thumbnail Fallback)
export const fetchYouTubeOEmbed = async (videoId, signal) => {
  if (!videoId) return null;

  const defaultItem = {
    videoId,
    title: `Karaoke Video (${videoId})`,
    thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    authorName: "YouTube"
  };

  // 1. Try YouTube Data API v3 using the app's configured key.
  const apiKey = import.meta.env.VITE_YOUTUBE_API_KEY || "";
  if (apiKey) {
    try {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${videoId}&key=${apiKey}`,
        { signal }
      );
      if (res.ok) {
        const data = await res.json();
        if (data.items && data.items.length > 0) {
          const snip = data.items[0].snippet;
          return {
            videoId,
            title: snip.title,
            thumbnail: snip.thumbnails?.medium?.url || snip.thumbnails?.default?.url || defaultItem.thumbnail,
            authorName: snip.channelTitle || "YouTube"
          };
        }
      }
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      console.warn("YouTube Data API fetch by ID failed, falling back to oEmbed", e);
    }
  }

  // 2. Try noembed oEmbed
  try {
    const res = await fetch(
      `https://noembed.com/embed?url=https://www.youtube.com/watch?v=${videoId}`,
      { signal }
    );
    if (res.ok) {
      const data = await res.json();
      if (data && data.title) {
        return {
          videoId,
          title: data.title,
          thumbnail: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
          authorName: data.author_name || "YouTube"
        };
      }
    }
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    console.warn("noembed fetch failed, using fallback thumbnail", error);
  }

  // 3. Guaranteed fallback (never throws or leaves user empty-handed)
  return defaultItem;
};

// Search YouTube Data API v3, optionally appending 'karaoke' to the query.
export const searchYouTubeAPI = async (query, apiKey, includeKaraokeKeyword = true, { signal } = {}) => {
  const fullQuery = getYouTubeSearchQuery(query, includeKaraokeKeyword);

  const cacheQuery = fullQuery.trim().toLocaleLowerCase("vi");
  const shouldSaveToFirestore = Boolean(firestore && includeKaraokeKeyword);
  const now = getServerTime();
  throwIfAborted(signal);

  const inMemoryResults = getInMemorySearchResults(cacheQuery, now);
  if (inMemoryResults) return inMemoryResults;

  let firestoreCacheRef = null;
  let cacheRef = null;

  try {
    const cacheKey = await getSearchCacheKey(cacheQuery);
    throwIfAborted(signal);

    if (shouldSaveToFirestore) {
      firestoreCacheRef = firestoreDoc(firestore, "searchCache", cacheKey);
      try {
        const firestoreSnapshot = await getDoc(firestoreCacheRef);
        throwIfAborted(signal);
        const cachedEntry = firestoreSnapshot.data();
        if (firestoreSnapshot.exists() && cachedEntry?.query === cacheQuery && isValidSearchResults(cachedEntry.results)) {
          const karaokeResults = cachedEntry.results.filter(isKaraokeSearchResult);
          if (karaokeResults.length !== cachedEntry.results.length) {
            setFirestoreDoc(firestoreCacheRef, {
              query: cacheQuery,
              results: karaokeResults,
              cachedAt: cachedEntry.cachedAt || now
            }).catch((error) => {
              console.warn("Could not remove non-karaoke results from the permanent search cache:", error);
            });
          }
          if (karaokeResults.length > 0) {
            setInMemorySearchResults(cacheQuery, karaokeResults, now);
            return karaokeResults;
          }
        }
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        console.warn("Could not read the permanent YouTube search cache from Firestore:", error);
      }
    }

    if (rtdb) cacheRef = ref(rtdb, `searchCache/${cacheKey}`);
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    console.warn("Could not prepare a YouTube search cache key:", error);
  }

  if (rtdb) {
    try {
      if (cacheRef) {
        const cacheSnapshot = await get(cacheRef);
        throwIfAborted(signal);
        const cachedEntry = cacheSnapshot.val();
        if (cachedEntry?.expiresAt > now && isValidSearchResults(cachedEntry.results)) {
          if (firestoreCacheRef) {
            const karaokeResults = cachedEntry.results.filter(isKaraokeSearchResult);
            if (karaokeResults.length > 0) {
              setFirestoreDoc(firestoreCacheRef, {
                query: cacheQuery,
                results: karaokeResults,
                cachedAt: cachedEntry.cachedAt || now
              }).catch((error) => {
                console.warn("Could not promote the shared YouTube search cache to Firestore:", error);
              });
            }
          }
          scheduleSearchCacheCleanup(now);
          const cachedResults = includeKaraokeKeyword
            ? cachedEntry.results.filter(isKaraokeSearchResult)
            : cachedEntry.results;
          setInMemorySearchResults(cacheQuery, cachedResults, now);
          return cachedResults;
        }
      }
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      console.warn("Could not read the shared YouTube search cache:", error);
      cacheRef = null;
    }
  }

  if (!apiKey) {
    throw new Error("Tìm kiếm theo tên hiện chưa được bật. Bạn vẫn có thể dán link YouTube để thêm bài hát.");
  }

  const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&maxResults=15&q=${encodeURIComponent(
    fullQuery
  )}&type=video&key=${apiKey}`;

  // Cache hits return above; only requests that reach YouTube are counted.
  throwIfAborted(signal);
  incrementSearchCallCount().catch((error) => {
    console.warn("Could not record YouTube search usage:", error);
  });
  const response = await fetch(url, { signal });
  throwIfAborted(signal);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error?.message || "Lỗi khi tìm kiếm YouTube");
  }

  const results = (data.items || [])
    .filter((item) => typeof item?.id?.videoId === "string" && item.id.videoId.trim() !== "")
    .map((item) => {
      const videoId = item.id.videoId.trim();
      return {
        videoId,
        title: String(item.snippet?.title || `Video (${videoId})`),
        thumbnail: item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url || `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
        channelTitle: String(item.snippet?.channelTitle || "YouTube")
      };
    });

  const karaokeResults = results.filter(isKaraokeSearchResult);
  const visibleResults = includeKaraokeKeyword ? karaokeResults : results;
  setInMemorySearchResults(cacheQuery, visibleResults, now);

  if (firestoreCacheRef && karaokeResults.length > 0) {
    try {
      Promise.resolve(setFirestoreDoc(firestoreCacheRef, {
        query: cacheQuery,
        results: karaokeResults,
        cachedAt: now
      })).catch((error) => {
        console.warn("Could not save the permanent YouTube search cache to Firestore:", error);
      });
    } catch (error) {
      console.warn("Could not save the permanent YouTube search cache to Firestore:", error);
    }
  }

  if (cacheRef) {
    scheduleSearchCacheCleanup(now);
    try {
      Promise.resolve(set(cacheRef, {
        results,
        cachedAt: now,
        expiresAt: now + SEARCH_CACHE_TTL_MS
      })).catch((error) => {
        console.warn("Could not save the shared YouTube search cache:", error);
      });
    } catch (error) {
      console.warn("Could not save the shared YouTube search cache:", error);
    }
  }

  return visibleResults;
};
