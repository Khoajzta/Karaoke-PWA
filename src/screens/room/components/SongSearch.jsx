import React, { useEffect, useRef, useState } from "react";
import { 
  Search, 
  Link as LinkIcon, 
  Plus, 
  Play, 
  Pause,
  Sparkles, 
  Loader2, 
  AlertCircle,
  Check,
  ClipboardPaste,
  ArrowRight,
  Mic,
  Heart,
  ChevronLeft,
  Undo2,
  Music
} from "lucide-react";
import {
  extractYouTubeId,
  fetchYouTubeOEmbed,
  normalizeSearchQuery,
  searchYouTubeAPI
} from "../../../utils/youtube";
import { useAuth } from "../../../context/AuthContext";
import { useFavorites } from "../../../hooks/useFavorites";
import { SingerNameDialog } from "./SingerNameDialog";
import { getRoomSettings } from "../../../utils/roomSettings";

const POPULAR_KARAOKE_SEARCHES = [
  "Như ngày hôm qua karaoke",
  "Nơi này có anh karaoke",
  "Duyên phận karaoke",
  "Người lạ ơi karaoke",
  "Nhạc bolero karaoke dễ hát"
];

const fetchYouTubeSuggestions = (query, signal) => new Promise((resolve, reject) => {
  const callbackName = `karaokeSuggestions_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const script = document.createElement("script");
  const url = new URL("https://suggestqueries.google.com/complete/search");
  url.searchParams.set("client", "chrome");
  url.searchParams.set("ds", "yt");
  url.searchParams.set("hl", "vi");
  url.searchParams.set("q", query);
  url.searchParams.set("callback", callbackName);
  script.src = url.toString();

  let timeoutId;
  const cleanup = () => {
    clearTimeout(timeoutId);
    script.remove();
    delete window[callbackName];
    signal.removeEventListener("abort", onAbort);
  };
  const onAbort = () => {
    cleanup();
    reject(new DOMException("Suggestion request aborted", "AbortError"));
  };

  window[callbackName] = (data) => {
    cleanup();
    resolve(Array.isArray(data?.[1]) ? data[1].filter((item) => typeof item === "string") : []);
  };
  script.onerror = () => {
    cleanup();
    reject(new Error("Could not load YouTube suggestions"));
  };
  signal.addEventListener("abort", onAbort, { once: true });
  timeoutId = setTimeout(() => {
    cleanup();
    reject(new Error("YouTube suggestions timed out"));
  }, 5000);
  if (signal.aborted) onAbort();
  else document.head.appendChild(script);
});

const SUGGESTION_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_SUGGESTION_CACHE_ENTRIES = 40;
const suggestionCache = new Map();

const getCachedSuggestions = (query) => {
  const key = query.toLocaleLowerCase("vi");
  const entry = suggestionCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    suggestionCache.delete(key);
    return null;
  }
  suggestionCache.delete(key);
  suggestionCache.set(key, entry);
  return entry.matches;
};

const cacheSuggestions = (query, matches) => {
  const key = query.toLocaleLowerCase("vi");
  suggestionCache.delete(key);
  suggestionCache.set(key, { matches, expiresAt: Date.now() + SUGGESTION_CACHE_TTL_MS });
  if (suggestionCache.size > MAX_SUGGESTION_CACHE_ENTRIES) {
    suggestionCache.delete(suggestionCache.keys().next().value);
  }
};

export const SongSearch = React.memo(({
  isHost,
  hostName,
  roomSettings,
  onAddToQueue,
  onUndoAdd,
  onPlayNow,
  playback,
  currentPlayingVideoId = playback?.state === "playing" ? playback.videoId : null,
  queueSlotsUsed = 0,
  queueLimit = 1,
  onBack,
  onSearchResultsChange
}) => {
  const { user } = useAuth();
  const normalizedSettings = getRoomSettings(roomSettings);
  const canSearchNonKaraoke = normalizedSettings.allowNonKaraokeSearch;
  const canHostEnterSingerName = normalizedSettings.allowHostSingerNameInput;
  const guestAddBlocked = !isHost && !normalizedSettings.allowGuestAddSongs;
  const canUseUrlTab = isHost || normalizedSettings.allowGuestUrlPaste;
  const defaultHostName = (hostName || user?.displayName || "Host").trim() || "Host";
  const queueLimitReached = queueSlotsUsed >= queueLimit;
  const addBlocked = queueLimitReached || guestAddBlocked;
  const queueLimitMessage = `Đã đủ ${queueLimit} bài đang chờ (${queueSlotsUsed}/${queueLimit}). Hãy đợi một bài được phát hoặc nhờ host tăng giới hạn.`;
  const addBlockedMessage = guestAddBlocked
    ? "Host đang tạm khóa chức năng thêm bài hát cho khách."
    : queueLimitMessage;
  const karaokeFavorites = useFavorites(user?.uid);
  const nonKaraokeFavorites = useFavorites(user?.uid, "non-karaoke");
  const [activeTab, setActiveTab] = useState("search"); // 'search' | 'url' | 'favorites'
  const [favoritePulse, setFavoritePulse] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [includeKaraokeKeyword, setIncludeKaraokeKeyword] = useState(true);
  const activeFavorites = !includeKaraokeKeyword ? nonKaraokeFavorites : karaokeFavorites;
  const { favorites, isFavorite, toggleFavorite } = activeFavorites;
  const [querySuggestions, setQuerySuggestions] = useState([]);
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const searchRequestIdRef = useRef(0);
  const searchControllerRef = useRef(null);
  const [isListening, setIsListening] = useState(false);
  const [isFinalizingSpeech, setIsFinalizingSpeech] = useState(false);
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const speechRecognitionRef = useRef(null);
  const speechSilenceTimerRef = useRef(null);
  const speechStopRequestedRef = useRef(false);
  const finalTranscriptRef = useRef("");
  const latestVoiceTranscriptRef = useRef("");
  const voiceSearchQueryRef = useRef("");
  const voiceSearchSubmittedRef = useRef(false);

  // URL paste state
  const [urlInput, setUrlInput] = useState("");
  const [urlPreview, setUrlPreview] = useState(null);
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);
  const [urlError, setUrlError] = useState("");
  const urlRequestIdRef = useRef(0);
  const urlControllerRef = useRef(null);
  const urlResolveTimerRef = useRef(null);

  const [addedId, setAddedId] = useState(null);
  const [addedToast, setAddedToast] = useState(null);
  const [playToast, setPlayToast] = useState(null);
  const [favoriteToast, setFavoriteToast] = useState(null);
  const [isUndoingAdd, setIsUndoingAdd] = useState(false);
  const [pendingSingerSong, setPendingSingerSong] = useState(null);
  const [singerNameInput, setSingerNameInput] = useState("");
  const addToastTimerRef = useRef(null);
  const playToastTimerRef = useRef(null);
  const favoriteToastTimerRef = useRef(null);

  useEffect(() => () => {
    clearTimeout(addToastTimerRef.current);
    clearTimeout(playToastTimerRef.current);
    clearTimeout(favoriteToastTimerRef.current);
    clearTimeout(speechSilenceTimerRef.current);
    clearTimeout(urlResolveTimerRef.current);
    searchControllerRef.current?.abort();
    urlControllerRef.current?.abort();
  }, []);

  useEffect(() => {
    const query = normalizeSearchQuery(searchQuery, includeKaraokeKeyword).trim();
    if (activeTab !== "search" || suggestionsDismissed || query.length < 2 || extractYouTubeId(query)) {
      setQuerySuggestions([]);
      setIsLoadingSuggestions(false);
      setSuggestionError("");
      return undefined;
    }

    const cachedMatches = getCachedSuggestions(query);
    if (cachedMatches) {
      setQuerySuggestions(cachedMatches.slice(0, 8));
      setIsLoadingSuggestions(false);
      setSuggestionError(cachedMatches.length ? "" : "Không tìm thấy gợi ý cho nội dung này.");
      return undefined;
    }

    const controller = new AbortController();
    setQuerySuggestions([]);
    setSuggestionError("");
    setIsLoadingSuggestions(true);
    const timer = setTimeout(async () => {
      try {
        let matches = [];
        try {
          const url = new URL("https://www.google.com/complete/search");
          url.searchParams.set("client", "firefox");
          url.searchParams.set("ds", "yt");
          url.searchParams.set("hl", "vi");
          url.searchParams.set("q", query);
          const response = await fetch(url, {
            signal: controller.signal,
            mode: "cors",
            headers: { Accept: "application/json" }
          });
          if (!response.ok) throw new Error("Autocomplete request failed");
          const data = await response.json();
          matches = Array.isArray(data?.[1]) ? data[1].filter((item) => typeof item === "string") : [];
        } catch (error) {
          if (error.name === "AbortError") throw error;
          try {
            matches = await fetchYouTubeSuggestions(query, controller.signal);
          } catch (error) {
            if (error.name === "AbortError") throw error;
            throw error;
          }
        }
        cacheSuggestions(query, matches);
        setQuerySuggestions(matches.slice(0, 8));
        if (matches.length === 0) setSuggestionError("Không tìm thấy gợi ý cho nội dung này.");
      } catch (error) {
        if (error.name !== "AbortError") {
          setQuerySuggestions([]);
          setSuggestionError("Không tải được gợi ý tìm kiếm. Vui lòng thử lại.");
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingSuggestions(false);
      }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [activeTab, includeKaraokeKeyword, searchQuery, suggestionsDismissed]);

  const toggleVoiceSearch = () => {
    if (isListening) {
      if (!speechStopRequestedRef.current) {
        speechStopRequestedRef.current = true;
        clearTimeout(speechSilenceTimerRef.current);
        setIsFinalizingSpeech(true);
        speechRecognitionRef.current?.stop();
      }
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSearchError("Trình duyệt này chưa hỗ trợ tìm kiếm bằng giọng nói.");
      return;
    }

    const recognition = new SpeechRecognition();
    speechRecognitionRef.current = recognition;
    recognition.lang = "vi-VN";
    recognition.continuous = false;
    recognition.interimResults = true;
    speechStopRequestedRef.current = false;
    finalTranscriptRef.current = "";
    latestVoiceTranscriptRef.current = "";
    voiceSearchQueryRef.current = "";
    voiceSearchSubmittedRef.current = false;
    const submitVoiceSearch = (rawTranscript) => {
      const query = rawTranscript?.trim();
      if (!query || voiceSearchQueryRef.current === query) return;
      voiceSearchSubmittedRef.current = true;
      voiceSearchQueryRef.current = query;
      setSearchQuery(query);
      handleSearch(null, query);
    };
    const stopRecognition = () => {
      if (speechStopRequestedRef.current) return;
      submitVoiceSearch(finalTranscriptRef.current || latestVoiceTranscriptRef.current);
      speechStopRequestedRef.current = true;
      clearTimeout(speechSilenceTimerRef.current);
      setIsFinalizingSpeech(true);
      recognition.stop();
    };
    recognition.onstart = () => {
      clearTimeout(speechSilenceTimerRef.current);
      setIsListening(true);
      setIsFinalizingSpeech(false);
      setVoiceTranscript("");
      setSearchError("");
    };
    recognition.onresult = (event) => {
      let completedTranscript = "";
      let interimTranscript = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript?.trim();
        if (!transcript) continue;
        if (result.isFinal) completedTranscript += `${completedTranscript ? " " : ""}${transcript}`;
        else interimTranscript += `${interimTranscript ? " " : ""}${transcript}`;
      }

      finalTranscriptRef.current = completedTranscript;
      const transcript = [finalTranscriptRef.current, interimTranscript].filter(Boolean).join(" ").trim();
      if (transcript) {
        latestVoiceTranscriptRef.current = transcript;
        setVoiceTranscript(transcript);
        if (interimTranscript && !speechStopRequestedRef.current) {
          clearTimeout(speechSilenceTimerRef.current);
          speechSilenceTimerRef.current = setTimeout(stopRecognition, 800);
        }
      }

      if (finalTranscriptRef.current && !voiceSearchSubmittedRef.current) {
        submitVoiceSearch(finalTranscriptRef.current);
        stopRecognition();
      } else if (finalTranscriptRef.current && voiceSearchQueryRef.current !== finalTranscriptRef.current) {
        submitVoiceSearch(finalTranscriptRef.current);
      }
    };
    recognition.onerror = (event) => {
      const message = event.error === "not-allowed"
        ? "Vui lòng cấp quyền sử dụng micro để tìm kiếm bằng giọng nói."
        : "Không nhận diện được giọng nói. Vui lòng thử lại.";
      setSearchError(message);
    };
    recognition.onspeechend = () => {
      stopRecognition();
    };
    recognition.onend = () => {
      clearTimeout(speechSilenceTimerRef.current);
      setIsListening(false);
      setIsFinalizingSpeech(false);
      if (speechRecognitionRef.current === recognition) speechRecognitionRef.current = null;
    };

    try {
      recognition.start();
    } catch {
      setIsListening(false);
      setSearchError("Không thể bật micro lúc này. Vui lòng thử lại.");
    }
  };

  useEffect(() => () => {
    searchRequestIdRef.current += 1;
    clearTimeout(speechSilenceTimerRef.current);
    clearTimeout(urlResolveTimerRef.current);
    searchControllerRef.current?.abort();
    urlControllerRef.current?.abort();
    speechRecognitionRef.current?.stop();
  }, []);

  useEffect(() => {
    if (activeTab === "search") return;
    searchRequestIdRef.current += 1;
    searchControllerRef.current?.abort();
    searchControllerRef.current = null;
    setIsSearching(false);
  }, [activeTab]);

  useEffect(() => {
    onSearchResultsChange?.(activeTab === "search" && searchResults.length > 0);
  }, [activeTab, searchResults.length, onSearchResultsChange]);

  useEffect(() => () => {
    onSearchResultsChange?.(false);
  }, [onSearchResultsChange]);

  useEffect(() => {
    if (activeTab === "url") return;
    urlRequestIdRef.current += 1;
    clearTimeout(urlResolveTimerRef.current);
    urlControllerRef.current?.abort();
    urlControllerRef.current = null;
    setIsResolvingUrl(false);
  }, [activeTab]);

  useEffect(() => {
    if (canSearchNonKaraoke || includeKaraokeKeyword) return;
    searchRequestIdRef.current += 1;
    searchControllerRef.current?.abort();
    searchControllerRef.current = null;
    setIsSearching(false);
    setIncludeKaraokeKeyword(true);
    setSearchQuery((current) => normalizeSearchQuery(current, true));
    setSearchResults([]);
    setSearchError("");
    setQuerySuggestions([]);
    setSuggestionError("");
    setSuggestionsDismissed(false);
  }, [canSearchNonKaraoke, includeKaraokeKeyword]);

  useEffect(() => {
    if (!canUseUrlTab && activeTab === "url") {
      setActiveTab("search");
    }
  }, [canUseUrlTab, activeTab]);

  const handleSearchModeChange = (nextMode) => {
    if (!nextMode && !canSearchNonKaraoke) return;
    if (nextMode === includeKaraokeKeyword) return;
    searchRequestIdRef.current += 1;
    searchControllerRef.current?.abort();
    searchControllerRef.current = null;
    setIsSearching(false);
    setIncludeKaraokeKeyword(nextMode);
    setSearchQuery((current) => normalizeSearchQuery(current, nextMode));
    setSearchResults([]);
    setSearchError("");
    setQuerySuggestions([]);
    setSuggestionError("");
    setSuggestionsDismissed(false);
  };

  // Search or detect pasted URL in search bar
  const handleSearch = async (e, queryOverride) => {
    if (e) e.preventDefault();
    const rawQuery = (queryOverride ?? searchQuery).trim();
    if (!rawQuery) return;
    const detectedId = extractYouTubeId(rawQuery);
    const query = detectedId
      ? rawQuery
      : normalizeSearchQuery(rawQuery, includeKaraokeKeyword);
    if (!query) return;
    if (query !== searchQuery) setSearchQuery(query);
    searchControllerRef.current?.abort();
    const controller = new AbortController();
    searchControllerRef.current = controller;
    const requestId = ++searchRequestIdRef.current;
    setSuggestionsDismissed(true);
    setQuerySuggestions([]);

    // Check if query is actually a YouTube link!
    if (detectedId) {
      try {
        setIsSearching(true);
        setSearchError("");
        const info = await fetchYouTubeOEmbed(detectedId, controller.signal);
        if (requestId === searchRequestIdRef.current) {
          setSearchResults([info]);
          setSearchQuery("");
        }
      } catch (err) {
        if (controller.signal.aborted || requestId !== searchRequestIdRef.current) return;
        setSearchError("Không thể lấy thông tin video từ liên kết.");
      } finally {
        if (requestId === searchRequestIdRef.current) {
          setIsSearching(false);
          if (searchControllerRef.current === controller) searchControllerRef.current = null;
        }
      }
      return;
    }

    try {
      // Use a fresh shared cache entry even when the API key is unavailable.
      const apiKey = import.meta.env.VITE_YOUTUBE_API_KEY || "";
      setIsSearching(true);
      setSearchError("");
      const results = await searchYouTubeAPI(query, apiKey, includeKaraokeKeyword, {
        signal: controller.signal
      });
      if (requestId === searchRequestIdRef.current) setSearchResults(results);
      if (requestId === searchRequestIdRef.current && results.length === 0) {
        setSearchError("Không tìm thấy bài hát nào phù hợp.");
      }
    } catch (err) {
      if (controller.signal.aborted || requestId !== searchRequestIdRef.current) return;
      console.error(err);
      setSearchError(err.message || "Lỗi khi tìm kiếm video.");
    } finally {
      if (requestId === searchRequestIdRef.current) {
        setIsSearching(false);
        if (searchControllerRef.current === controller) searchControllerRef.current = null;
      }
    }
  };

  const suggestions = querySuggestions.map((title) => ({ title, videoId: `query-${title}` }));

  // Resolve pasted URL
  const resolveUrl = async (rawUrl, requestId = ++urlRequestIdRef.current) => {
    clearTimeout(urlResolveTimerRef.current);
    urlControllerRef.current?.abort();
    const controller = new AbortController();
    urlControllerRef.current = controller;
    const val = rawUrl?.trim();
    if (!val) {
      setUrlError("Vui lòng nhập hoặc dán link YouTube!");
      setIsResolvingUrl(false);
      return;
    }

    const videoId = extractYouTubeId(val);
    if (!videoId) {
      setUrlError("Link YouTube không hợp lệ! Hỗ trợ dạng: youtube.com/watch?v=..., youtu.be/..., shorts/...");
      setIsResolvingUrl(false);
      return;
    }

    try {
      setIsResolvingUrl(true);
      setUrlError("");
      const info = await fetchYouTubeOEmbed(videoId, controller.signal);
      if (requestId !== urlRequestIdRef.current) return;
      setUrlPreview(info);
    } catch (err) {
      if (controller.signal.aborted || requestId !== urlRequestIdRef.current) return;
      setUrlError("Không thể lấy thông tin video.");
    } finally {
      if (requestId === urlRequestIdRef.current) {
        setIsResolvingUrl(false);
        if (urlControllerRef.current === controller) urlControllerRef.current = null;
      }
    }
  };

  const handleUrlChange = (e) => {
    const val = e.target.value;
    setUrlInput(val);
    setUrlError("");
    setUrlPreview(null);
    clearTimeout(urlResolveTimerRef.current);
    urlControllerRef.current?.abort();
    urlControllerRef.current = null;
    setIsResolvingUrl(false);
    const requestId = ++urlRequestIdRef.current;
    const videoId = extractYouTubeId(val);
    if (videoId) {
      urlResolveTimerRef.current = setTimeout(() => resolveUrl(val, requestId), 300);
    }
  };

  const handleUrlSubmit = (e) => {
    e.preventDefault();
    clearTimeout(urlResolveTimerRef.current);
    resolveUrl(urlInput);
  };

  const handleToggleFavorite = (song) => {
    const removing = isFavorite(song.videoId);
    setFavoritePulse((current) => ({
      videoId: song.videoId,
      token: (current?.token || 0) + 1
    }));
    toggleFavorite(song);
    clearTimeout(favoriteToastTimerRef.current);
    setFavoriteToast({
      title: song.title,
      videoId: song.videoId,
      action: removing ? "removed" : "added"
    });
    favoriteToastTimerRef.current = setTimeout(() => setFavoriteToast(null), 2200);
  };

  const handlePasteClipboard = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          setUrlInput(text);
          resolveUrl(text);
        }
      }
    } catch (err) {
      console.warn("Clipboard access denied or not supported:", err);
    }
  };

  const submitAdd = async (item, singerName = "") => {
    try {
      if (addBlocked) throw new Error(addBlockedMessage);
      const trimmedSingerName = singerName.trim();
      const queuedItem = await onAddToQueue({
        videoId: item.videoId,
        title: item.title,
        thumbnail: item.thumbnail,
        addedBy: trimmedSingerName || (isHost ? "" : (user?.displayName || "Khách")),
        addedByUid: user?.uid || "anon"
      });
      setAddedId(item.videoId);
      setTimeout(() => setAddedId(null), 1500);
      clearTimeout(playToastTimerRef.current);
      clearTimeout(addToastTimerRef.current);
      if (queuedItem?.autoPlayed) {
        setAddedToast(null);
        setPlayToast({ videoId: item.videoId, title: item.title, error: "" });
        playToastTimerRef.current = setTimeout(() => setPlayToast(null), 5000);
      } else {
        setPlayToast(null);
        setAddedToast({
          title: item.title,
          position: queuedItem?.position ?? queuedItem?.order,
          queueId: queuedItem?.id,
          error: ""
        });
        addToastTimerRef.current = setTimeout(() => setAddedToast(null), 7000);
      }
      // clear URL preview if added from url tab
      if (activeTab === "url") {
        setUrlInput("");
        setUrlPreview(null);
      }
    } catch (error) {
      clearTimeout(addToastTimerRef.current);
      setAddedToast({
        title: item.title,
        error: error?.message || "Không thể thêm bài hát. Vui lòng thử lại."
      });
      addToastTimerRef.current = setTimeout(() => setAddedToast(null), 7000);
    }
  };

  const handleAdd = async (item) => {
    if (addBlocked) {
      clearTimeout(addToastTimerRef.current);
      setAddedToast({
        title: item.title,
        error: addBlockedMessage
      });
      addToastTimerRef.current = setTimeout(() => setAddedToast(null), 7000);
      return;
    }

    if (isHost && canHostEnterSingerName && includeKaraokeKeyword && activeTab !== "url") {
      setSingerNameInput("");
      setPendingSingerSong(item);
      return;
    }

    await submitAdd(item, "");
  };

  const handleConfirmSingerAdd = async (e) => {
    e.preventDefault();
    const song = pendingSingerSong;
    const singerName = singerNameInput;
    setPendingSingerSong(null);
    setSingerNameInput("");
    if (song) {
      await submitAdd(song, singerName);
    }
  };

  const handleCloseSingerDialog = () => {
    setPendingSingerSong(null);
    setSingerNameInput("");
  };

  const handleUndoAdd = async () => {
    if (!addedToast?.queueId || isUndoingAdd) return;
    try {
      setIsUndoingAdd(true);
      const undone = await onUndoAdd?.(addedToast.queueId);
      if (undone) {
        clearTimeout(addToastTimerRef.current);
        setAddedToast(null);
        setAddedId(null);
      } else {
        setAddedToast((current) => current ? {
          ...current,
          error: "Bài hát đã được phát hoặc không còn trong hàng chờ."
        } : current);
      }
    } catch (error) {
      setAddedToast((current) => current ? {
        ...current,
        error: "Chưa thể hoàn tác. Vui lòng thử lại."
      } : current);
    } finally {
      setIsUndoingAdd(false);
    }
  };

  const handleDirectPlay = async (item) => {
    if (!isHost) return;
    clearTimeout(addToastTimerRef.current);
    setAddedToast(null);
    setAddedId(null);
    clearTimeout(playToastTimerRef.current);
    setPlayToast({ title: item.title, loading: true, error: "" });
    try {
      await onPlayNow({
        videoId: item.videoId,
        title: item.title,
        thumbnail: item.thumbnail
      });
      setPlayToast({ videoId: item.videoId, title: item.title, error: "" });
      playToastTimerRef.current = setTimeout(() => setPlayToast(null), 5000);
      if (activeTab === "url") {
        setUrlInput("");
        setUrlPreview(null);
      }
    } catch (error) {
      console.error("Could not start the selected song:", error);
      clearTimeout(playToastTimerRef.current);
      setPlayToast({ title: item.title, error: "Không thể phát bài hát. Hãy thử lại." });
      playToastTimerRef.current = setTimeout(() => setPlayToast(null), 6000);
    }
  };

  return (
    <div className={`${onBack ? "mobile-search-screen" : "ambient-card"} relative rounded-2xl p-3 md:rounded-3xl md:p-4 flex h-full flex-col shadow-xl overflow-hidden`}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Quay lại"
          className="mobile-search-back hidden min-h-11 flex-shrink-0 items-center -ml-2.5 mb-2 px-2.5 text-emerald-300 transition-opacity active:opacity-70"
        >
          <ChevronLeft className="w-7 h-7 -ml-1" strokeWidth={2.75} aria-hidden="true" />
          <span className="text-[17px] font-medium tracking-tight">Quay lại</span>
        </button>
      )}
      {/* Tab Switcher */}
      <div className="tab-frame mb-3 flex flex-shrink-0 items-stretch gap-1 rounded-xl border border-white/10 bg-slate-950/50 p-1.5 lg:gap-1.5">
        <button
          onClick={() => setActiveTab("search")}
          aria-label="Tìm kiếm bài hát"
            className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[10px] font-semibold leading-tight transition-all duration-200 md:text-xs lg:min-h-12 lg:flex-col lg:gap-1 lg:px-1 lg:py-1.5 ${
            activeTab === "search"
              ? "border border-emerald-400/30 bg-emerald-500/10 text-emerald-100 shadow-sm"
              : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span className="whitespace-nowrap text-center">Tìm kiếm</span>
        </button>

        <button
          onClick={() => setActiveTab("favorites")}
          aria-label={`${!includeKaraokeKeyword ? "Nhạc thường yêu thích" : "Bài hát yêu thích"}, ${favorites.length}`}
            className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[10px] font-semibold leading-tight transition-all duration-200 md:text-xs lg:min-h-12 lg:flex-col lg:gap-1 lg:px-1 lg:py-1.5 ${
            activeTab === "favorites"
              ? "border border-emerald-400/30 bg-emerald-500/10 text-emerald-100 shadow-sm"
              : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
          }`}
        >
          <Heart className="w-3.5 h-3.5" />
          <span className="whitespace-nowrap text-center">{!includeKaraokeKeyword ? `Nhạc thường (${favorites.length})` : `Yêu thích (${favorites.length})`}</span>
        </button>

        {canUseUrlTab && (
          <button
            onClick={() => setActiveTab("url")}
            aria-label="Dán liên kết YouTube"
            title="Dán link YouTube"
              className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[10px] font-semibold leading-tight transition-all duration-200 md:text-xs lg:min-h-12 lg:flex-col lg:gap-1 lg:px-1 lg:py-1.5 ${
              activeTab === "url"
                ? "border border-emerald-400/30 bg-emerald-500/10 text-emerald-100 shadow-sm"
                : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
            }`}
          >
            <LinkIcon className="w-3.5 h-3.5" />
            <span className="whitespace-nowrap text-center">Dán link</span>
          </button>
        )}
      </div>

      {addBlocked && (
        <div role="status" className="mb-3 flex flex-shrink-0 items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-[11px] leading-5 text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <span>{addBlockedMessage}</span>
        </div>
      )}

      {/* Tab 1: Search */}
      {activeTab === "search" && (
        <div className="song-search-tab-content flex-1 flex flex-col overflow-hidden min-h-0">
          <form onSubmit={handleSearch} className="mb-2.5 flex-shrink-0 relative">
            <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-slate-950/70 p-1 focus-within:border-emerald-400">
              <input
                id="song-search-input"
                name="songSearch"
                type="text"
                aria-label="Tìm bài hát hoặc dán liên kết YouTube"
                placeholder="Tên bài hát... hoặc dán link YouTube"
                value={searchQuery}
                onChange={(e) => {
                  searchRequestIdRef.current += 1;
                  searchControllerRef.current?.abort();
                  searchControllerRef.current = null;
                  setIsSearching(false);
                  setSuggestionsDismissed(false);
                  setSearchQuery(normalizeSearchQuery(e.target.value, includeKaraokeKeyword, true));
                  setSearchResults([]);
                  setSearchError("");
                }}
                className="min-w-0 flex-1 bg-transparent py-2 pl-2.5 pr-1 text-base text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={toggleVoiceSearch}
                disabled={isSearching || isFinalizingSpeech}
                aria-label={isFinalizingSpeech ? "Đang xử lý tìm kiếm bằng giọng nói" : isListening ? "Dừng tìm kiếm bằng giọng nói" : "Tìm kiếm bằng giọng nói"}
                title={isFinalizingSpeech ? "Đang xử lý" : isListening ? "Dừng nghe" : "Tìm kiếm bằng giọng nói"}
                className={`relative flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg transition-all duration-200 disabled:opacity-60 ${isListening && !isFinalizingSpeech ? "bg-rose-500 text-white shadow-lg shadow-rose-500/30" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}
              >
                {isListening && !isFinalizingSpeech && <span className="absolute inset-0 rounded-lg bg-red-400/50 animate-ping pointer-events-none" aria-hidden="true" />}
                {isFinalizingSpeech ? <Loader2 className="relative z-10 w-4 h-4 animate-spin" /> : <Mic className="relative z-10 w-4 h-4" />}
              </button>
              <button
                type="submit"
                aria-label="Tìm kiếm"
                disabled={isSearching || !searchQuery.trim()}
                className="ui-primary-button flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              </button>
            </div>
          </form>

          {canSearchNonKaraoke && (
            <div role="group" aria-label="Chế độ tìm kiếm" className="mb-2 flex flex-shrink-0 items-center gap-1.5">
              <span className="mr-1 text-[11px] text-slate-400">Tìm:</span>
              <button
                type="button"
                aria-pressed={includeKaraokeKeyword}
                onClick={() => handleSearchModeChange(true)}
                className={`min-h-11 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-colors ${includeKaraokeKeyword ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200" : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"}`}
              >
                Karaoke
              </button>
              <button
                type="button"
                aria-pressed={!includeKaraokeKeyword}
                onClick={() => handleSearchModeChange(false)}
                className={`min-h-11 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-colors ${!includeKaraokeKeyword ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200" : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"}`}
              >
                Không karaoke
              </button>
            </div>
          )}

          {(isListening || isFinalizingSpeech) && (
            <div role="status" aria-live="polite" aria-atomic="true" className="-mt-1 mb-2 flex items-center gap-2 rounded-lg border border-red-500/25 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-200">
              <span className="relative flex h-2.5 w-2.5 flex-shrink-0">
                {isListening && !isFinalizingSpeech && <span className="absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75 animate-ping" />}
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
              </span>
              <span className="font-semibold">{isSearching ? "Đang tìm bài..." : isFinalizingSpeech ? "Đang hoàn tất nhận diện..." : "Đang nghe bạn nói..."}</span>
              {voiceTranscript && <span className="min-w-0 truncate text-red-100/80">{voiceTranscript}</span>}
            </div>
          )}

          {suggestions.length > 0 && !isSearching && !suggestionsDismissed && (
            <div className="-mt-2 mb-2 rounded-xl border border-slate-800 bg-slate-950 overflow-hidden flex-shrink-0">
              {suggestions.map((song) => (
                <button key={song.videoId} type="button" onClick={() => { setQuerySuggestions([]); setSuggestionError(""); setSearchQuery(song.title); handleSearch(null, song.title); }} className="w-full flex items-center gap-2 p-2 text-left hover:bg-slate-800">
                  <Search className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                  <span className="text-base font-medium text-white truncate md:text-sm">{song.title}</span>
                  <span className="ml-auto text-sm text-slate-500 md:text-[11px]">Gần đây</span>
                </button>
              ))}
            </div>
          )}

          {isLoadingSuggestions && searchQuery.trim().length >= 2 && !isSearching && (
            <p className="-mt-2 mb-2 px-2 text-[11px] text-slate-500">Đang tải gợi ý...</p>
          )}
          {suggestionError && !isSearching && (
            <p className="-mt-2 mb-2 px-2 text-[11px] text-slate-500">{suggestionError}</p>
          )}

          {searchError && (
            <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300 mb-2 flex items-start gap-2 flex-shrink-0">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <p className="min-w-0 flex-1 break-words">{searchError}</p>
            </div>
          )}

          {/* Results List */}
          <div aria-busy={isSearching} className="flex-1 overflow-y-auto space-y-1.5 md:space-y-2.5 pr-0.5 md:pr-1 min-h-0">
            {isSearching && (
              <div
                role="status"
                aria-live="polite"
                aria-atomic="true"
                className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-300">
                    <span className="absolute inset-0 rounded-lg bg-emerald-400/10 animate-ping" aria-hidden="true" />
                    <Loader2 className="relative h-4 w-4 animate-spin" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-emerald-100">Đang tìm bài hát...</p>
                    <p className="mt-0.5 truncate text-[10px] text-slate-400">Ứng dụng đang tải kết quả, vui lòng chờ một chút.</p>
                  </div>
                </div>
                <div className="mt-3 space-y-2 animate-pulse" aria-hidden="true">
                  {[0, 1, 2].map((index) => (
                    <div key={index} className="flex items-center gap-2 rounded-lg border border-white/5 bg-slate-950/40 p-2">
                      <div className="h-11 w-16 flex-shrink-0 rounded-lg bg-slate-800" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="h-2.5 w-4/5 rounded-full bg-slate-700" />
                        <div className="h-2 w-2/5 rounded-full bg-slate-800" />
                      </div>
                      <div className="h-8 w-8 flex-shrink-0 rounded-lg bg-slate-800" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!searchQuery.trim() && searchResults.length === 0 && !isSearching && (
              <div className="space-y-2 pb-2">
                <div className="flex items-center gap-2 px-1 pb-1">
                  <Sparkles className="h-4 w-4 text-indigo-200" />
                  <h4 className="text-xs font-bold text-slate-200">Bài hát gợi ý</h4>
                  <span className="text-[10px] text-slate-500">Chạm để tìm ngay</span>
                </div>
                {POPULAR_KARAOKE_SEARCHES.map((title, index) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => {
                      setSearchQuery(title);
                      setSearchResults([]);
                      handleSearch(null, title);
                    }}
                    className="group flex w-full items-center gap-3 rounded-xl border border-white/5 bg-white/[0.025] p-2.5 text-left transition-colors duration-200 hover:border-indigo-300/25 hover:bg-indigo-500/[0.06]"
                  >
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-200 ring-1 ring-indigo-300/15">
                      <Music className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-300 group-hover:text-white">{title}</span>
                    <span className="text-[11px] font-semibold text-slate-400">0{index + 1}</span>
                  </button>
                ))}
              </div>
            )}

            {searchQuery.trim() && searchResults.length === 0 && !isSearching && !searchError && (
              <div className="py-6 text-center text-xs text-slate-400">
                <Sparkles className="mx-auto mb-2 h-8 w-8 text-indigo-300 opacity-45" />
                <span>Chưa có kết quả phù hợp. Thử cách tìm khác nhé.</span>
              </div>
            )}

            {!isSearching && searchResults.map((item) => {
              const isJustAdded = addedId === item.videoId;
              const isCurrentlyPlaying = currentPlayingVideoId === item.videoId;
              return (
                <div
                  key={item.videoId}
                  className="flex items-center gap-2 p-2 md:gap-2.5 md:p-2.5 lg:gap-3 lg:p-3 bg-slate-950/70 hover:bg-slate-800/80 border border-slate-800/80 rounded-xl transition mobile-video-result"
                >
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    className="w-16 h-11 md:w-20 md:h-12 lg:w-28 lg:h-16 object-cover rounded-lg flex-shrink-0 bg-slate-900 border border-slate-800"
                  />
                  <div className="min-w-0 flex-1">
                    <h4 className="text-[13px] leading-5 md:text-sm md:leading-snug font-semibold text-white line-clamp-2 break-words" title={item.title}>
                      {item.title}
                    </h4>
                    <p className="text-xs text-slate-400 truncate mt-0.5">{item.channelTitle || item.authorName}</p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(item)}
                      title={isFavorite(item.videoId) ? "Bỏ khỏi yêu thích" : "Lưu vào yêu thích trên thiết bị này"}
                      aria-label={isFavorite(item.videoId) ? "Bỏ bài hát khỏi danh sách yêu thích" : "Lưu bài hát vào danh sách yêu thích"}
                      aria-pressed={isFavorite(item.videoId)}
                      className={`favorite-toggle-button h-11 w-11 md:h-auto md:w-auto md:min-h-11 md:min-w-11 p-0 md:p-1.5 flex items-center justify-center rounded-xl transition-colors ${isFavorite(item.videoId) ? "text-emerald-300 bg-emerald-500/10" : "text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10"}`}
                    >
                      <Heart
                        key={favoritePulse?.videoId === item.videoId ? favoritePulse.token : undefined}
                        className={`favorite-heart w-4 h-4 md:w-3.5 md:h-3.5 ${isFavorite(item.videoId) ? "fill-current" : ""} ${favoritePulse?.videoId === item.videoId ? "favorite-heart-pop" : ""}`}
                      />
                    </button>
                    {isHost && (
                      <button
                        type="button"
                        onClick={() => handleDirectPlay(item)}
                        disabled={isCurrentlyPlaying}
                        title={isCurrentlyPlaying ? "Đang phát" : "Phát ngay lập tức"}
                        aria-label={isCurrentlyPlaying ? `Đang phát: ${item.title}` : `Phát ngay: ${item.title}`}
                        className={`h-11 w-11 md:h-auto md:w-auto md:min-h-11 md:min-w-11 p-0 md:p-1.5 flex items-center justify-center rounded-xl transition-colors ${isCurrentlyPlaying ? "bg-indigo-700 text-white cursor-default" : "bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25"}`}
                      >
                        {isCurrentlyPlaying
                          ? <Pause className="w-3.5 h-3.5 fill-current" />
                          : <Play className="w-3.5 h-3.5 fill-current" />}
                      </button>
                    )}
                    <button
                      onClick={() => handleAdd(item)}
                      disabled={addBlocked}
                      aria-label={`${isJustAdded ? "Đã thêm" : "Thêm vào danh sách chờ"}: ${item.title}`}
                      title={addBlocked ? addBlockedMessage : "Thêm vào danh sách chờ"}
                      className={`h-11 w-11 md:h-auto md:w-auto md:min-h-11 md:min-w-11 p-0 md:p-1.5 flex items-center justify-center rounded-xl shadow-sm transition-colors ${
                        addBlocked
                          ? "cursor-not-allowed bg-slate-700 text-slate-400"
                          : isJustAdded
                            ? "bg-emerald-500 text-slate-950"
                            : "bg-emerald-500 text-slate-950 active:scale-[0.99] hover:bg-emerald-400"
                      }`}
                    >
                      {isJustAdded ? <Check className="w-4 h-4 md:w-3.5 md:h-3.5" /> : <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === "favorites" && (
        <div className="song-search-tab-content flex-1 overflow-y-auto space-y-1.5 md:space-y-2 pr-0.5 md:pr-1 min-h-0">
          {canSearchNonKaraoke && (
            <div role="group" aria-label="Danh sách yêu thích" className="mb-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={includeKaraokeKeyword}
                onClick={() => setIncludeKaraokeKeyword(true)}
                className={`min-h-10 rounded-xl border px-2 text-xs font-semibold transition-colors ${includeKaraokeKeyword ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200" : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"}`}
              >
                Karaoke ({karaokeFavorites.favorites.length})
              </button>
              <button
                type="button"
                aria-pressed={!includeKaraokeKeyword}
                onClick={() => setIncludeKaraokeKeyword(false)}
                className={`min-h-10 rounded-xl border px-2 text-xs font-semibold transition-colors ${!includeKaraokeKeyword ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-200" : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"}`}
              >
                Nhạc thường ({nonKaraokeFavorites.favorites.length})
              </button>
            </div>
          )}
          {favorites.length === 0 ? (
            <div className="text-center py-8 text-slate-500 text-xs">
              <Heart className="w-8 h-8 mx-auto mb-2 opacity-40 text-emerald-400" />
              <p className="text-slate-300 font-semibold">Chưa có bài yêu thích</p>
              <p className="mt-1">Bấm trái tim ở bài hát để lưu trên thiết bị này.</p>
            </div>
          ) : favorites.map((item) => {
            const isJustAdded = addedId === item.videoId;
            return (
            <div key={item.videoId} className="flex items-center gap-2 p-2 md:gap-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl mobile-video-result">
              <img
                src={item.thumbnail}
                alt={item.title}
                loading="lazy"
                decoding="async"
                className="w-16 h-11 md:w-14 md:h-9 object-cover rounded-lg flex-shrink-0 bg-slate-900 border border-slate-800"
              />
              <div className="min-w-0 flex-1">
                <h4 className="text-[13px] leading-5 md:text-xs md:leading-normal font-semibold text-white line-clamp-2 md:truncate break-words" title={item.title}>
                  {item.title}
                </h4>
                <p className="text-xs md:text-[10px] text-slate-400 truncate mt-0.5">{item.authorName || "YouTube"}</p>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleFavorite(item)}
                  title="Xóa khỏi yêu thích"
                  aria-label="Xóa khỏi yêu thích"
                  aria-pressed="true"
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-emerald-300 transition-colors hover:bg-emerald-500/10 md:min-h-11 md:min-w-11"
                >
                  <Heart className="w-4 h-4 md:w-3.5 md:h-3.5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={() => handleAdd(item)}
                  disabled={addBlocked}
                  title={addBlocked ? addBlockedMessage : isJustAdded ? "Đã thêm vào danh sách chờ" : "Thêm bài yêu thích vào danh sách chờ"}
                  aria-label={isJustAdded ? "Đã thêm vào danh sách chờ" : "Thêm bài yêu thích vào danh sách chờ"}
                  className={`flex h-11 w-11 items-center justify-center rounded-xl shadow-sm transition-colors md:min-h-11 md:min-w-11 ${
                    addBlocked
                      ? "cursor-not-allowed bg-slate-700 text-slate-400"
                      : isJustAdded
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                  }`}
                >
                  {isJustAdded ? <Check className="w-4 h-4 md:w-3.5 md:h-3.5" /> : <Plus className="w-4 h-4 md:w-3.5 md:h-3.5" />}
                </button>
              </div>
            </div>
          )})}
        </div>
      )}

      {/* Tab 2: Direct URL Paste */}
      {activeTab === "url" && (
        <div className="song-search-tab-content flex-1 flex flex-col overflow-y-auto pr-1 min-h-0 space-y-3">
          <form onSubmit={handleUrlSubmit} className="flex-shrink-0">
            <div className="relative">
              <input
                id="youtube-url-input"
                name="youtubeUrl"
                type="text"
                aria-label="Liên kết YouTube"
                placeholder="Dán link (VD: youtube.com/watch?v=... hoặc youtu.be/...)"
                value={urlInput}
                onChange={handleUrlChange}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-3 pr-28 py-3 text-base text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400"
              />
              <div className="absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePasteClipboard}
                  aria-label="Dán liên kết từ clipboard"
                  title="Dán từ Clipboard"
                  className="url-clipboard-button flex min-h-9 min-w-9 items-center justify-center rounded-lg p-1 text-[10px] text-slate-400 transition hover:bg-slate-800 hover:text-white"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-emerald-300" />
                </button>
                <button
                  type="submit"
                  disabled={isResolvingUrl || !urlInput.trim()}
                  className="ui-primary-button min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 flex items-center gap-1"
                >
                  {isResolvingUrl ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <>
                      <span>Tìm</span>
                      <ArrowRight className="w-3 h-3" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </form>

          {urlError && (
            <div className="p-2.5 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-300 flex-shrink-0">
              {urlError}
            </div>
          )}

          {/* Compact, Beautiful Preview Card that is NEVER clipped or covered */}
          {urlPreview ? (
            <div className="p-3 bg-slate-950 border border-indigo-400/30 rounded-2xl space-y-3 animate-fade-in shadow-xl flex-shrink-0">
              <div className="flex items-center gap-3">
                <img
                  src={urlPreview.thumbnail}
                  alt={urlPreview.title}
                  loading="lazy"
                  decoding="async"
                  className="w-24 h-16 rounded-xl object-cover flex-shrink-0 bg-slate-900 border border-slate-800 shadow-md"
                />
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-bold text-white line-clamp-2" title={urlPreview.title}>
                    {urlPreview.title}
                  </h4>
                  <p className="text-[10px] text-indigo-200 font-medium mt-1 truncate">
                    {urlPreview.authorName || "YouTube"}
                  </p>
                </div>
              </div>

              {/* Action Buttons: Prominent and never covered */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleAdd(urlPreview)}
                  disabled={addBlocked}
                  title={addBlocked ? addBlockedMessage : "Thêm vào danh sách chờ"}
                  className={`min-h-11 flex items-center justify-center gap-1.5 text-xs font-bold py-2.5 px-3 rounded-xl transition ${addBlocked ? "cursor-not-allowed bg-slate-700 text-slate-400" : "ui-primary-button active:scale-[0.99]"}`}
                >
                  <Plus className="w-4 h-4" />
                  <span>{guestAddBlocked ? "Tạm khóa" : queueLimitReached ? "Đã đủ lượt" : "Vào danh sách"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleToggleFavorite(urlPreview)}
                  aria-pressed={isFavorite(urlPreview.videoId)}
                  className="favorite-toggle-button flex items-center justify-center gap-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-400/20 text-emerald-200 text-xs font-bold py-2.5 px-3 rounded-xl transition active:scale-95"
                >
                  <Heart
                    key={favoritePulse?.videoId === urlPreview.videoId ? favoritePulse.token : undefined}
                    className={`favorite-heart w-4 h-4 ${isFavorite(urlPreview.videoId) ? "fill-current" : ""} ${favoritePulse?.videoId === urlPreview.videoId ? "favorite-heart-pop" : ""}`}
                  />
                  <span>{isFavorite(urlPreview.videoId) ? "Đã yêu thích" : "Yêu thích"}</span>
                </button>

                {isHost && (
                  <button
                    type="button"
                    onClick={() => handleDirectPlay(urlPreview)}
                    className="min-h-11 flex items-center justify-center gap-1.5 rounded-xl border border-indigo-300/25 bg-indigo-500/10 px-3 py-2.5 text-xs font-bold text-indigo-100 transition-colors hover:bg-indigo-500/20"
                  >
                    {currentPlayingVideoId === urlPreview.videoId
                      ? <Pause className="w-4 h-4 fill-current" />
                      : <Play className="w-4 h-4 fill-current" />}
                    <span>{currentPlayingVideoId === urlPreview.videoId ? "Đang phát" : "Phát ngay"}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 text-center py-4">
              Dán link YouTube để xem trước bài hát mà không cần tìm kiếm.
            </p>
          )}
        </div>
      )}
      {addedToast && (
        <div
          role="status"
          aria-live="polite"
          className={`absolute bottom-3 left-3 right-3 z-50 flex items-center gap-3 rounded-2xl border bg-slate-900/95 p-3 shadow-2xl backdrop-blur-md sm:bottom-5 sm:left-auto sm:right-5 sm:w-[min(24rem,calc(100%-2.5rem))] ${addedToast.error ? "border-rose-400/40" : "border-emerald-400/40"}`}
        >
          <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ${addedToast.error ? "bg-rose-500/15 text-rose-300" : "bg-emerald-500/15 text-emerald-300"}`}>
            {addedToast.error
              ? <AlertCircle className="h-5 w-5" aria-hidden="true" />
              : <Check className="h-5 w-5" aria-hidden="true" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white">
              {addedToast.error || `Đã thêm vào hàng chờ${addedToast.position ? ` — vị trí số ${addedToast.position}` : ""}`}
            </p>
            <p className="truncate text-xs text-slate-300" title={addedToast.title}>{addedToast.title}</p>
          </div>
          {!addedToast.error && addedToast.queueId && (
            <button
              type="button"
              onClick={handleUndoAdd}
              disabled={isUndoingAdd}
              className="flex min-h-10 flex-shrink-0 items-center gap-1.5 rounded-xl border border-white/15 px-3 text-xs font-semibold text-white transition hover:bg-white/10 disabled:opacity-60"
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              <span>{isUndoingAdd ? "Đang hoàn tác..." : "Hoàn tác"}</span>
            </button>
          )}
        </div>
      )}
      {playToast && (
        <div
          role="status"
          aria-live="polite"
          className={`absolute bottom-3 left-3 right-3 z-50 flex items-center gap-3 rounded-2xl border bg-slate-900/95 p-3 shadow-2xl backdrop-blur-md toast-enter sm:bottom-5 sm:left-auto sm:right-5 sm:w-[min(24rem,calc(100%-2.5rem))] ${
            playToast.error ? "border-rose-400/40" : "border-emerald-400/40"
          }`}
        >
          <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ${
            playToast.error ? "bg-rose-500/15 text-rose-300" : "bg-emerald-500/15 text-emerald-300"
          }`}>
            {playToast.error
              ? <AlertCircle className="h-5 w-5" aria-hidden="true" />
              : playToast.loading
                ? <Play className="h-5 w-5 fill-current" aria-hidden="true" />
                : <Pause className="h-5 w-5 fill-current" aria-hidden="true" />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white">
              {playToast.error || (playToast.loading ? "Đang gửi lệnh phát..." : "Đã gửi lệnh phát")}
            </p>
            <p className="truncate text-xs text-slate-300" title={playToast.title}>{playToast.title}</p>
          </div>
        </div>
      )}
      {favoriteToast && (
        <div
          role="status"
          aria-live="polite"
          className={`absolute left-3 right-3 z-50 flex items-center gap-3 rounded-2xl border border-emerald-400/30 bg-slate-900/95 p-3 shadow-2xl backdrop-blur-md toast-enter sm:left-auto sm:right-5 sm:w-[min(24rem,calc(100%-2.5rem))] ${
            addedToast || playToast ? "bottom-20 sm:bottom-24" : "bottom-3 sm:bottom-5"
          }`}
        >
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-200">
            <Heart className={`h-5 w-5 ${favoriteToast.action === "added" ? "fill-current" : ""}`} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-white">
              {favoriteToast.action === "added" ? "Đã thêm vào yêu thích" : "Đã xóa khỏi yêu thích"}
            </p>
            <p className="truncate text-xs text-slate-300" title={favoriteToast.title}>{favoriteToast.title}</p>
          </div>
        </div>
      )}
      <SingerNameDialog
        isOpen={Boolean(pendingSingerSong)}
        song={pendingSingerSong}
        defaultName={defaultHostName}
        value={singerNameInput}
        onChange={setSingerNameInput}
        onSubmit={handleConfirmSingerAdd}
        onClose={handleCloseSingerDialog}
      />
    </div>
  );
});
