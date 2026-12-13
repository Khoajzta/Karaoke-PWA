import React, { useState, useEffect } from "react";
import { 
  Play, 
  Pause,
  SkipForward, 
  RotateCcw, 
  FastForward, 
  Rewind,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Smartphone
} from "lucide-react";
import { rtdb, ref, update, getServerTime } from "../../../firebase";
import { getFastestPlaybackTarget } from "../../../utils/playbackSync";

const createAdvanceToken = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;

export const HostControls = ({
  roomId,
  playback,
  peerPositions = {},
  onNextSong,
  isFullscreen = false,
  onToggleFullscreen,
  playerRef
}) => {
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [scrubValue, setScrubValue] = useState(null);

  useEffect(() => {
    setDuration(0);
    setScrubValue(null);
  }, [playback?.videoId]);

  // Poll video time for progress bar display
  useEffect(() => {
    const timer = setInterval(() => {
      if (playback?.state === "playing" && playback?.anchorServerTime) {
        const playerDuration = playerRef?.current?.getDuration?.();
        if (Number.isFinite(playerDuration) && playerDuration > 0) {
          setDuration((previous) => Math.abs(previous - playerDuration) > 0.5 ? playerDuration : previous);
        }
        const playerTime = playerRef?.current?.getCurrentTime?.();
        const cur = Number.isFinite(playerTime)
          ? Math.max(0, playerTime)
          : Math.max(0, (getServerTime() - playback.anchorServerTime) / 1000);
        setCurrentTime(cur);
      } else if (playback?.state === "paused" && typeof playback?.pausedAt === "number") {
        const playerDuration = playerRef?.current?.getDuration?.();
        if (Number.isFinite(playerDuration) && playerDuration > 0) {
          setDuration((previous) => Math.abs(previous - playerDuration) > 0.5 ? playerDuration : previous);
        }
        setCurrentTime(playback.pausedAt);
      } else if (!playback?.videoId) {
        setDuration(0);
        setCurrentTime(0);
      }
    }, 500);

    return () => clearInterval(timer);
  }, [playback?.videoId, playback?.state, playback?.anchorServerTime, playback?.pausedAt]);

  const handlePlay = async () => {
    if (!roomId || !playback?.videoId) return;
    const nowServer = getServerTime();
    const tVideo = currentTime;

    // Anchor server time = nowServer - (T_video * 1000)
    const anchor = nowServer - Math.round(tVideo * 1000);

    await update(ref(rtdb, `rooms/${roomId}/playback`), {
      state: "playing",
      anchorServerTime: anchor,
      pausedAt: tVideo,
      advanceToken: createAdvanceToken()
    });
  };

  const handlePause = async () => {
    if (!roomId || !playback?.videoId) return;
    const playerTime = playerRef?.current?.getCurrentTime?.();
    const tVideo = Number.isFinite(playerTime) ? Math.max(0, playerTime) : currentTime;
    setCurrentTime(tVideo);

    await update(ref(rtdb, `rooms/${roomId}/playback`), {
      state: "paused",
      pausedAt: tVideo,
      advanceToken: createAdvanceToken()
    });
  };

  const handleSeek = async (seconds) => {
    if (!roomId || !playback?.videoId) return;
    const target = Math.max(0, seconds);
    const nowServer = getServerTime();
    setCurrentTime(target);

    if (playback?.state === "playing") {
      const anchor = nowServer - Math.round(target * 1000);
      await update(ref(rtdb, `rooms/${roomId}/playback`), {
        anchorServerTime: anchor,
        pausedAt: target,
        seekTrigger: nowServer,
        advanceToken: createAdvanceToken()
      });
    } else {
      await update(ref(rtdb, `rooms/${roomId}/playback`), {
        pausedAt: target,
        seekTrigger: nowServer,
        advanceToken: createAdvanceToken()
      });
    }
  };

  // Re-broadcast sync beacon
  const handleForceResync = async () => {
    if (!roomId || !playback?.videoId) return;
    const playerTime = playerRef?.current?.getCurrentTime?.();
    const nowServer = getServerTime();
    const hostTime = Number.isFinite(playerTime) ? Math.max(0, playerTime) : currentTime;
    const videoTime = playback.state === "playing"
      ? getFastestPlaybackTarget({
          currentServerTime: nowServer,
          anchorServerTime: playback.anchorServerTime,
          currentTime: hostTime,
          videoId: playback.videoId,
          seekTrigger: playback.seekTrigger,
          peerPositions
        })
      : hostTime;

    setCurrentTime(videoTime);
    playerRef?.current?.seekTo?.(videoTime, true);
    await update(ref(rtdb, `rooms/${roomId}/playback`), {
      ...(playback.state === "playing" && {
        anchorServerTime: nowServer - Math.round(videoTime * 1000)
      }),
      pausedAt: videoTime,
      seekTrigger: nowServer,
      syncTrigger: nowServer
    });
  };

  // Host remotely toggles Fullscreen for all connected Member devices
  const handleToggleMemberFullscreen = async () => {
    if (!roomId) return;
    const nextState = !playback?.memberFullscreen;
    await update(ref(rtdb, `rooms/${roomId}/playback`), {
      memberFullscreen: nextState,
      memberFullscreenTrigger: Date.now()
    });
  };

  // Host remotely toggles Mute/Unmute for all connected Member devices
  const handleToggleMemberMute = async () => {
    if (!roomId) return;
    const nextState = !playback?.memberMuted;
    await update(ref(rtdb, `rooms/${roomId}/playback`), {
      memberMuted: nextState,
      memberMuteTrigger: Date.now()
    });
  };

  const formatTime = (secs) => {
    const s = Math.floor(secs || 0);
    const m = Math.floor(s / 60);
    const remainder = s % 60;
    return `${m}:${remainder < 10 ? "0" : ""}${remainder}`;
  };

  const hasVideo = Boolean(playback?.videoId);
  const displayedTime = scrubValue ?? currentTime;
  const sliderMax = duration > 0 ? duration : Math.max(currentTime + 60, 300);
  const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (displayedTime / duration) * 100)) : 0;
  const commitScrub = () => {
    if (scrubValue === null) return;
    handleSeek(scrubValue);
    setScrubValue(null);
  };
  const isPlaying = playback?.state === "playing" && hasVideo;
  const isMemberFs = Boolean(playback?.memberFullscreen);
  const isMemberMuted = Boolean(playback?.memberMuted);

  return (
    <div className="ambient-card flex flex-col gap-3 rounded-2xl p-2 shadow-xl sm:p-4">
      {/* Top row: Progress bar */}
      <div className="flex items-center gap-2 sm:gap-3">
        <span className="w-9 text-right font-mono text-[10px] text-rose-300 sm:w-10 sm:text-xs">
          {formatTime(displayedTime)}
        </span>
        <input
          type="range"
          min="0"
          max={Math.max(sliderMax, 1)}
          value={Math.min(displayedTime, sliderMax)}
          disabled={!hasVideo || duration <= 0}
          aria-label="Vị trí phát"
          aria-valuetext={`${formatTime(displayedTime)} trên ${formatTime(duration)}`}
          onChange={(e) => setScrubValue(parseFloat(e.target.value))}
          onPointerUp={commitScrub}
          onKeyUp={commitScrub}
          onBlur={commitScrub}
          className="media-seek h-1.5 min-w-16 flex-1 cursor-pointer accent-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: `linear-gradient(to right, #FF4D6D 0%, #FF4D6D ${progressPercent}%, rgba(255,255,255,0.14) ${progressPercent}%, rgba(255,255,255,0.14) 100%)` }}
        />
        <span className="w-9 font-mono text-[10px] text-slate-400 sm:w-10 sm:text-xs">
          {formatTime(duration)}
        </span>
        <button
          onClick={handleForceResync}
          aria-label="Đồng bộ tất cả thiết bị"
          title="Căn lại toàn bộ thiết bị theo thiết bị phát nhanh nhất"
          className="flex min-h-9 flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[10px] text-slate-300 transition-all duration-200 hover:bg-white/10 sm:px-2.5 sm:text-[11px]"
        >
          <RotateCcw className="w-3 h-3 text-emerald-400" />
          <span>Đồng bộ tất cả</span>
        </button>
      </div>

      {/* Main Controls */}
      <div className="flex flex-col items-stretch justify-between gap-2 2xl:flex-row 2xl:items-center">
        <div className="flex w-full min-w-0 items-center justify-between gap-1 rounded-2xl border border-white/5 bg-slate-950/25 p-1 sm:gap-2 2xl:w-auto 2xl:flex-shrink-0 2xl:justify-center">
          {/* Rewind 5s */}
          <button
            onClick={() => handleSeek(currentTime - 5)}
            aria-label="Lùi 5 giây"
            disabled={!hasVideo}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/5 bg-white/5 p-2 text-slate-300 transition-all duration-200 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50"
            title="Lùi 5 giây"
          >
            <Rewind className="w-4 h-4" />
          </button>

          {/* Play / Pause */}
          {isPlaying ? (
            <button
              onClick={handlePause}
              aria-label="Tạm dừng"
              disabled={!hasVideo}
              className="flex min-h-10 flex-shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-amber-400/20 transition-all duration-200 hover:bg-amber-300 active:scale-95 disabled:pointer-events-none disabled:opacity-60 sm:gap-2 sm:px-5 sm:py-2.5 sm:text-sm"
            >
              <Pause className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
              <span className="whitespace-nowrap">Tạm dừng</span>
            </button>
          ) : (
            <button
              onClick={handlePlay}
              aria-label="Phát nhạc"
              disabled={!hasVideo}
              className="flex min-h-10 flex-shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-gradient-to-r from-[#FF4D6D] to-rose-500 px-3.5 py-2 text-xs font-bold text-white shadow-lg shadow-rose-500/25 transition-all duration-200 hover:brightness-110 active:scale-95 disabled:pointer-events-none disabled:opacity-60 sm:gap-2 sm:px-5 sm:py-2.5 sm:text-sm"
            >
              <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
              <span className="whitespace-nowrap">Phát nhạc</span>
            </button>
          )}

          {/* Forward 5s */}
          <button
            onClick={() => handleSeek(currentTime + 5)}
            aria-label="Tiến 5 giây"
            disabled={!hasVideo}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/5 bg-white/5 p-2 text-slate-300 transition-all duration-200 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50"
            title="Tới 5 giây"
          >
            <FastForward className="w-4 h-4" />
          </button>
          <button
            onClick={() => onNextSong?.()}
            aria-label="Qua bài tiếp theo"
            title="Qua bài tiếp theo"
            className="flex min-h-10 flex-shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-white/10 bg-white/5 px-2.5 py-2 text-xs font-semibold text-rose-300 transition-all duration-200 hover:bg-white/10 active:scale-95 sm:px-3 sm:py-2.5 sm:text-sm"
          >
            <span className="whitespace-nowrap">Qua bài</span>
            <SkipForward className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>

        <div className={`grid w-full max-w-full items-stretch gap-1 rounded-2xl border border-white/5 bg-slate-950/25 p-1 sm:gap-2 sm:p-1.5 ${
          isFullscreen ? "grid-cols-2 sm:grid-cols-2" : "grid-cols-2 sm:grid-cols-3"
        } 2xl:min-w-0 2xl:flex-1`}>
          {!isFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              disabled={!hasVideo}
              aria-label="Mở video toàn màn hình"
              title="Mở video toàn màn hình"
              className="flex min-h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-white/10 bg-white/5 px-1.5 py-2 text-[10px] font-semibold text-slate-300 transition-all duration-200 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50 sm:px-2.5 sm:text-xs"
            >
              <Maximize2 className="h-4 w-4 text-rose-300" />
              <span className="whitespace-nowrap">Toàn màn hình</span>
            </button>
          )}
          {/* Host Remote Mute/Unmute for Member devices */}
          <button
            onClick={handleToggleMemberMute}
            aria-label={isMemberMuted ? "Bật âm thanh trên thiết bị thành viên" : "Tắt âm thanh trên thiết bị thành viên"}
            title={isMemberMuted ? "Bấm để bật tiếng trên tất cả điện thoại" : "Bấm để tắt tiếng trên tất cả điện thoại"}
            className={`flex min-h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-1.5 py-2 text-[10px] font-bold transition-all duration-200 active:scale-95 sm:px-2.5 sm:py-2.5 sm:text-xs ${
              isMemberMuted
                ? "bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30"
                : "bg-white/5 hover:bg-white/10 text-slate-300 border-white/10"
            }`}
          >
            {isMemberMuted ? (
              <>
                <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400" />
                <span className="whitespace-nowrap">Âm thanh tắt</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" />
                <span className="whitespace-nowrap">Âm thanh bật</span>
              </>
            )}
          </button>

          {/* Host Remote Fullscreen Command for Member devices */}
          <button
            onClick={handleToggleMemberFullscreen}
            aria-label={isMemberFs ? "Thu nhỏ trên thiết bị thành viên" : "Phóng to trên thiết bị thành viên"}
            title={isMemberFs ? "Bấm để thu nhỏ màn hình trên tất cả điện thoại" : "Bấm để phóng to màn hình trên tất cả điện thoại"}
            className={`flex min-h-10 min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-1.5 py-2 text-[10px] font-bold transition-all duration-200 active:scale-95 sm:px-2.5 sm:py-2.5 sm:text-xs ${
              isFullscreen ? "w-full" : "col-span-2 mx-auto w-1/2 sm:col-span-1 sm:w-full"
            } ${
              isMemberFs
                ? "bg-red-500 text-white border-red-400 shadow-lg shadow-red-500/30"
                : "bg-white/5 hover:bg-white/10 text-slate-300 border-white/10"
            }`}
          >
            <Smartphone className="h-3.5 w-3.5 flex-shrink-0 text-red-400" />
            {isMemberFs ? (
              <>
                <Minimize2 className="h-3 w-3 flex-shrink-0" />
                <span className="whitespace-nowrap">Thu nhỏ</span>
              </>
            ) : (
              <>
                <Maximize2 className="h-3 w-3 flex-shrink-0" />
                <span className="whitespace-nowrap">Phóng to</span>
              </>
            )}
          </button>

        </div>
      </div>
    </div>
  );
};
