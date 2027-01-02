import React, { useEffect, useRef, useState, useCallback } from "react";
import YouTube from "react-youtube";
import { 
  Play,
  Pause,
  Volume2, 
  VolumeX, 
  Maximize2,
  Minimize2,
  RotateCw,
  Expand,
  Mic2,
  VideoOff,
  Search,
  QrCode
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { getServerTime, getServerTimeOffset, rtdb, ref, update } from "../../../firebase/database";
import { getFastestPlaybackTarget, PLAYBACK_COMMAND_LEAD_MS } from "../../../utils/playbackSync";

const formatPlaybackTime = (seconds) => {
  const totalSeconds = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
};

export const KaraokePlayer = ({
  roomId,
  memberId,
  peerPositions = {},
  isHost,
  videoDisabled = false,
  playback,
  nextSongTitle,
  nextSongSinger,
  onSongEnd,
  onFullscreenChange,
  fullscreenToggleRef,
  externalPlayerRef,
  isMobileSearchOpen = false,
  onOpenSearch
}) => {
  const internalPlayerRef = useRef(null);
  const playerRef = externalPlayerRef || internalPlayerRef;
  const [playerReady, setPlayerReady] = useState(false);
  const [isMuted, setIsMuted] = useState(false); // Mặc định BẬT tiếng, member tự quyết
  const [isLocallyPaused, setIsLocallyPaused] = useState(false);
  const isLocallyPausedRef = useRef(false);
  const [currentDiff, setCurrentDiff] = useState(0);
  const [syncStatus, setSyncStatus] = useState("Đang kết nối...");
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [secondsRemaining, setSecondsRemaining] = useState(Infinity);
  const [playerCurrentTime, setPlayerCurrentTime] = useState(0);
  const [playerDuration, setPlayerDuration] = useState(0);
  const peerPositionsRef = useRef(peerPositions);
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const lastSeekTriggerRef = useRef(playback?.seekTrigger);
  peerPositionsRef.current = peerPositions;
  const lastStateRef = useRef(playback?.state || "paused");
  const playbackStartTimerRef = useRef(null);
  const playbackRecoveryTimerRef = useRef(null);
  const visibilityRecoveryTimerRef = useRef(null);
  const autoplayCheckTimerRef = useRef(null);
  const hostDurationWriteRef = useRef(null);
  const lastSyncSeekAtRef = useRef(0);
  const visibilityResumeUntilRef = useRef(0);

  // Fullscreen & Orientation state for Member
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showChooseSongPrompt, setShowChooseSongPrompt] = useState(false);
  const promptRef = useRef(null);
  const [isRotated, setIsRotated] = useState(false);
  const [autoFullscreenEnabled, setAutoFullscreenEnabled] = useState(true);
  const [localQRVisibleOverride, setLocalQRVisibleOverride] = useState(null);
  const [fullscreenQRSize, setFullscreenQRSize] = useState(() => window.innerWidth < 640 ? 45 : 152);
  const [isFullscreenQRMenuOpen, setIsFullscreenQRMenuOpen] = useState(false);
  const lastVideoIdRef = useRef(playback?.videoId);

  useEffect(() => {
    setLocalQRVisibleOverride(null);
  }, [playback?.showFullscreenQR]);

  const showFullscreenQR = localQRVisibleOverride !== null
    ? localQRVisibleOverride
    : playback?.showFullscreenQR !== false;

  const handleToggleFullscreenQR = () => {
    const nextVisible = !showFullscreenQR;
    setIsFullscreenQRMenuOpen(false);
    if (isHost && roomId) {
      setLocalQRVisibleOverride(null);
      update(ref(rtdb, `rooms/${roomId}/playback`), {
        showFullscreenQR: nextVisible
      }).catch((error) => console.warn("Could not toggle fullscreen QR:", error));
    } else {
      setLocalQRVisibleOverride(nextVisible);
    }
  };

  useEffect(() => {
    if (!isFullscreen) setIsFullscreenQRMenuOpen(false);
  }, [isFullscreen]);

  useEffect(() => {
    if (playback?.videoId) setShowChooseSongPrompt(false);
    setPlayerCurrentTime(0);
    setPlayerDuration(0);
    setPlaybackBlocked(false);
  }, [playback?.videoId]);

  useEffect(() => {
    if (!nextSongTitle) return;
    setShowChooseSongPrompt(false);
  }, [nextSongTitle]);

  useEffect(() => {
    if (!isFullscreen || !showChooseSongPrompt || playback?.state === "playing" || nextSongTitle || !promptRef.current) return;
    const node = promptRef.current;
    let x = Math.random() * Math.max(1, window.innerWidth - node.offsetWidth);
    let y = Math.random() * Math.max(1, window.innerHeight - node.offsetHeight);
    let vx = (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 2);
    let vy = (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 2);
    let frame;
    const move = () => {
      const maxX = Math.max(0, window.innerWidth - node.offsetWidth);
      const maxY = Math.max(0, window.innerHeight - node.offsetHeight);
      x += vx;
      y += vy;
      if (x <= 0 || x >= maxX) { vx *= -1; x = Math.max(0, Math.min(maxX, x)); vy += (Math.random() - 0.5) * 0.8; }
      if (y <= 0 || y >= maxY) { vy *= -1; y = Math.max(0, Math.min(maxY, y)); vx += (Math.random() - 0.5) * 0.8; }
      node.style.transform = `translate(${x}px, ${y}px)`;
      frame = requestAnimationFrame(move);
    };
    node.style.transform = `translate(${x}px, ${y}px)`;
    frame = requestAnimationFrame(move);
    return () => cancelAnimationFrame(frame);
  }, [isFullscreen, showChooseSongPrompt, playback?.state, nextSongTitle]);

  // Notify parent component about fullscreen state to hide header
  useEffect(() => {
    if (onFullscreenChange) {
      onFullscreenChange(isFullscreen);
    }
  }, [isFullscreen, onFullscreenChange]);

  // Helper to verify that YouTube internal iframe is completely mounted and safe to interact with
  const isPlayerUsable = useCallback((player) => {
    try {
      return Boolean(
        player &&
        typeof player.getIframe === "function" &&
        player.getIframe() &&
        typeof player.pauseVideo === "function"
      );
    } catch (e) {
      return false;
    }
  }, []);

  // Safe caller to prevent YouTube www-widgetapi.js from throwing uncaught TypeError
  const safeCall = useCallback((action) => {
    try {
      const p = playerRef.current;
      if (isPlayerUsable(p)) {
        return action(p);
      }
    } catch (err) {
      console.warn("YouTube safeCall handled error:", err);
    }
  }, [isPlayerUsable]);

  const scheduleAutoplayCheck = useCallback((expectedVideoId) => {
    if (isHost) return;
    if (autoplayCheckTimerRef.current) clearTimeout(autoplayCheckTimerRef.current);
    autoplayCheckTimerRef.current = setTimeout(() => {
      autoplayCheckTimerRef.current = null;
      const latestPlayback = playbackRef.current;
      if (isLocallyPausedRef.current) return;
      if (document.visibilityState !== "visible") return;
      if (latestPlayback?.state !== "playing" || latestPlayback?.videoId !== expectedVideoId) return;
      if (Number.isFinite(latestPlayback.anchorServerTime) && getServerTime() < latestPlayback.anchorServerTime) return;

      safeCall((player) => {
        const state = player.getPlayerState?.();
        // 1 = playing, 3 = buffering
        if (state !== 1 && state !== 3) {
          setPlaybackBlocked(true);
          setSyncStatus("Chạm để phát video cùng phòng");
        }
      });
    }, 1200);
  }, [isHost, safeCall]);

  const applySharedPlayback = useCallback(() => {
    if (playbackStartTimerRef.current) {
      clearTimeout(playbackStartTimerRef.current);
      playbackStartTimerRef.current = null;
    }

    safeCall((player) => {
      const latestPlayback = playbackRef.current;
      if (latestPlayback?.state !== "playing") return;
      if (isLocallyPausedRef.current) {
        player.pauseVideo();
        return;
      }
      const anchor = latestPlayback.anchorServerTime;
      const delay = Number.isFinite(anchor) ? anchor - getServerTime() : 0;
      const commandDelay = Math.max(0, delay - (isHost ? PLAYBACK_COMMAND_LEAD_MS : 0));

      if (delay > 0) {
        player.pauseVideo();
        const startAt = Number.isFinite(latestPlayback?.pausedAt)
          ? Math.max(0, latestPlayback.pausedAt)
          : 0;
        player.seekTo(startAt, true);
        playbackStartTimerRef.current = setTimeout(() => {
          safeCall((readyPlayer) => {
            if (isLocallyPausedRef.current || playbackRef.current?.state !== "playing") {
              readyPlayer.pauseVideo();
              return;
            }
            readyPlayer.playVideo();
            scheduleAutoplayCheck(playbackRef.current?.videoId);
          });
          playbackStartTimerRef.current = null;
        }, commandDelay);
        return;
      }

      if (Number.isFinite(anchor)) {
        player.seekTo(Math.max(0, (getServerTime() - anchor) / 1000), true);
      }
      player.playVideo();
      scheduleAutoplayCheck(latestPlayback.videoId);
    });
  }, [playback?.state, playback?.anchorServerTime, playback?.pausedAt, isHost, safeCall, scheduleAutoplayCheck]);

  const handleSyncThisDevice = () => {
    if (isHost || !playback?.videoId) return;

    safeCall((player) => {
      const currentTime = player.getCurrentTime();
      const safeCurrentTime = Number.isFinite(currentTime) ? currentTime : 0;

      const currentServerTime = getServerTime();
      const targetTime = playback.state === "playing"
        ? getFastestPlaybackTarget({
            currentServerTime,
            anchorServerTime: playback.anchorServerTime,
            currentTime: safeCurrentTime,
            videoId: playback.videoId,
            seekTrigger: playback.seekTrigger,
            peerPositions: peerPositionsRef.current
          })
        : Number.isFinite(playback.pausedAt)
          ? Math.max(0, playback.pausedAt)
          : safeCurrentTime;

      player.seekTo(targetTime, true);
      if (playback.state === "playing" && !isLocallyPausedRef.current) {
        setPlaybackBlocked(false);
        player.playVideo();
      }
      lastSyncSeekAtRef.current = Date.now();
      setCurrentDiff(targetTime - safeCurrentTime);
      setSyncStatus(isLocallyPausedRef.current
        ? "Đã căn vị trí; thiết bị vẫn tạm dừng"
        : "Đã đồng bộ thiết bị này");
    });
  };

  const handleUnlockPlayback = () => {
    if (isHost || !playback?.videoId) return;
    setPlaybackBlocked(false);
    isLocallyPausedRef.current = false;
    setIsLocallyPaused(false);

    safeCall((player) => {
      const currentTime = player.getCurrentTime();
      const safeCurrentTime = Number.isFinite(currentTime) ? currentTime : 0;
      const currentServerTime = getServerTime();
      const targetTime = getFastestPlaybackTarget({
        currentServerTime,
        anchorServerTime: playback.anchorServerTime,
        currentTime: safeCurrentTime,
        videoId: playback.videoId,
        seekTrigger: playback.seekTrigger,
        peerPositions: peerPositionsRef.current
      });

      if (playback.memberMuted || hostVolume === 0) {
        player.mute();
        setIsMuted(true);
      } else {
        player.setVolume(hostVolume);
        player.unMute();
        setIsMuted(false);
      }

      player.seekTo(targetTime, true);
      player.playVideo();
      lastSyncSeekAtRef.current = Date.now();
      setCurrentDiff(targetTime - safeCurrentTime);
      setSyncStatus("Đã phát và đồng bộ với phòng");
    });
  };

  const publishHostDuration = useCallback((player) => {
    if (!isHost || !roomId || !playback?.videoId || !player) return;

    try {
      const currentVideoId = player.getVideoData?.()?.video_id;
      if (currentVideoId !== playback.videoId) return;

      const rawDuration = player.getDuration?.();
      if (!Number.isFinite(rawDuration) || rawDuration <= 0) return;

      const duration = Math.round(rawDuration * 1000) / 1000;
      if (Number.isFinite(playback.duration) && Math.abs(playback.duration - duration) < 0.5) return;

      const playbackVersion = playback.advanceToken || playback.anchorServerTime || "initial";
      const writeKey = `${playback.videoId}:${playbackVersion}:${duration}`;
      if (hostDurationWriteRef.current === writeKey) return;

      hostDurationWriteRef.current = writeKey;
      update(ref(rtdb, `rooms/${roomId}/playback`), { duration }).catch((error) => {
        if (hostDurationWriteRef.current === writeKey) hostDurationWriteRef.current = null;
        console.warn("Could not publish the current video duration:", error);
      });
    } catch {
      // The YouTube iframe may not have loaded its video metadata yet.
    }
  }, [isHost, roomId, playback?.videoId, playback?.duration, playback?.advanceToken, playback?.anchorServerTime]);

  useEffect(() => {
    if (!isHost || !playerReady || !playback?.videoId) return undefined;

    const publishDuration = () => safeCall(publishHostDuration);
    publishDuration();
    const interval = setInterval(publishDuration, 1000);
    return () => clearInterval(interval);
  }, [isHost, playerReady, playback?.videoId, publishHostDuration, safeCall]);

  const handleToggleLocalPlayback = () => {
    if (isHost || !playback?.videoId || playback?.state !== "playing") return;

    safeCall((player) => {
      if (!isLocallyPausedRef.current) {
        [playbackStartTimerRef, playbackRecoveryTimerRef, visibilityRecoveryTimerRef].forEach((timerRef) => {
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = null;
        });
        isLocallyPausedRef.current = true;
        setIsLocallyPaused(true);
        lastSyncSeekAtRef.current = Date.now();
        player.pauseVideo();
        setSyncStatus("Tạm dừng trên thiết bị này");
        return;
      }

      const currentTime = player.getCurrentTime();
      const currentServerTime = getServerTime();
      const targetTime = getFastestPlaybackTarget({
        currentServerTime,
        anchorServerTime: playback.anchorServerTime,
        currentTime: Number.isFinite(currentTime) ? currentTime : 0,
        videoId: playback.videoId,
        seekTrigger: playback.seekTrigger,
        peerPositions: peerPositionsRef.current
      });

      player.seekTo(targetTime, true);
      isLocallyPausedRef.current = false;
      setIsLocallyPaused(false);
      setPlaybackBlocked(false);
      lastSyncSeekAtRef.current = Date.now();
      player.playVideo();
      setCurrentDiff(targetTime - (Number.isFinite(currentTime) ? currentTime : targetTime));
      setSyncStatus("Đã tiếp tục và đồng bộ với thiết bị nhanh nhất");
    });
  };

  useEffect(() => () => {
    if (playbackStartTimerRef.current) clearTimeout(playbackStartTimerRef.current);
    if (playbackRecoveryTimerRef.current) clearTimeout(playbackRecoveryTimerRef.current);
    if (visibilityRecoveryTimerRef.current) clearTimeout(visibilityRecoveryTimerRef.current);
    if (autoplayCheckTimerRef.current) clearTimeout(autoplayCheckTimerRef.current);
  }, []);

  // Mobile browsers can freeze the YouTube iframe while the app is in the
  // background. Re-align after it becomes visible, then retry once the iframe
  // has had more time to resume.
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (videoDisabled) return;
      if (document.visibilityState !== "visible") {
        if (visibilityRecoveryTimerRef.current) clearTimeout(visibilityRecoveryTimerRef.current);
        visibilityRecoveryTimerRef.current = null;
        return;
      }
      if (!playback?.videoId) return;

      if (visibilityRecoveryTimerRef.current) clearTimeout(visibilityRecoveryTimerRef.current);
      const resumedAt = Date.now();
      visibilityResumeUntilRef.current = resumedAt + 2500;
      const syncAfterResume = () => {
        if (document.visibilityState !== "visible") return;
        safeCall((player) => {
          if (playback?.state !== "playing") {
            player.pauseVideo();
            if (playback?.state === "paused" && Number.isFinite(playback?.pausedAt)) {
              const currentTime = player.getCurrentTime();
              const difference = playback.pausedAt - currentTime;
              if (Number.isFinite(currentTime) && Math.abs(difference) > 0.75) {
                player.seekTo(playback.pausedAt, true);
                lastSyncSeekAtRef.current = Date.now();
              }
            }
            return;
          }

          if (isLocallyPausedRef.current) return;

          const currentTime = player.getCurrentTime();
          if (!Number.isFinite(currentTime)) return;

          const currentServerTime = getServerTime();
          const targetTime = getFastestPlaybackTarget({
            currentServerTime,
            anchorServerTime: playback.anchorServerTime,
            currentTime,
            videoId: playback.videoId,
            seekTrigger: playback.seekTrigger,
            peerPositions: peerPositionsRef.current
          });
          const difference = targetTime - currentTime;
          setCurrentDiff(difference);

          if (difference > 0.75) {
            player.seekTo(targetTime, true);
            lastSyncSeekAtRef.current = Date.now();
            setSyncStatus("Đã đồng bộ sau khi quay lại app");
          }
          if (player.getPlayerState() !== 1) player.playVideo();
        });
      };
      visibilityRecoveryTimerRef.current = setTimeout(() => {
        syncAfterResume();
        visibilityRecoveryTimerRef.current = setTimeout(() => {
          visibilityRecoveryTimerRef.current = null;
          syncAfterResume();
        }, 1400);
      }, 600);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pageshow", handleVisibilityChange);
    window.addEventListener("focus", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pageshow", handleVisibilityChange);
      window.removeEventListener("focus", handleVisibilityChange);
      if (visibilityRecoveryTimerRef.current) clearTimeout(visibilityRecoveryTimerRef.current);
      visibilityRecoveryTimerRef.current = null;
    };
  }, [playback?.state, playback?.pausedAt, playback?.anchorServerTime, playback?.videoId, playback?.seekTrigger, safeCall, videoDisabled]);

  useEffect(() => {
    if (!playback?.videoId || !playerReady) {
      setSecondsRemaining(Infinity);
      return;
    }

    const updateRemaining = () => {
      safeCall((player) => {
        const duration = player.getDuration();
        const currentTime = player.getCurrentTime();
        if (Number.isFinite(duration) && duration > 0) {
          setPlayerDuration(duration);
        }
        if (Number.isFinite(currentTime) && currentTime >= 0) {
          setPlayerCurrentTime(currentTime);
          setSecondsRemaining(
            playback?.state === "playing" && Number.isFinite(duration) && duration > 0
              ? Math.max(0, duration - currentTime)
              : Infinity
          );
        }
      });
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 500);
    return () => clearInterval(timer);
  }, [playback?.videoId, playback?.state, playerReady, safeCall]);

  const isPreparingCurrentSong = playback?.state === "playing" &&
    Number.isFinite(playback?.anchorServerTime) && getServerTime() < playback.anchorServerTime;
  const titleToDisplay = playback?.state === "playing"
    ? (isPreparingCurrentSong ? playback?.title : secondsRemaining <= 10 ? nextSongTitle : "")
    : playback?.title;
  const isUpcomingSongNotice = playback?.state === "playing" && !isPreparingCurrentSong &&
    secondsRemaining <= 10 && Boolean(nextSongTitle);
  const shouldShowChooseSongPrompt = showChooseSongPrompt && playback?.state !== "playing" && !nextSongTitle;
  const formattedCurrentTime = formatPlaybackTime(playerCurrentTime);
  const formattedDuration = formatPlaybackTime(playerDuration);
  const progressPercent = playerDuration > 0
    ? Math.min(100, Math.max(0, (playerCurrentTime / playerDuration) * 100))
    : 0;

  // Keep track of playback state
  useEffect(() => {
    const previousState = lastStateRef.current;
    if (playback?.state === "playing") {
      setShowChooseSongPrompt(false);
    } else if (previousState === "playing" && playback?.state === "idle" && !playback?.videoId) {
      setShowChooseSongPrompt(true);
    }
    lastStateRef.current = playback?.state || "paused";
  }, [playback?.state, playback?.videoId]);

  useEffect(() => {
    if (playback?.state === "playing") return;
    setPlaybackBlocked(false);
    if (!isLocallyPausedRef.current) return;
    isLocallyPausedRef.current = false;
    setIsLocallyPaused(false);
  }, [playback?.state]);

  const enterLandscapeFullscreen = async () => {
    setIsFullscreen(true);
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch (e) {}

    if (window.innerHeight > window.innerWidth) {
      const locked = await tryLockLandscape();
      setIsRotated(!locked);
    } else {
      setIsRotated(false);
    }
  };

  // Watch for phone physical rotation (resize / orientation change)
  useEffect(() => {
    const handleOrientation = () => {
      if (window.innerWidth > window.innerHeight) {
        setIsRotated(false); // Physically landscape, no CSS rotation needed
      }
    };
    window.addEventListener("resize", handleOrientation);
    window.addEventListener("orientationchange", handleOrientation);
    return () => {
      window.removeEventListener("resize", handleOrientation);
      window.removeEventListener("orientationchange", handleOrientation);
    };
  }, []);

  // ==========================================
  // AUTO FULLSCREEN ON NEW SONG FOR MEMBER
  // ==========================================
  useEffect(() => {
    if (isHost) return; // Only members use auto-fullscreen
    if (videoDisabled) {
      lastVideoIdRef.current = playback?.videoId;
      return;
    }
    if (!playback?.videoId) return;

    // Detect when videoId changes
    if (lastVideoIdRef.current && playback.videoId !== lastVideoIdRef.current) {
      lastVideoIdRef.current = playback.videoId;
      if (autoFullscreenEnabled && !isMobileSearchOpen) {
        enterLandscapeFullscreen();
      }
    } else if (!lastVideoIdRef.current) {
      lastVideoIdRef.current = playback.videoId;
    }
  }, [playback?.videoId, isHost, videoDisabled, autoFullscreenEnabled, isMobileSearchOpen]);

  // Report each active player's position so every device can follow the one
  // furthest ahead. The room presence effect removes this data on disconnect.
  useEffect(() => {
    if (!roomId || !memberId || !playerReady || !playback?.videoId || isLocallyPaused) return;

    const reportPosition = () => {
      if (isLocallyPausedRef.current) return;
      if (playback?.state !== "playing") return;
      if (playback?.anchorServerTime && getServerTime() < playback.anchorServerTime) return;
      if (playback?.seekTrigger && getServerTime() - playback.seekTrigger < 700) return;
      const currentTime = safeCall((player) => player.getCurrentTime());
      if (!Number.isFinite(currentTime)) return;

      update(ref(rtdb, `rooms/${roomId}/members/${memberId}/playbackPosition`), {
        videoId: playback.videoId,
        seconds: Math.max(0, currentTime),
        reportedAt: getServerTime(),
        seekTrigger: playback.seekTrigger || 0
      }).catch((error) => console.warn("Playback position report failed:", error));
    };

    reportPosition();
    const interval = setInterval(reportPosition, 1000);
    return () => clearInterval(interval);
  }, [roomId, memberId, playerReady, playback?.videoId, playback?.state, isLocallyPaused, safeCall]);

  // ==========================================
  // HOST REMOTE FULLSCREEN COMMAND LISTENER
  // ==========================================
  const lastRemoteTriggerRef = useRef(playback?.memberFullscreenTrigger);

  useEffect(() => {
    if (isHost) return; // Only Member reacts to Host's remote command
    if (videoDisabled) {
      lastRemoteTriggerRef.current = playback?.memberFullscreenTrigger;
      return;
    }
    if (playback?.memberFullscreenTrigger && playback.memberFullscreenTrigger !== lastRemoteTriggerRef.current) {
      lastRemoteTriggerRef.current = playback.memberFullscreenTrigger;
      if (playback.memberFullscreen) {
        if (isMobileSearchOpen) return;
        enterLandscapeFullscreen();
      } else {
        setIsFullscreen(false);
        setIsRotated(false);
        unlockOrientation();
        try {
          if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
          }
        } catch (e) {}
      }
    }
  }, [playback?.memberFullscreenTrigger, playback?.memberFullscreen, isHost, isMobileSearchOpen, videoDisabled]);

  // ==========================================
  // HOST REMOTE MUTE / UNMUTE LISTENER
  // ==========================================
  const tryLockLandscape = async () => {
    try {
      if (window.screen?.orientation?.lock) {
        await window.screen.orientation.lock("landscape");
        return true;
      }
    } catch {}
    return false;
  };

  const unlockOrientation = () => {
    try {
      window.screen?.orientation?.unlock?.();
    } catch {}
  };

  const handleToggleRotate = async () => {
    if (isRotated) {
      setIsRotated(false);
      unlockOrientation();
      return;
    }
    const locked = await tryLockLandscape();
    if (locked) {
      setIsRotated(false);
    } else {
      setIsRotated(true);
    }
  };

  // Handle Fullscreen toggle
  const toggleFullscreen = () => {
    if (isFullscreen) {
      setIsFullscreen(false);
      setIsRotated(false);
      unlockOrientation();
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      } catch (e) {}
    } else {
      enterLandscapeFullscreen();
    }
  };

  useEffect(() => {
    if (!videoDisabled || isHost || !isFullscreen) return;
    setIsFullscreen(false);
    setIsRotated(false);
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    } catch (e) {}
  }, [videoDisabled, isHost, isFullscreen]);

  useEffect(() => {
    if (!videoDisabled || isHost) return;
    if (playbackStartTimerRef.current) clearTimeout(playbackStartTimerRef.current);
    if (playbackRecoveryTimerRef.current) clearTimeout(playbackRecoveryTimerRef.current);
    if (visibilityRecoveryTimerRef.current) clearTimeout(visibilityRecoveryTimerRef.current);
    if (autoplayCheckTimerRef.current) clearTimeout(autoplayCheckTimerRef.current);
    playbackStartTimerRef.current = null;
    playbackRecoveryTimerRef.current = null;
    visibilityRecoveryTimerRef.current = null;
    autoplayCheckTimerRef.current = null;
    playerRef.current = null;
    setPlaybackBlocked(false);
    setPlayerReady(false);
    setSecondsRemaining(Infinity);
    setPlayerCurrentTime(0);
    setPlayerDuration(0);
  }, [videoDisabled, isHost]);

  useEffect(() => {
    if (!fullscreenToggleRef) return undefined;
    fullscreenToggleRef.current = toggleFullscreen;
    return () => {
      if (fullscreenToggleRef.current === toggleFullscreen) fullscreenToggleRef.current = null;
    };
  }, [fullscreenToggleRef, isFullscreen]);

  // Request Native Browser Fullscreen on user click
  const requestNativeFullscreen = () => {
    try {
      const el = document.documentElement;
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {});
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } catch (e) {
      console.warn("Native fullscreen request error:", e);
    }
  };

  // Listen to native exit fullscreen (e.g. user pressed ESC or swipe)
  useEffect(() => {
    const handleNativeFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        // Native exited, keep theater mode or update
      }
    };
    document.addEventListener("fullscreenchange", handleNativeFsChange);
    return () => document.removeEventListener("fullscreenchange", handleNativeFsChange);
  }, [isFullscreen]);

  // YouTube player onReady handler
  const handleReady = (event) => {
    const player = event.target;
    playerRef.current = player;
    setPlayerReady(true);

    // Give YouTube Iframe API 150ms to finish DOM binding before sending postMessages
    setTimeout(() => {
      safeCall((p) => {
        const latestPlayback = playbackRef.current;
        publishHostDuration(p);

        // Luôn bật tiếng khi video sẵn sàng — member tự mute nếu muốn
        if (!isHost) {
          p.setVolume(hostVolume);
          if (latestPlayback?.memberMuted || hostVolume === 0) {
            p.mute();
            setIsMuted(true);
          } else {
            p.unMute();
            setIsMuted(false);
          }
        }

        // Apply current playback state right away
        if (latestPlayback?.state === "playing") {
          setIsLocallyPaused(false);
          isLocallyPausedRef.current = false;
          applySharedPlayback();
        } else if (latestPlayback?.state === "paused" || latestPlayback?.state === "idle") {
          p.pauseVideo();
          if (latestPlayback?.state === "paused" && typeof latestPlayback.pausedAt === "number") {
            p.seekTo(latestPlayback.pausedAt, true);
          }
        }
      });
    }, 150);
  };

  // Toggle local mute
  const toggleMute = () => {
    safeCall((p) => {
      if (isMuted) {
        p.unMute();
        setIsMuted(false);
      } else {
        p.mute();
        setIsMuted(true);
      }
    });
  };

  // Listen to remote playback state changes (for Member & Host)
  useEffect(() => {
    if (!playerReady || !playback) return;

    if (playback.state !== "playing" && playbackStartTimerRef.current) {
      clearTimeout(playbackStartTimerRef.current);
      playbackStartTimerRef.current = null;
    }

    safeCall((player) => {
      if (playback.state === "idle") {
        player.pauseVideo();
        setSyncStatus("Chờ bài mới");
      } else if (playback.state === "paused") {
        player.pauseVideo();
        if (typeof playback.pausedAt === "number") {
          const current = player.getCurrentTime();
          if (typeof current === "number" && Math.abs(current - playback.pausedAt) > 0.3) {
            player.seekTo(playback.pausedAt, true);
          }
        }
        setSyncStatus("Tạm dừng");
      } else if (playback.state === "playing") {
        if (isLocallyPausedRef.current) {
          player.pauseVideo();
          setSyncStatus("Tạm dừng trên thiết bị này");
          return;
        }
        applySharedPlayback();
        setSyncStatus("Đang căn cho khớp...");
      }
    });
  }, [playback?.state, playback?.pausedAt, playback?.anchorServerTime, playback?.videoId, playerReady, safeCall, applySharedPlayback]);

  const hostVolume = Number.isFinite(Number(peerPositions?.[memberId]?.hostVolume))
    ? Math.max(0, Math.min(100, Number(peerPositions[memberId].hostVolume)))
    : 100;

  useEffect(() => {
    if (isHost || !playerReady) return;
    safeCall((player) => {
      player.setVolume(hostVolume);
      if (playback?.memberMuted || hostVolume === 0) {
        player.mute();
        setIsMuted(true);
      } else {
        player.unMute();
        setIsMuted(false);
      }
    });
  }, [hostVolume, playback?.memberMuted, isHost, playerReady, safeCall]);

  // A member may finish loading the YouTube iframe after the room is already
  // playing. Recheck the current room position after the iframe settles so a
  // late joiner can catch up to the furthest active device without host input.
  useEffect(() => {
    if (isHost || isLocallyPaused || !playerReady || playback?.state !== "playing" || !playback?.videoId) return undefined;

    const alignToRoom = () => {
      if (document.visibilityState !== "visible") return;
      safeCall((player) => {
        const currentTime = player.getCurrentTime();
        if (!Number.isFinite(currentTime)) return;

        const currentServerTime = getServerTime();
        if (Number.isFinite(playback.anchorServerTime) && currentServerTime < playback.anchorServerTime) return;
        const targetTime = getFastestPlaybackTarget({
          currentServerTime,
          anchorServerTime: playback.anchorServerTime,
          currentTime,
          videoId: playback.videoId,
          seekTrigger: playback.seekTrigger,
          peerPositions: peerPositionsRef.current
        });
        const diff = targetTime - currentTime;
        setCurrentDiff(diff);

        if (diff > 0.75) {
          player.seekTo(targetTime, true);
          lastSyncSeekAtRef.current = Date.now();
          setSyncStatus("Đã đồng bộ với phòng");
        }
      });
    };

    const timers = [900, 2200].map((delay) => setTimeout(alignToRoom, delay));
    return () => timers.forEach(clearTimeout);
  }, [isHost, isLocallyPaused, playerReady, playback?.state, playback?.videoId, playback?.anchorServerTime, playback?.seekTrigger, safeCall]);

  // An explicit host seek is intentional, so reset every device to that point.
  useEffect(() => {
    if (!playerReady || !playback?.seekTrigger || playback.seekTrigger === lastSeekTriggerRef.current) return;
    lastSeekTriggerRef.current = playback.seekTrigger;

    safeCall((player) => {
      const target = playback.state === "playing" && playback.anchorServerTime
        ? Math.max(0, (getServerTime() - playback.anchorServerTime) / 1000)
        : Math.max(0, playback.pausedAt || 0);
      player.seekTo(target, true);
    });
  }, [playerReady, playback?.seekTrigger, playback?.state, playback?.anchorServerTime, playback?.pausedAt, safeCall]);

  // ==========================================
  // Members follow the furthest active position. The host stays untouched so
  // participant drift never makes the main display seek or stutter.
  // ==========================================
  useEffect(() => {
    if (isHost || !playerReady || isLocallyPaused) return;

    const interval = setInterval(() => {
      if (document.visibilityState !== "visible" || isLocallyPausedRef.current) return;

      safeCall((player) => {
        if (playback?.state !== "playing" || !playback.anchorServerTime) {
          return;
        }

        const currentServerTime = getServerTime();
        if (currentServerTime < playback.anchorServerTime) {
          player.pauseVideo();
          player.seekTo(0, true);
          return;
        }

        // Calculate target time from the shared start point.
        const currentTime = player.getCurrentTime();

        if (typeof currentTime !== "number" || isNaN(currentTime)) return;

        const targetTime = getFastestPlaybackTarget({
          currentServerTime,
          anchorServerTime: playback.anchorServerTime,
          currentTime,
          videoId: playback.videoId,
          seekTrigger: playback.seekTrigger,
          peerPositions: peerPositionsRef.current
        });

        const diff = targetTime - currentTime;
        setCurrentDiff(diff);

        // Correct measurable drift while leaving a short settling period after
        // each seek so small timing differences do not trigger constant jumps.
        const now = Date.now();
        const playerState = player.getPlayerState?.();
        if (playerState === 1) {
          setPlaybackBlocked(false);
        }
        if (diff > 1.5 && now - lastSyncSeekAtRef.current > 4000) {
          player.seekTo(targetTime, true);
          if (playerState !== 1 && playerState !== 3 && !playbackBlocked) {
            player.playVideo();
            scheduleAutoplayCheck(playback.videoId);
          }
          lastSyncSeekAtRef.current = now;
          setSyncStatus("Đã căn lại video");
        } else if (playerState !== 1 && playerState !== 3 && !playbackBlocked && now - lastSyncSeekAtRef.current > 4000) {
          player.playVideo();
          scheduleAutoplayCheck(playback.videoId);
          lastSyncSeekAtRef.current = now;
          setSyncStatus("Đang thử phát lại...");
        } else if (!playbackBlocked) {
          setSyncStatus("Đang căn lại thời gian phát");
        }
      });
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, [isHost, isLocallyPaused, playerReady, playback?.state, playback?.anchorServerTime, playback?.videoId, playback?.seekTrigger, playbackBlocked, scheduleAutoplayCheck, safeCall]);

  // Handle Video Ended
  const handleEnd = () => {
    if (onSongEnd && playback?.videoId) {
      setShowChooseSongPrompt(true);
      const endedAt = safeCall((player) => player.getCurrentTime());
      // The player has already ended naturally. Pausing again on a guest can
      // race with the next video loading and briefly stop that new video.
      if (isHost) safeCall((player) => player.pauseVideo());
      onSongEnd(
        typeof endedAt === "number" && Number.isFinite(endedAt) ? endedAt : undefined,
        playback.videoId
      );
    }
  };

  // A new video can load after the room update has already triggered the first
  // play/seek calls. If YouTube reports it paused or cued, retry against the
  // current shared anchor once the iframe has had time to load the new video.
  const handlePlayerStateChange = (event) => {
    if (isHost) {
      publishHostDuration(event.target);
    }
    if (isLocallyPausedRef.current || playback?.state !== "playing") return;

    const playerState = event.data;
    if (playerState === 3) {
      if (autoplayCheckTimerRef.current) {
        clearTimeout(autoplayCheckTimerRef.current);
        autoplayCheckTimerRef.current = null;
      }
      return;
    }
    if (playerState === 1) {
      if (autoplayCheckTimerRef.current) {
        clearTimeout(autoplayCheckTimerRef.current);
        autoplayCheckTimerRef.current = null;
      }
      setPlaybackBlocked(false);
      if (playbackRecoveryTimerRef.current) {
        clearTimeout(playbackRecoveryTimerRef.current);
        playbackRecoveryTimerRef.current = null;
      }

      // A stale autoplay or a late YouTube callback must not start the next
      // song before the room's shared start time.
      if (Number.isFinite(playback.anchorServerTime) && getServerTime() < playback.anchorServerTime) {
        safeCall((player) => {
          player.pauseVideo();
          player.seekTo(Math.max(0, playback.pausedAt || 0), true);
        });
        applySharedPlayback();
      }
      return;
    }

    if (playbackRecoveryTimerRef.current) clearTimeout(playbackRecoveryTimerRef.current);
    const expectedVideoId = playback.videoId;
    const recoverPlayback = () => {
      playbackRecoveryTimerRef.current = null;
      if (document.visibilityState !== "visible") return;
      if (isLocallyPausedRef.current) return;
      if (playback?.state !== "playing" || playback?.videoId !== expectedVideoId) return;

      safeCall((player) => {
        const nowServer = getServerTime();
        if (player.getPlayerState() === 1) {
          if (Number.isFinite(playback.anchorServerTime) && nowServer < playback.anchorServerTime) {
            player.pauseVideo();
            player.seekTo(Math.max(0, playback.pausedAt || 0), true);
            applySharedPlayback();
          }
          return;
        }
        if (Number.isFinite(playback.anchorServerTime) && nowServer < playback.anchorServerTime) {
          playbackRecoveryTimerRef.current = setTimeout(
            recoverPlayback,
            playback.anchorServerTime - nowServer
          );
          return;
        }
        if (Date.now() < visibilityResumeUntilRef.current) {
          player.playVideo();
          return;
        }
        const currentTime = player.getCurrentTime();
        const target = getFastestPlaybackTarget({
          currentServerTime: nowServer,
          anchorServerTime: playback.anchorServerTime,
          currentTime: Number.isFinite(currentTime) ? currentTime : 0,
          videoId: expectedVideoId,
          seekTrigger: playback.seekTrigger,
          peerPositions: peerPositionsRef.current
        });
        player.seekTo(target, true);
        player.playVideo();
      });
    };
    playbackRecoveryTimerRef.current = setTimeout(recoverPlayback, 900);
  };

  // YouTube Player Options
  const playerOpts = {
    height: "100%",
    width: "100%",
    playerVars: {
      // react-youtube otherwise calls loadVideoById on every videoId change,
      // which starts each client's next song as soon as its iframe is ready.
      autoplay: 0,
      // On mobile/member, disable native controls so users don't break sync accidentally
      // Host playback uses HostControls so actions are shared through Firebase.
      controls: 0,
      modestbranding: 1,
      rel: 0,
      playsinline: 1,
      fs: 1,
      disablekb: 1
    }
  };

  const syncDelta = Math.abs(currentDiff);
  const syncIndicator = syncStatus.startsWith("Lỗi")
    ? { color: "bg-red-500", label: "Lỗi tải video" }
    : !playerReady || syncStatus === "Đang kết nối..." || syncStatus === "Đang căn cho khớp..."
      ? { color: "bg-yellow-400", label: "Đang đồng bộ" }
      : isLocallyPaused
        ? { color: "bg-amber-400", label: "Tạm dừng trên thiết bị này" }
        : playback?.state !== "playing"
          ? { color: "bg-emerald-400", label: "Đang tạm dừng" }
          : syncDelta > 1
            ? { color: "bg-red-500", label: "Lệch trên 1 giây" }
            : syncDelta > 0.5
              ? { color: "bg-orange-400", label: "Lệch từ 0,5 đến 1 giây" }
              : syncDelta > 0.1
                ? { color: "bg-yellow-400", label: "Lệch từ 0,1 đến 0,5 giây" }
                : { color: "bg-emerald-400", label: "Đồng bộ ổn định" };

  const controlColumns = isMobileSearchOpen ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2 sm:grid-cols-4";

  if (!isHost && videoDisabled) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-slate-900/70 px-3 py-2.5 text-xs text-slate-300"
      >
        <VideoOff className="h-4 w-4 flex-shrink-0 text-slate-500" aria-hidden="true" />
        <span>Chủ phòng đã tắt video và âm thanh trên thiết bị này.</span>
      </div>
    );
  }

  if (!playback?.videoId) {
    return (
      <div className={isFullscreen
        ? "player-fullscreen fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-black p-6 text-center animate-fade-in"
        : "relative flex aspect-video w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-indigo-400/20 bg-slate-950 p-6 text-center shadow-xl md:rounded-3xl"}>
        <div className="player-empty-glow pointer-events-none absolute inset-0" />
        <div className={`audio-wave relative mb-5 flex h-12 items-center justify-center gap-1 ${isFullscreen ? "scale-150" : ""}`} aria-hidden="true">
          {Array.from({ length: 25 }, (_, index) => (
            <span
              key={index}
              className={`w-1 rounded-full ${index % 5 === 0 ? "bg-indigo-300" : "bg-emerald-400"}`}
              style={{ height: `${10 + ((index * 13) % 30)}px`, opacity: 0.55 + ((index * 7) % 40) / 100 }}
            />
          ))}
        </div>
        <h3 className="relative mb-1 text-base font-bold text-white md:text-lg">
          Chưa có bài hát nào được chọn
        </h3>
        <p className="relative mb-4 max-w-sm text-sm text-slate-300 md:text-base">
          {isHost
            ? "Tìm kiếm bài hát hoặc dán link YouTube bên cạnh để bắt đầu hát ngay!"
            : "Đang chờ chủ phòng chọn bài hát đầu tiên..."}
        </p>
        {isHost && onOpenSearch && (
          <button
            type="button"
            onClick={onOpenSearch}
            className="ui-primary-button relative flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors lg:hidden"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            <span>Tìm bài hát ngay</span>
          </button>
        )}
        {isFullscreen && roomId && showFullscreenQR && (
          <div className="pointer-events-none absolute left-2 top-2 z-[120] flex flex-col items-center gap-1.5 rounded-2xl border border-white/20 bg-white p-2 shadow-2xl sm:left-3 sm:top-3 sm:p-2.5">
            <QRCodeSVG
              value={`${window.location.origin}${window.location.pathname}?room=${roomId}`}
              size={fullscreenQRSize}
              level="M"
              includeMargin={false}
              style={{ width: fullscreenQRSize, height: fullscreenQRSize }}
            />
            <span className="font-mono text-xs font-black leading-none tracking-wider text-slate-900 sm:text-sm">#{roomId}</span>
          </div>
        )}
        {isFullscreen && (
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Thu nhỏ màn hình"
            title="Thu nhỏ màn hình"
            className="absolute right-2 top-2 z-[120] flex min-h-8 items-center gap-1 rounded-full border border-white/15 bg-black/80 px-2 py-1 text-[10px] font-bold text-white shadow-lg transition hover:bg-slate-800 active:scale-95 sm:right-3 sm:top-3 sm:min-h-9 sm:gap-1.5 sm:px-2.5 sm:text-xs"
          >
            <Minimize2 className="h-3.5 w-3.5 text-emerald-300 sm:h-4 sm:w-4" />
            <span>Thu nhỏ</span>
          </button>
        )}
        {isFullscreen && shouldShowChooseSongPrompt && (
          <>
            <div className="absolute inset-0 z-[114] bg-black pointer-events-none" />
            <div ref={promptRef} className="absolute left-0 top-0 z-[115] pointer-events-none rounded-2xl border-2 border-amber-300 bg-black/90 px-6 py-4 text-center text-2xl font-black text-amber-200 shadow-[0_0_30px_rgba(251,191,36,0.7)] sm:px-10 sm:py-6 sm:text-4xl">
              Vui lòng chọn bài mới
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col space-y-2">
      {/* Video Container (Normal or 100% Fullscreen Theater Mode) */}
      <div 
        data-media-surface="true"
        className={
          isFullscreen
            ? "player-fullscreen fixed inset-0 z-[100] bg-black flex items-center justify-center overflow-hidden animate-fade-in"
            : "relative w-full aspect-video bg-black rounded-2xl md:rounded-3xl overflow-hidden shadow-xl border border-indigo-400/20"
        }
      >
        <div 
          className={
            isFullscreen
              ? isRotated
                ? "rotate-landscape-mode yt-wrapper flex items-center justify-center"
                : "w-full h-full yt-wrapper flex items-center justify-center"
              : "w-full h-full yt-wrapper relative"
          }
        >
          <YouTube
            videoId={playback.videoId}
            opts={playerOpts}
            onReady={handleReady}
            onEnd={handleEnd}
            onStateChange={handlePlayerStateChange}
            onError={(e) => {
              console.warn("YouTube Player error:", e);
              setSyncStatus("Lỗi tải video YouTube (vui lòng chọn bài khác)");
            }}
            className="w-full h-full"
            iframeClassName="w-full h-full"
          />

          {/* Block iframe clicks on every device; host actions use shared controls. */}
          <div
            aria-hidden="true"
            className="absolute inset-0 z-20 cursor-default"
            onClick={(event) => event.preventDefault()}
            onDoubleClick={(event) => event.preventDefault()}
            onContextMenu={(event) => event.preventDefault()}
          />

          {/* Tap-to-play unlock overlay when mobile browser blocks autoplay */}
          {!isHost && playbackBlocked && playback?.state === "playing" && !isLocallyPaused && (
            <button
              type="button"
              onClick={handleUnlockPlayback}
              className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/70 p-6 text-center backdrop-blur-sm transition hover:bg-black/60 active:scale-[0.99]"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-emerald-400 bg-emerald-500/20 text-emerald-300 shadow-lg shadow-emerald-500/20">
                <Play className="ml-1 h-8 w-8 fill-current" aria-hidden="true" />
              </span>
              <span className="text-base font-extrabold text-white sm:text-lg">
                Chạm để phát cùng phòng
              </span>
              <span className="max-w-xs text-xs text-slate-300">
                Trình duyệt đang chặn tự động phát. Chạm vào đây để xem và nghe video đồng bộ với chủ phòng.
              </span>
            </button>
          )}

          {/* Sync status overlay badge (hidden in fullscreen for cleaner view) */}
          {!isHost && !isFullscreen && (
            <div
              role="status"
              aria-label={`Trạng thái đồng bộ: ${syncIndicator.label}`}
              title={`Trạng thái đồng bộ: ${syncIndicator.label}`}
              className="absolute top-3 left-3 pointer-events-none z-30"
            >
              <span aria-hidden="true" className={`block w-3 h-3 rounded-full transition-colors ${syncIndicator.color}`}></span>
            </div>
          )}

          {isFullscreen && roomId && showFullscreenQR && (
            <div className="pointer-events-none absolute left-2 top-2 z-[120] flex flex-col items-center gap-1.5 rounded-2xl border border-white/20 bg-white p-2 shadow-2xl sm:left-3 sm:top-3 sm:p-2.5">
              <QRCodeSVG
                value={`${window.location.origin}${window.location.pathname}?room=${roomId}`}
                size={fullscreenQRSize}
                level="M"
                includeMargin={false}
                style={{ width: fullscreenQRSize, height: fullscreenQRSize }}
              />
              <span className="font-mono text-xs font-black leading-none tracking-wider text-slate-900 sm:text-sm">
                #{roomId}
              </span>
            </div>
          )}

          {isFullscreen && (
            <div className="absolute right-2 top-2 z-[120] flex items-center gap-1.5 sm:right-3 sm:top-3 sm:gap-2">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsFullscreenQRMenuOpen((isOpen) => !isOpen)}
                  aria-label="Tùy chỉnh mã QR phòng"
                  aria-expanded={isFullscreenQRMenuOpen}
                  aria-controls="fullscreen-qr-menu"
                  title="Tùy chỉnh mã QR phòng"
                  className={`flex h-8 w-8 items-center justify-center rounded-full border shadow-lg transition active:scale-95 sm:h-9 sm:w-9 ${
                    isFullscreenQRMenuOpen || showFullscreenQR
                      ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                      : "border-white/15 bg-black/80 text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </button>

                {isFullscreenQRMenuOpen && (
                  <div
                    id="fullscreen-qr-menu"
                    className="absolute right-0 top-full mt-2 flex w-48 flex-col gap-2 rounded-xl border border-white/15 bg-slate-950/95 p-3 text-white shadow-2xl backdrop-blur sm:w-56"
                  >
                    <label htmlFor="fullscreen-qr-size" className="flex items-center justify-between gap-3 text-xs font-semibold">
                      <span>Kích thước QR</span>
                      <span aria-live="polite" className="font-mono text-emerald-300">{fullscreenQRSize} px</span>
                    </label>
                    <input
                      id="fullscreen-qr-size"
                      type="range"
                      min="45"
                      max="256"
                      step="1"
                      value={fullscreenQRSize}
                      onChange={(event) => setFullscreenQRSize(Number(event.target.value))}
                      aria-valuetext={`${fullscreenQRSize} pixel`}
                      className="h-5 w-full cursor-pointer accent-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handleToggleFullscreenQR}
                      aria-label={showFullscreenQR ? "Tắt mã QR phòng" : "Bật mã QR phòng"}
                      className="min-h-9 rounded-lg border border-white/10 bg-white/5 px-3 text-left text-xs font-semibold transition hover:bg-white/10"
                    >
                      {showFullscreenQR ? "Tắt mã QR" : "Bật mã QR"}
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label="Thu nhỏ màn hình"
                title="Thu nhỏ màn hình"
                className="flex min-h-8 items-center gap-1 rounded-full border border-white/15 bg-black/80 px-2 py-1 text-[10px] font-bold text-white shadow-lg transition hover:bg-slate-800 active:scale-95 sm:min-h-9 sm:gap-1.5 sm:px-2.5 sm:text-xs"
              >
                <Minimize2 className="h-3.5 w-3.5 text-emerald-300 sm:h-4 sm:w-4" />
                <span>Thu nhỏ</span>
              </button>

              {!isHost && (
                <button
                  type="button"
                  onClick={handleToggleLocalPlayback}
                  disabled={!playerReady || playback?.state !== "playing"}
                  aria-label={isLocallyPaused ? "Tiếp tục và đồng bộ trên thiết bị này" : "Tạm dừng trên thiết bị này"}
                  title={isLocallyPaused ? "Tiếp tục và đồng bộ theo thiết bị nhanh nhất" : "Chỉ tạm dừng trên thiết bị này"}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border shadow-lg transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:w-9 ${
                    isLocallyPaused
                      ? "border-emerald-400/30 bg-emerald-950/80 text-emerald-300"
                      : "border-white/15 bg-black/80 text-slate-200 hover:bg-slate-800"
                  }`}
                >
                  {isLocallyPaused
                    ? <Play className="h-3.5 w-3.5 fill-current sm:h-4 sm:w-4" />
                    : <Pause className="h-3.5 w-3.5 fill-current sm:h-4 sm:w-4" />}
                </button>
              )}

              {!isHost && (
                <button
                  type="button"
                  onClick={handleSyncThisDevice}
                  disabled={!playerReady}
                  aria-label="Đồng bộ thiết bị này"
                  title="Căn video trên thiết bị này theo thiết bị phát nhanh nhất"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-400/30 bg-black/80 text-emerald-200 shadow-lg transition hover:bg-emerald-950/80 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:w-9"
                >
                  <RotateCw className="h-3.5 w-3.5 text-emerald-400 sm:h-4 sm:w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? "Bật tiếng" : "Tắt tiếng"}
                title={isMuted ? "Bật tiếng" : "Tắt tiếng"}
                className={`flex h-8 w-8 items-center justify-center rounded-full border shadow-lg transition active:scale-95 sm:h-9 sm:w-9 ${
                  isMuted
                    ? "border-rose-400/30 bg-rose-500 text-white"
                    : "border-white/15 bg-black/80 text-slate-200 hover:bg-slate-800"
                }`}
              >
                {isMuted ? <VolumeX className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> : <Volume2 className="h-3.5 w-3.5 sm:h-4 sm:w-4" />}
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleToggleRotate}
                  aria-label={isRotated ? "Chuyển về khung dọc" : "Xoay ngang màn hình"}
                  title={isRotated ? "Chuyển về khung dọc" : "Xoay ngang màn hình để xem to nhất"}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/80 text-slate-200 shadow-lg transition hover:bg-slate-800 sm:h-9 sm:w-9"
                >
                  <RotateCw className="h-3.5 w-3.5 text-slate-300 sm:h-4 sm:w-4" />
                </button>
                <button
                  type="button"
                  onClick={requestNativeFullscreen}
                  aria-label="Bật toàn màn hình trình duyệt"
                  title="Toàn màn hình trình duyệt"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/80 text-slate-200 shadow-lg transition hover:bg-slate-800 sm:h-9 sm:w-9"
                >
                  <Expand className="h-3 w-3 text-emerald-300 sm:h-3.5 sm:w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Fullscreen song title banner */}
          {isFullscreen && (
            <div className="absolute bottom-4 left-4 right-4 z-[110] flex items-center justify-between gap-3 pointer-events-none">
              <div className="bg-black/85 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/15 max-w-[50%] sm:max-w-md shadow-2xl">
                {titleToDisplay && !isUpcomingSongNotice && <h3 className="text-white font-extrabold text-xs sm:text-sm truncate">{titleToDisplay}</h3>}
                <p className="mt-1 flex items-center gap-1.5 text-[10px] font-semibold text-emerald-300 sm:text-[11px]">
                  <Mic2 className="h-3 w-3" aria-hidden="true" />
                  Cùng hát trên mọi thiết bị
                </p>
              </div>
            </div>
          )}
          {isFullscreen && isUpcomingSongNotice && (
            <div className="absolute inset-x-4 bottom-[18%] z-[110] flex justify-center pointer-events-none">
              <div className="max-w-[90vw] rounded-2xl border border-amber-300/70 bg-black/85 px-6 py-4 text-center shadow-2xl backdrop-blur-md sm:px-10 sm:py-6">
                <p className="mb-1 text-sm font-extrabold uppercase tracking-[0.2em] text-amber-300 sm:text-base">Bài tiếp theo</p>
                <h2 className="text-2xl font-black leading-tight text-white sm:text-4xl">{nextSongTitle}</h2>
                {nextSongSinger && (
                  <p className="mt-2.5 inline-flex max-w-full items-center gap-2 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-4 py-1 text-sm font-bold text-emerald-200 sm:text-lg">
                    <Mic2 className="h-4 w-4 flex-shrink-0 sm:h-5 sm:w-5" aria-hidden="true" />
                    <span className="truncate">{nextSongSinger}</span>
                  </p>
                )}
              </div>
            </div>
          )}
          {isFullscreen && shouldShowChooseSongPrompt && (
            <>
              <div className="absolute inset-0 z-[114] bg-black pointer-events-none" />
              <div ref={promptRef} className="absolute left-0 top-0 z-[115] pointer-events-none rounded-2xl border-2 border-amber-300 bg-black/90 px-6 py-4 text-center text-2xl font-black text-amber-200 shadow-[0_0_30px_rgba(251,191,36,0.7)] sm:px-10 sm:py-6 sm:text-4xl">
                Vui lòng chọn bài
              </div>
            </>
          )}
        </div>
      </div>

      {!isHost && !isFullscreen && (
        <div className="player-control-panel w-full rounded-2xl border border-white/10 bg-slate-900/70 p-1">
          <div className="flex items-center gap-2 px-1 py-1.5">
            <span className="w-9 flex-shrink-0 text-right font-mono text-[10px] text-emerald-300">{formattedCurrentTime}</span>
            <div
              role="progressbar"
              aria-label="Tiến trình bài hát"
              aria-valuemin={0}
              aria-valuemax={Math.max(playerDuration, 1)}
              aria-valuenow={Math.min(playerCurrentTime, playerDuration || 0)}
              aria-valuetext={`${formattedCurrentTime} trên ${formattedDuration}`}
              className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/15"
            >
              <div
                className="h-full rounded-full bg-emerald-400 transition-[width] duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <span className="w-9 flex-shrink-0 font-mono text-[10px] text-slate-400">{formattedDuration}</span>
          </div>
          <div className={`grid w-full items-center gap-1 ${controlColumns}`}>
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Phóng to toàn màn hình"
              title="Phóng to toàn màn hình"
              className={`${isMobileSearchOpen ? "hidden lg:flex" : "flex"} min-h-11 w-full min-w-0 items-center justify-center gap-1 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-2 text-[10px] font-bold text-emerald-100 transition-colors hover:bg-emerald-500/20 sm:gap-1.5 sm:px-3 sm:text-xs`}
            >
              <Maximize2 className="h-3.5 w-3.5 flex-shrink-0 sm:h-4 sm:w-4" />
              <span className="whitespace-nowrap">Toàn màn hình</span>
            </button>

            <button
              type="button"
              onClick={handleToggleLocalPlayback}
              disabled={!playerReady || playback?.state !== "playing"}
              aria-label={isLocallyPaused ? "Tiếp tục và đồng bộ trên thiết bị này" : "Tạm dừng trên thiết bị này"}
              title={isLocallyPaused ? "Tiếp tục và đồng bộ theo thiết bị nhanh nhất" : "Chỉ tạm dừng trên thiết bị này"}
              className={`flex min-h-11 w-full min-w-0 items-center justify-center gap-1 rounded-xl border px-2 text-[10px] font-semibold transition-colors active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 sm:gap-1.5 sm:px-3 sm:text-xs ${
                isLocallyPaused
                  ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
                  : "border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
              }`}
            >
              {isLocallyPaused
                ? <Play className="h-3.5 w-3.5 flex-shrink-0 fill-current text-emerald-400 sm:h-4 sm:w-4" />
                : <Pause className="h-3.5 w-3.5 flex-shrink-0 fill-current sm:h-4 sm:w-4" />}
              <span className="whitespace-nowrap">{isLocallyPaused ? "Tiếp tục" : "Tạm dừng"}</span>
            </button>

            {!isHost && (
              <button
                type="button"
                onClick={handleSyncThisDevice}
                disabled={!playerReady}
                aria-label="Đồng bộ thiết bị này"
                title="Căn video trên thiết bị này theo thiết bị phát nhanh nhất"
                className="flex min-h-11 w-full min-w-0 items-center justify-center gap-1 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-2 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-500/20 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:gap-1.5 sm:px-3 sm:text-xs"
              >
                <RotateCw className="h-3.5 w-3.5 flex-shrink-0 text-emerald-400 sm:h-4 sm:w-4" />
                <span className="whitespace-nowrap">Đồng bộ</span>
              </button>
            )}

            {!isHost && (
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? "Bật tiếng" : "Tắt tiếng"}
                title={isMuted ? "Bật tiếng" : "Tắt tiếng"}
                className={`flex min-h-11 w-full min-w-0 items-center justify-center gap-1 rounded-xl border px-2 text-[10px] font-semibold transition-colors active:scale-[0.99] sm:gap-1.5 sm:px-3 sm:text-xs ${
                  isMuted
                    ? "border-rose-400/30 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                    : "border-white/10 bg-white/5 text-slate-200 hover:bg-white/10"
                }`}
              >
                {isMuted ? <VolumeX className="h-3.5 w-3.5 flex-shrink-0 text-rose-300 sm:h-4 sm:w-4" /> : <Volume2 className="h-3.5 w-3.5 flex-shrink-0 sm:h-4 sm:w-4" />}
                <span className="whitespace-nowrap">{isMuted ? "Bật tiếng" : "Tắt tiếng"}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Song Title & Status bar */}
      {!isFullscreen && (
        <div className="flex items-center justify-between gap-3 px-1 py-1">
          <div className="min-w-0 flex-1">
            {titleToDisplay && (
              <h2 className="text-sm md:text-base font-bold text-white truncate" title={titleToDisplay}>
                {titleToDisplay || `Video ${playback.videoId}`}
              </h2>
            )}
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span className="flex items-center gap-1">
                <span
                  className={`w-2 h-2 rounded-full ${
                    playback.state === "playing" ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                ></span>
                <span className="capitalize">{isLocallyPaused ? "Tạm dừng trên thiết bị này" : playback.state === "playing" ? "Đang phát" : "Tạm dừng"}</span>
              </span>
              {!isHost && (
                <span className="text-[11px] font-mono text-slate-500">
                  | Lệch: {(currentDiff * 1000).toFixed(0)}ms
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {/* Auto-fullscreen preference toggle for member */}
            {!isHost && (
              <button
                onClick={() => setAutoFullscreenEnabled(!autoFullscreenEnabled)}
                title="Bật/Tắt tự động full màn hình khi qua bài mới"
                className={`text-[11px] px-2.5 py-1 rounded-lg border flex items-center gap-1 transition ${
                  autoFullscreenEnabled
                    ? "bg-indigo-500/15 border-indigo-400/30 text-indigo-200 font-semibold"
                    : "bg-slate-800/60 border-slate-700 text-slate-400"
                }`}
              >
                <Maximize2 className="w-3 h-3" />
                <span className="sm:hidden">Tự phóng to: {autoFullscreenEnabled ? "Bật" : "Tắt"}</span>
                <span className="hidden sm:inline">Tự phóng to khi chuyển bài: {autoFullscreenEnabled ? "Bật" : "Tắt"}</span>
              </button>
            )}

            {/* Host Indicator */}
            {isHost && (
              <div className="flex items-center gap-1.5 text-xs text-slate-400 bg-slate-800/60 px-2.5 py-1 rounded-lg border border-slate-700/60">
                <span className="font-semibold text-slate-300">Màn hình chủ phòng</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
