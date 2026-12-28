import React, { useState, useEffect } from "react";
import { 
  Play, 
  Pause,
  SkipForward, 
  RefreshCw, 
  FastForward, 
  Rewind,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Smartphone,
  QrCode
} from "lucide-react";
import { rtdb, ref, update, getServerTime } from "../../../firebase/database";
import { getFastestPlaybackTarget, PLAYBACK_COMMAND_LEAD_MS } from "../../../utils/playbackSync";

const createAdvanceToken = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;

export const HostControls = ({
  roomId,
  playback,
  peerPositions = {},
  hasNextSong = false,
  onNextSong,
  isFullscreen = false,
  onToggleFullscreen,
  playerRef
}) => {
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [scrubValue, setScrubValue] = useState(null);
  const [isHostMuted, setIsHostMuted] = useState(false);

  useEffect(() => {
    setDuration(0);
    setScrubValue(null);
  }, [playback?.videoId]);

  // Poll video time for progress bar display
  useEffect(() => {
    const timer = setInterval(() => {
      const playerMuted = playerRef?.current?.isMuted?.();
      if (typeof playerMuted === "boolean") {
        setIsHostMuted((previous) => previous === playerMuted ? previous : playerMuted);
      }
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
      } else if (!playback?.videoId || playback?.state === "idle") {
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

    // Leave room for the host's early play command while preserving the video position.
    const anchor = nowServer + PLAYBACK_COMMAND_LEAD_MS - Math.round(tVideo * 1000);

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

  // Host toggles mute/unmute locally for the Host's own device
  const handleToggleHostMute = () => {
    const player = playerRef?.current;
    if (!player) return;
    const nextMuted = !isHostMuted;
    try {
      if (nextMuted) player.mute?.();
      else player.unMute?.();
      setIsHostMuted(nextMuted);
    } catch (error) {
      console.warn("Could not toggle host mute:", error);
    }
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

  // Host toggles the room QR code overlay in fullscreen mode for everyone
  const handleToggleFullscreenQR = async () => {
    if (!roomId) return;
    const isCurrentlyShown = playback?.showFullscreenQR !== false;
    await update(ref(rtdb, `rooms/${roomId}/playback`), {
      showFullscreenQR: !isCurrentlyShown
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
  const isFullscreenQRShown = playback?.showFullscreenQR !== false;

  return (
    <div className="host-control-deck ambient-card flex flex-col gap-4 rounded-2xl p-3 shadow-xl sm:p-4">
      <div className="host-control-timeline flex items-center gap-2 sm:gap-3">
        <span className="host-control-time w-9 text-right font-mono text-[10px] text-emerald-300 sm:w-10 sm:text-xs">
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
          className="host-control-seek media-seek h-1.5 min-w-16 flex-1 cursor-pointer accent-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          style={{ background: `linear-gradient(to right, var(--color-accent) 0%, var(--color-accent) ${progressPercent}%, rgba(115,124,140,0.22) ${progressPercent}%, rgba(115,124,140,0.22) 100%)` }}
        />
        <span className="host-control-time host-control-time--duration w-9 font-mono text-[10px] text-slate-400 sm:w-10 sm:text-xs">
          {formatTime(duration)}
        </span>
        <button
          type="button"
          onClick={handleForceResync}
          disabled={!hasVideo}
          aria-label="Đồng bộ tất cả thiết bị"
          title="Căn lại toàn bộ thiết bị theo thiết bị phát nhanh nhất"
          className="host-control-sync flex min-h-10 flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-200 transition-all duration-200 hover:bg-emerald-500/20 disabled:pointer-events-none disabled:opacity-50 sm:px-3 sm:text-[11px]"
        >
          <RefreshCw className="h-3.5 w-3.5 flex-shrink-0 text-emerald-400" />
          <span>Đồng bộ tất cả</span>
        </button>
      </div>

      <div className="host-control-main">
        <div className="host-control-transport">
          <button
            type="button"
            onClick={() => handleSeek(currentTime - 5)}
            aria-label="Lùi 5 giây"
            disabled={!hasVideo}
            className="host-control-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition-all duration-200 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50"
            title="Lùi 5 giây"
          >
            <Rewind className="w-4 h-4" />
          </button>

          {isPlaying ? (
            <button
              type="button"
              onClick={handlePause}
              aria-label="Tạm dừng"
              disabled={!hasVideo}
              className="host-control-main-action flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-amber-300/20 bg-amber-400/10 px-4 py-2 text-xs font-bold text-amber-100 transition-all duration-200 hover:bg-amber-400/15 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60 sm:px-5 sm:text-sm"
            >
              <Pause className="h-4 w-4 flex-shrink-0 fill-current sm:h-5 sm:w-5" />
              <span className="whitespace-nowrap">Tạm dừng</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handlePlay}
              aria-label="Phát nhạc"
              disabled={!hasVideo}
              className="host-control-main-action ui-primary-button flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold transition-all duration-200 active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60 sm:px-5 sm:text-sm"
            >
              <Play className="h-4 w-4 flex-shrink-0 fill-current sm:h-5 sm:w-5" />
              <span className="whitespace-nowrap">Phát nhạc</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSeek(currentTime + 5)}
            aria-label="Tiến 5 giây"
            disabled={!hasVideo}
            className="host-control-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition-all duration-200 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50"
            title="Tới 5 giây"
          >
            <FastForward className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleHostMute}
            disabled={!hasVideo}
            aria-label={isHostMuted ? "Bật âm thanh trên thiết bị host" : "Tắt âm thanh trên thiết bị host"}
            aria-pressed={isHostMuted}
            title={isHostMuted ? "Bật tiếng (Host)" : "Tắt tiếng (Host)"}
            className={`host-control-icon flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border p-2 transition-all duration-200 disabled:pointer-events-none disabled:opacity-50 ${
              isHostMuted
                ? "border-rose-400/35 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white"
            }`}
          >
            {isHostMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => onNextSong?.()}
            disabled={!hasVideo || !hasNextSong}
            aria-label="Qua bài tiếp theo"
            title={hasNextSong ? "Qua bài tiếp theo" : "Hàng chờ đang trống"}
            className="host-control-next flex min-h-11 flex-shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-indigo-300/20 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-200 transition-all duration-200 hover:bg-indigo-500/20 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 sm:px-3.5 sm:text-sm"
          >
            <span className="whitespace-nowrap">Qua bài</span>
            <SkipForward className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
        </div>

        <div className={`host-control-remote ${isFullscreen ? "host-control-remote--fullscreen" : ""}`}>
          <div className="host-control-section-label">
            <Smartphone className="h-3.5 w-3.5" />
            <span>Thiết bị & màn hình</span>
          </div>
          {!isFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              disabled={!hasVideo}
              aria-label="Mở video toàn màn hình"
              title="Mở video toàn màn hình"
              className="host-control-remote-button flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-white/5 px-2 py-2 text-[10px] font-semibold text-slate-300 transition-all duration-200 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-50 sm:px-2.5 sm:text-xs"
            >
              <Maximize2 className="h-4 w-4 text-indigo-200" />
              <span className="whitespace-nowrap">Toàn màn hình</span>
            </button>
          )}
          {/* Host Remote Mute/Unmute for Member devices */}
          <button
            type="button"
            onClick={handleToggleMemberMute}
            aria-label={isMemberMuted ? "Bật âm thanh trên thiết bị thành viên" : "Tắt âm thanh trên thiết bị thành viên"}
            title={isMemberMuted ? "Bấm để bật tiếng trên tất cả điện thoại" : "Bấm để tắt tiếng trên tất cả điện thoại"}
            className={`host-control-remote-button flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 py-2 text-[10px] font-bold transition-all duration-200 active:scale-[0.99] sm:px-2.5 sm:py-2.5 sm:text-xs ${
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
            type="button"
            onClick={handleToggleMemberFullscreen}
            aria-label={isMemberFs ? "Thu nhỏ trên thiết bị thành viên" : "Phóng to trên thiết bị thành viên"}
            title={isMemberFs ? "Bấm để thu nhỏ màn hình trên tất cả điện thoại" : "Bấm để phóng to màn hình trên tất cả điện thoại"}
            className={`host-control-remote-button flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 py-2 text-[10px] font-bold transition-all duration-200 active:scale-[0.99] sm:px-2.5 sm:py-2.5 sm:text-xs ${
              isMemberFs
                ? "bg-indigo-700 text-white border-indigo-300 shadow-lg shadow-indigo-500/20"
                : "bg-white/5 hover:bg-white/10 text-slate-300 border-white/10"
            }`}
          >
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

          {/* Host Toggle for Fullscreen Room QR Overlay */}
          <button
            type="button"
            onClick={handleToggleFullscreenQR}
            aria-label={isFullscreenQRShown ? "Ẩn mã QR khi toàn màn hình" : "Hiện mã QR khi toàn màn hình"}
            aria-pressed={isFullscreenQRShown}
            title={isFullscreenQRShown ? "Bấm để ẩn mã QR ở góc trái khi toàn màn hình" : "Bấm để hiện mã QR ở góc trái khi toàn màn hình"}
            className={`host-control-remote-button flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-2 py-2 text-[10px] font-bold transition-all duration-200 active:scale-[0.99] sm:px-2.5 sm:py-2.5 sm:text-xs ${
              isFullscreenQRShown
                ? "bg-emerald-500/15 text-emerald-200 border-emerald-400/35 hover:bg-emerald-500/25"
                : "bg-white/5 hover:bg-white/10 text-slate-400 border-white/10"
            }`}
          >
            <QrCode className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="whitespace-nowrap">{isFullscreenQRShown ? "QR: Bật" : "QR: Tắt"}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
