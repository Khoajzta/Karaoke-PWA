import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, deleteDoc, doc, onSnapshot, setDoc } from "firebase/firestore";
import { firestore } from "../firebase/firestore";

const getStorageKey = (userId, listType = "karaoke") => listType === "non-karaoke"
  ? `karaoke_favorites_non_karaoke_${userId}`
  : `karaoke_favorites_${userId}`;

const getCollection = (userId, listType) => collection(
  firestore,
  "users",
  userId,
  "favorites",
  listType,
  "items"
);

const getSongDoc = (userId, listType, videoId) => doc(
  getCollection(userId, listType),
  encodeURIComponent(videoId)
);

const readLegacyFavorites = (storageKey) => {
  try {
    const songs = JSON.parse(localStorage.getItem(storageKey) || "[]");
    return Array.isArray(songs) ? songs.filter((song) => song?.videoId && song?.title) : [];
  } catch {
    return [];
  }
};

const normalizeSong = (song, addedAt = Date.now()) => ({
  videoId: song.videoId,
  title: song.title,
  thumbnail: song.thumbnail || `https://img.youtube.com/vi/${song.videoId}/hqdefault.jpg`,
  authorName: song.authorName || song.channelTitle || "YouTube",
  addedAt: Number.isFinite(song.addedAt) ? song.addedAt : addedAt
});

const clearLegacyFavorites = (storageKey) => {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // The cloud copy remains available if this browser blocks local storage.
  }
};

export const useFavorites = (userId, listType = "karaoke") => {
  const storageKey = userId ? getStorageKey(userId, listType) : null;
  const [storedFavorites, setStoredFavorites] = useState({ key: null, songs: [] });

  useEffect(() => {
    if (!firestore || !userId || !storageKey) {
      setStoredFavorites({ key: null, songs: [] });
      return undefined;
    }

    let migrationStarted = false;
    const unsubscribe = onSnapshot(getCollection(userId, listType), (snapshot) => {
      const songs = snapshot.docs
        .map((favoriteDoc) => favoriteDoc.data())
        .filter((song) => song?.videoId && song?.title)
        .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
      setStoredFavorites({ key: storageKey, songs });

      // Move this browser's old local list after the server confirms the cloud state.
      if (snapshot.metadata.fromCache || migrationStarted) return;
      migrationStarted = true;
      const legacySongs = readLegacyFavorites(storageKey);
      if (legacySongs.length === 0) {
        clearLegacyFavorites(storageKey);
        return;
      }

      const cloudVideoIds = new Set(songs.map((song) => song.videoId));
      const songsToMigrate = legacySongs.filter((song) => !cloudVideoIds.has(song.videoId));
      Promise.all(songsToMigrate.map((song, index) => setDoc(
        getSongDoc(userId, listType, song.videoId),
        normalizeSong(song, Date.now() + index)
      )))
        .then(() => clearLegacyFavorites(storageKey))
        .catch((error) => console.warn("Could not migrate favorite songs to Firestore:", error));
    }, (error) => {
      console.warn("Could not load favorite songs from Firestore:", error);
      setStoredFavorites({ key: storageKey, songs: [] });
    });

    return unsubscribe;
  }, [listType, storageKey, userId]);

  const favorites = storedFavorites.key === storageKey ? storedFavorites.songs : [];
  const favoriteIds = useMemo(() => new Set(favorites.map((song) => song.videoId)), [favorites]);
  const isFavorite = useCallback((videoId) => favoriteIds.has(videoId), [favoriteIds]);

  const toggleFavorite = useCallback(async (song) => {
    if (!firestore || !userId || !song?.videoId || !song?.title) return;

    try {
      const songRef = getSongDoc(userId, listType, song.videoId);
      const exists = favoriteIds.has(song.videoId);
      if (exists) {
        await deleteDoc(songRef);
      } else {
        await setDoc(songRef, normalizeSong(song));
      }
    } catch (error) {
      console.warn("Could not save favorite song to Firestore:", error);
    }
  }, [favoriteIds, listType, userId]);

  return {
    favorites,
    isFavorite,
    toggleFavorite
  };
};
