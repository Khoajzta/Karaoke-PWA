import React, { lazy, Suspense, useCallback, useState, useEffect, useMemo, useRef } from "react";
import { 
  rtdb, 
  ref, 
  onValue, 
  get,
  runTransaction,
  update, 
  remove, 
  set,
  getServerTime,
  onDisconnect 
} from "./firebase/database";
import { useAuth } from "./context/AuthContext";
import { requestWakeLock, releaseWakeLock } from "./utils/wakeLock";
import { Navbar } from "./components/shared/Navbar";
import { RoomLobby } from "./screens/lobby/components/RoomLobby";
import { AuthModal } from "./components/shared/AuthModal";
import { AppDialog } from "./components/shared/AppDialog";
import { ErrorBoundary } from "./components/shared/ErrorBoundary";
import { isRoomHost, isRoomOwner as checkRoomOwner } from "./utils/roomRoles";
import { DEFAULT_MEMBER_QUEUE_LIMIT, getRoomQueueItems, MAX_MEMBER_QUEUE_LIMIT } from "./utils/roomQueue";
import { createInitialRoomSettings, getRoomSettings } from "./utils/roomSettings";
import { 
  Search, 
  ListMusic, 
  AlertTriangle,
  Loader2,
  RefreshCw,
  LogOut,
  ChevronUp
} from "lucide-react";

const KaraokePlayer = lazy(() => import("./screens/room/components/KaraokePlayer").then((module) => ({
  default: module.KaraokePlayer
})));
const HostControls = lazy(() => import("./screens/room/components/HostControls").then((module) => ({
  default: module.HostControls
})));
const SongSearch = lazy(() => import("./screens/room/components/SongSearch").then((module) => ({
  default: module.SongSearch
})));
const QueueList = lazy(() => import("./screens/room/components/QueueList").then((module) => ({
  default: module.QueueList
})));
const QRCodeModal = lazy(() => import("./screens/room/components/QRCodeModal").then((module) => ({
  default: module.QRCodeModal
})));
const HostSettingsModal = lazy(() => import("./screens/room/components/HostSettingsModal").then((module) => ({
  default: module.HostSettingsModal
})));

const useStableCallback = (callback) => {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  return useCallback((...args) => callbackRef.current(...args), []);
};

const areShallowEqual = (left, right) => {
  if (left === right) return true;
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length && leftKeys.every((key) => Object.is(left[key], right[key]));
};

const createPlaybackToken = (userId) => `${userId}_${Date.now()}_${Math.random().toString(36).slice(2)}`;

export function App() {
  const { user, loading: authLoading, isConfigured, loginAsGuest, logout } = useAuth();
  const hostPlayerRef = useRef(null);
  const hostFullscreenToggleRef = useRef(null);
  const pendingAdvanceRequestsRef = useRef(new Set());
  const autoPlayAttemptedIdRef = useRef(null);

  // App Navigation & Room State
  const [currentRoomId, setCurrentRoomId] = useState(null);
  const [guestRoomName, setGuestRoomName] = useState("");
  const [createdRoomId, setCreatedRoomId] = useState(null); // Keeps Host identity even while fetching
  const [roomData, setRoomData] = useState(null);
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomError, setRoomError] = useState(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [pendingCreateRoom, setPendingCreateRoom] = useState(false);
  const [isPlayerFullscreen, setIsPlayerFullscreen] = useState(false);
  const [queueAddsInProgress, setQueueAddsInProgress] = useState(0);
  const queueAddsInProgressRef = useRef(0);
  const pendingQueueEntryIdsRef = useRef(new Set());

  // Modals state
  const [isQROpen, setIsQROpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [authModalConfig, setAuthModalConfig] = useState({
    isOpen: false,
    requiredGoogle: false,
    title: "Đăng nhập",
    pendingRoomCode: null,
    pendingAction: null
  });
  const [dialogConfig, setDialogConfig] = useState(null);
  const dialogResolverRef = useRef(null);

  const showDialog = (config) => new Promise((resolve) => {
    dialogResolverRef.current = resolve;
    setDialogConfig({
      type: "confirm",
      title: "Xác nhận",
      confirmLabel: "Đồng ý",
      cancelLabel: "Hủy",
      variant: "default",
      ...config
    });
  });

  const closeDialog = (confirmed = false) => {
    const resolve = dialogResolverRef.current;
    dialogResolverRef.current = null;
    setDialogConfig(null);
    resolve?.(confirmed);
  };

  const showAlert = (message, title = "Thông báo") => showDialog({
    type: "alert",
    title,
    message,
    confirmLabel: "Đóng"
  });

  // Mobile Tab switch for Member and Host
  const [mobileTab, setMobileTab] = useState("queue"); // 'queue' | 'search'
  const [hostMobileTab, setHostMobileTab] = useState("queue"); // 'queue' | 'search'
  const [hasDesktopSearchResults, setHasDesktopSearchResults] = useState(false);
  const [desktopQueueOverrideOpen, setDesktopQueueOverrideOpen] = useState(false);
  const handleDesktopSearchResultsChange = useCallback((hasResults) => {
    setHasDesktopSearchResults(hasResults);
    if (hasResults) setDesktopQueueOverrideOpen(false);
  }, []);
  const isDesktopQueueCollapsed = hasDesktopSearchResults && !desktopQueueOverrideOpen;

  // Keep a shared-room link pending until anonymous guests provide a room name.
  const [urlRoomCode, setUrlRoomCode] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    let code = roomParam?.trim().toUpperCase() || "";
    if (roomParam) setUrlRoomCode(code);
    if (!code) {
      try {
        code = localStorage.getItem("karaoke_host_room_id") || "";
      } catch (error) {
        console.warn("Could not read the remembered host room:", error);
      }
    }
    if (!code) return;

    // Wait until Firebase Auth finishes loading session before making any decisions!
    if (authLoading || !isConfigured) return;

    if (user && !user.isAnonymous) {
      if (roomParam) {
        setCurrentRoomId(code);
        try {
          localStorage.setItem("karaoke_host_room_id", code);
        } catch (error) {
          console.warn("Could not remember the host room:", error);
        }
      } else {
        let cancelled = false;
        get(ref(rtdb, `rooms/${code}`))
          .then((snapshot) => {
            if (cancelled) return;
            if (snapshot.exists() && snapshot.val()?.info?.hostUid === user.uid) {
              setCurrentRoomId(code);
            } else {
              localStorage.removeItem("karaoke_host_room_id");
            }
          })
          .catch((error) => {
            console.warn("Could not restore the host room:", error);
          });
        return () => {
          cancelled = true;
        };
      }
    }
  }, [user, isConfigured, authLoading]);

  // Restore a guest room after a browser restart. If the browser did not retain
  // the anonymous auth session, create a new one and keep the saved room/name.
  useEffect(() => {
    if (authLoading || !isConfigured) return;

    let rememberedGuestRoom;
    try {
      rememberedGuestRoom = JSON.parse(localStorage.getItem("karaoke_guest_room") || "null");
    } catch (error) {
      console.warn("Could not read the remembered guest room:", error);
      localStorage.removeItem("karaoke_guest_room");
      return;
    }

    if (!rememberedGuestRoom) return;
    if (user && !user.isAnonymous) {
      localStorage.removeItem("karaoke_guest_room");
      return;
    }

    const roomId = rememberedGuestRoom.roomId?.trim().toUpperCase();
    if (!roomId || !rememberedGuestRoom.guestName?.trim()) {
      localStorage.removeItem("karaoke_guest_room");
      return;
    }

    const requestedRoom = new URLSearchParams(window.location.search).get("room")?.trim().toUpperCase();
    if (requestedRoom && requestedRoom !== roomId) return;

    let cancelled = false;
    get(ref(rtdb, `rooms/${roomId}`))
      .then(async (snapshot) => {
        if (cancelled) return;
        if (!snapshot.exists() || snapshot.val()?.members?._state === "deleting") {
          localStorage.removeItem("karaoke_guest_room");
          return;
        }

        const restoredUser = user || await loginAsGuest(rememberedGuestRoom.guestName.trim());
        if (cancelled) return;
        if (!restoredUser?.isAnonymous) return;

        if (rememberedGuestRoom.uid !== restoredUser.uid) {
          localStorage.setItem("karaoke_guest_room", JSON.stringify({
            roomId,
            guestName: rememberedGuestRoom.guestName.trim(),
            uid: restoredUser.uid
          }));
        }
        setGuestRoomName(rememberedGuestRoom.guestName.trim());
        setCurrentRoomId(roomId);
      })
      .catch((error) => {
        console.warn("Could not restore the remembered guest room:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [user, isConfigured, authLoading, loginAsGuest]);

  // Restore signed-in members to the room they were using on this device.
  useEffect(() => {
    if (authLoading || !isConfigured || !user || user.isAnonymous) return;

    let rememberedRoom;
    try {
      rememberedRoom = JSON.parse(localStorage.getItem("karaoke_member_room") || "null");
    } catch (error) {
      console.warn("Could not read the remembered member room:", error);
      localStorage.removeItem("karaoke_member_room");
      return;
    }

    if (!rememberedRoom) return;
    if (rememberedRoom.uid !== user.uid) {
      localStorage.removeItem("karaoke_member_room");
      return;
    }

    const roomId = rememberedRoom.roomId?.trim().toUpperCase();
    if (!roomId) {
      localStorage.removeItem("karaoke_member_room");
      return;
    }

    let cancelled = false;
    get(ref(rtdb, `rooms/${roomId}`))
      .then((snapshot) => {
        if (cancelled) return;
        if (!snapshot.exists() || snapshot.val()?.members?._state === "deleting") {
          localStorage.removeItem("karaoke_member_room");
          return;
        }
        setCurrentRoomId(roomId);
      })
      .catch((error) => console.warn("Could not restore the remembered member room:", error));

    return () => {
      cancelled = true;
    };
  }, [user, isConfigured, authLoading]);

  // Determine if current user is Host
  const isHost = useMemo(() => {
    return isRoomHost({
      userId: user?.uid,
      hostUid: roomData?.info?.hostUid,
      coHosts: roomData?.info?.coHosts,
      createdRoomId,
      currentRoomId
    });
  }, [user, createdRoomId, currentRoomId, roomData?.info?.hostUid, roomData?.info?.coHosts]);

  const isRoomOwner = useMemo(() => checkRoomOwner({
    userId: user?.uid,
    hostUid: roomData?.info?.hostUid,
    createdRoomId,
    currentRoomId
  }), [user, createdRoomId, currentRoomId, roomData?.info?.hostUid]);

  // Keep a host's active room recoverable if the query string is lost on reload.
  useEffect(() => {
    if (!currentRoomId || !isRoomOwner) return;
    try {
      localStorage.setItem("karaoke_host_room_id", currentRoomId);
    } catch (error) {
      console.warn("Could not remember the host room:", error);
    }
  }, [currentRoomId, isRoomOwner]);

  // Listen to Room in Firebase RTDB
  useEffect(() => {
    if (!currentRoomId || !rtdb) {
      setRoomData(null);
      setRoomError(null);
      setRoomLoading(false);
      return;
    }

    setRoomLoading(true);
    setRoomError(null);

    const roomRef = ref(rtdb, `rooms/${currentRoomId}`);
    const unsubscribe = onValue(
      roomRef, 
      (snapshot) => {
        setRoomLoading(false);
        if (snapshot.exists()) {
          setRoomData(snapshot.val());
          setRoomError(null);
        } else {
          setRoomError(`Chủ phòng đã rời hoặc phòng "${currentRoomId}" đã được giải tán!`);
          setRoomData(null);
          try {
            const rememberedGuestRoom = JSON.parse(localStorage.getItem("karaoke_guest_room") || "null");
            if (rememberedGuestRoom?.roomId === currentRoomId) {
              localStorage.removeItem("karaoke_guest_room");
            }
          } catch (error) {
            localStorage.removeItem("karaoke_guest_room");
          }
        }
      },
      (error) => {
        setRoomLoading(false);
        console.error("RTDB Room Listener Error:", error);
        const message = String(error?.message || "").toLowerCase();
        setRoomError(message.includes("permission_denied") || message.includes("permission denied")
          ? "Không thể truy cập phòng này. Hãy kiểm tra mã phòng hoặc liên hệ hỗ trợ."
          : "Không thể tải thông tin phòng. Hãy kiểm tra kết nối rồi thử lại.");
      }
    );

    return () => unsubscribe();
  }, [currentRoomId]);

  // Screen WakeLock management
  useEffect(() => {
    if (currentRoomId) {
      requestWakeLock().then((active) => setWakeLockActive(active));
    } else {
      releaseWakeLock();
      setWakeLockActive(false);
    }

    return () => {
      releaseWakeLock();
    };
  }, [currentRoomId]);

  // Realtime Presence: Track user in rooms/${currentRoomId}/members/${user.uid}
  useEffect(() => {
    if (!currentRoomId || !user?.uid || !rtdb || !roomData?.info?.hostUid) return;

    const memberRef = ref(rtdb, `rooms/${currentRoomId}/members/${user.uid}`);
    const connectedRef = ref(rtdb, ".info/connected");
    const memberData = {
      uid: user.uid,
      name: user.isAnonymous
        ? guestRoomName || user.displayName || (isHost ? "Host" : "Khách")
        : user.displayName || "Thành viên",
      photoURL: user.photoURL || null,
      isHost: Boolean(isHost),
      joinedAt: Date.now()
    };

    let active = true;
    let disconnectRef = null;
    let registering = false;
    let connectionGeneration = 0;
    const unsubscribe = onValue(connectedRef, async (snapshot) => {
      if (!snapshot.val()) {
        connectionGeneration += 1;
        registering = false;
        return;
      }
      if (registering) return;
      registering = true;
      const generation = connectionGeneration;
      try {
        disconnectRef = onDisconnect(memberRef);
        await disconnectRef.remove();
        if (!active || generation !== connectionGeneration) return;

        const stateSnapshot = await get(ref(rtdb, `rooms/${currentRoomId}/members/_state`));
        if (stateSnapshot.exists()) {
          setRoomError("Phòng này đang được đóng vì không còn người tham gia.");
          return;
        }
        await set(memberRef, memberData);
        if (!active || generation !== connectionGeneration) await remove(memberRef);
      } catch (error) {
        console.error("Failed to register room presence:", error);
        if (active) setRoomError("Không thể tham gia phòng. Hãy kiểm tra kết nối rồi thử lại.");
      } finally {
        if (generation === connectionGeneration) registering = false;
      }
    });

    return () => {
      active = false;
      unsubscribe();
      remove(memberRef).catch((error) => console.warn("Failed to clear room presence:", error));
      disconnectRef?.cancel().catch(() => {});
    };
  }, [currentRoomId, roomData?.info?.hostUid, user?.uid, user?.displayName, user?.isAnonymous, guestRoomName, isHost]);

  // Sorted list of current members in room
  const membersListRef = useRef([]);
  const membersList = useMemo(() => {
    const nextMembers = Object.entries(roomData?.members || {})
      .filter(([key, member]) => key !== "_state" && member != null)
      .map(([uid, member]) => ({
        uid,
        name: member.name,
        photoURL: member.photoURL,
        isHost: Boolean(member.isHost),
        joinedAt: member.joinedAt || 0,
        hostVolume: member.hostVolume,
        videoDisabled: Boolean(roomData?.memberVideoDisabled?.[uid])
      }))
      .sort((a, b) => {
      if (a.isHost) return -1;
      if (b.isHost) return 1;
      return (a.joinedAt || 0) - (b.joinedAt || 0);
      });

    const previousMembers = membersListRef.current;
    if (previousMembers.length === nextMembers.length && previousMembers.every((member, index) => (
      areShallowEqual(member, nextMembers[index])
    ))) return previousMembers;

    membersListRef.current = nextMembers;
    return nextMembers;
  }, [roomData?.members, roomData?.memberVideoDisabled]);

  const memberCount = membersList.length;

  // Convert queue object to sorted array by `order`
  const queueItemsRef = useRef([]);
  const queueItems = useMemo(() => {
    const nextItems = getRoomQueueItems(roomData);
    const previousItems = queueItemsRef.current;
    if (previousItems.length === nextItems.length && previousItems.every((item, index) => (
      areShallowEqual(item, nextItems[index])
    ))) return previousItems;

    queueItemsRef.current = nextItems;
    return nextItems;
  }, [roomData?.queue, roomData?.memberQueue]);
  const maxSongsPerMember = Math.min(MAX_MEMBER_QUEUE_LIMIT, Math.max(
    1,
    Number(roomData?.queueSettings?.maxSongsPerMember) || DEFAULT_MEMBER_QUEUE_LIMIT
  ));
  const roomSettings = useMemo(() => getRoomSettings(roomData?.roomSettings), [roomData?.roomSettings]);
  const currentMemberQueueCount = user?.uid
    ? queueItems.filter((item) => item.addedByUid === user.uid).length
    : 0;
  const locallyQueuedAddsInProgress = queueItems.filter((item) =>
    item.addedByUid === user?.uid && pendingQueueEntryIdsRef.current.has(item.queueId)
  ).length;
  const queueSlotsUsed = Math.max(0, currentMemberQueueCount + queueAddsInProgress - locallyQueuedAddsInProgress);
  const queueLimitReached = queueSlotsUsed >= maxSongsPerMember;

  // Handle Join Room from Lobby
  const handleJoinRoom = (code, asCreator = false, roomGuestName = "") => {
    const trimmedGuestName = roomGuestName.trim();
    setGuestRoomName(trimmedGuestName);
    if (!asCreator && trimmedGuestName) {
      try {
        localStorage.setItem("karaoke_guest_room", JSON.stringify({
          roomId: code,
          guestName: trimmedGuestName,
          uid: user?.isAnonymous ? user.uid : null
        }));
      } catch (error) {
        console.warn("Could not remember the guest room:", error);
      }
    }
    if (user && !user.isAnonymous) {
      try {
        localStorage.setItem("karaoke_member_room", JSON.stringify({
          roomId: code,
          uid: user.uid
        }));
      } catch (error) {
        console.warn("Could not remember the member room:", error);
      }
    }
    if (asCreator) {
      setCreatedRoomId(code);
      try {
        localStorage.setItem("karaoke_host_room_id", code);
      } catch (error) {
        console.warn("Could not remember the host room:", error);
      }
    }
    setCurrentRoomId(code);
    setRoomError(null);
    // Update browser URL query without reload
    const newUrl = `${window.location.pathname}?room=${code}`;
    window.history.pushState({ path: newUrl }, "", newUrl);
  };

  const handleAddHost = async (member) => {
    if (!isHost || !currentRoomId || !user?.uid || !member?.uid || member.uid === user.uid) return false;
    const confirmed = await showDialog({
      title: "Thêm host?",
      message: `Thêm ${member.name || "khách"} làm host? Bạn vẫn giữ quyền host.`,
      confirmLabel: "Thêm host"
    });
    if (!confirmed) return false;

    try {
      const targetRef = ref(rtdb, `rooms/${currentRoomId}/members/${member.uid}`);
      const targetSnapshot = await get(targetRef);
      if (!targetSnapshot.exists()) {
        await showAlert("Thành viên này đã rời phòng.");
        return false;
      }

      const coHostRef = ref(rtdb, `rooms/${currentRoomId}/info/coHosts/${member.uid}`);
      const result = await runTransaction(coHostRef, (isCoHost) => {
        if (isCoHost === true) return;
        return true;
      });

      if (!result.committed) {
        await showAlert("Không thể thêm host. Người này có thể đã được cấp quyền hoặc quyền host đã thay đổi.");
        return false;
      }

      return true;
    } catch (error) {
      console.error("Failed to transfer host role:", error);
      await showAlert("Không thể chuyển quyền host lúc này. Vui lòng thử lại.");
      return false;
    }
  };

  const handleRemoveHost = async (member) => {
    if (!isRoomOwner || !currentRoomId || !user?.uid || !member?.uid || member.uid === user.uid) return false;
    const confirmed = await showDialog({
      title: "Gỡ quyền host?",
      message: `Gỡ quyền host của ${member.name || "thành viên"}? Người này vẫn ở lại phòng.`,
      confirmLabel: "Gỡ host",
      variant: "danger"
    });
    if (!confirmed) return false;

    try {
      const coHostRef = ref(rtdb, `rooms/${currentRoomId}/info/coHosts/${member.uid}`);
      const result = await runTransaction(coHostRef, (isCoHost) => {
        if (isCoHost !== true) return;
        return null;
      });

      if (!result.committed) {
        await showAlert("Không thể gỡ quyền host. Hãy kiểm tra danh sách host rồi thử lại.");
        return false;
      }

      return true;
    } catch (error) {
      console.error("Failed to remove co-host:", error);
      await showAlert("Không thể gỡ quyền host lúc này. Vui lòng thử lại.");
      return false;
    }
  };

  const handleSetMemberVolume = async (member, volume) => {
    if (!isHost || !currentRoomId || !member?.uid || member.isHost) return;
    await update(ref(rtdb, `rooms/${currentRoomId}/members/${member.uid}`), {
      hostVolume: Math.max(0, Math.min(100, Number(volume)))
    });
  };

  const handleSetMemberVideoDisabled = async (member, videoDisabled) => {
    if (!isHost || !currentRoomId || !member?.uid || member.isHost) return;
    try {
      await set(ref(rtdb, `rooms/${currentRoomId}/memberVideoDisabled/${member.uid}`), Boolean(videoDisabled));
    } catch (error) {
      console.error("Could not change member video visibility:", error);
      await showAlert("Không thể thay đổi màn hình video của thành viên này. Hãy thử lại.");
    }
  };

  // Handle Leave Room: If Host leaves, remove the room completely from RTDB
  const handleLeaveRoom = async () => {
    const targetRoomId = currentRoomId;

    if (isRoomOwner && targetRoomId && !roomError) {
      const confirmed = await showDialog({
        title: "Giải tán phòng?",
        message: `Bạn là Chủ phòng (Host).\nNếu bạn rời phòng, phòng "${targetRoomId}" sẽ bị XÓA và toàn bộ thành viên sẽ được giải tán.\nBạn có chắc chắn muốn rời và xóa phòng không?`,
        confirmLabel: "Rời và xóa phòng",
        variant: "danger"
      });
      if (!confirmed) return false;

      try {
        await remove(ref(rtdb, `rooms/${targetRoomId}`));
      } catch (err) {
        console.error("Lỗi khi xóa phòng khỏi RTDB:", err);
        await showAlert("Không thể đóng phòng lúc này. Vui lòng thử lại.");
        return false;
      }
    }

    if (targetRoomId && user?.uid && rtdb && (!isRoomOwner || roomError)) {
      try {
        await remove(ref(rtdb, `rooms/${targetRoomId}/members/${user.uid}`));
      } catch (err) {
        console.error("Failed to clean up the empty room:", err);
      }
    }

    setCurrentRoomId(null);
    setCreatedRoomId(null);
    setRoomData(null);
    setRoomError(null);
    setGuestRoomName("");
    setUrlRoomCode("");
    try {
      const rememberedGuestRoom = JSON.parse(localStorage.getItem("karaoke_guest_room") || "null");
      if (rememberedGuestRoom?.roomId === targetRoomId) {
        localStorage.removeItem("karaoke_guest_room");
      }
      if (localStorage.getItem("karaoke_host_room_id") === targetRoomId) {
        localStorage.removeItem("karaoke_host_room_id");
      }
      const rememberedMemberRoom = JSON.parse(localStorage.getItem("karaoke_member_room") || "null");
      if (rememberedMemberRoom?.roomId === targetRoomId) {
        localStorage.removeItem("karaoke_member_room");
      }
    } catch (error) {
      console.warn("Could not clear the remembered host room:", error);
    }
    const cleanUrl = window.location.pathname;
    window.history.pushState({ path: cleanUrl }, "", cleanUrl);
    return true;
  };

  const handleLogout = async () => {
    if (currentRoomId && !(await handleLeaveRoom())) return;
    await logout();
  };

  // Add song to Queue
  const handleAddToQueue = async (song) => {
    if (!currentRoomId || !user?.uid) return;
    if (!isHost && !roomSettings.allowGuestAddSongs) {
      throw new Error("Host đang tạm khóa chức năng thêm bài hát cho khách.");
    }

    // If the room is idle and the queue is empty, play the first song immediately
    // for hosts. Guests still enqueue normally so the host client auto-plays it
    // without relaxing Firebase playback security rules.
    const isRoomPlaybackIdle = !roomData?.playback?.videoId || roomData?.playback?.state === "idle";
    if (isHost && roomSettings.autoPlayFirstSong && isRoomPlaybackIdle && queueItems.length === 0 && queueAddsInProgressRef.current === 0) {
      await handlePlayNow(song);
      return { id: null, ownerUid: user.uid, order: 0, position: 0, autoPlayed: true };
    }

    const activeLimit = maxSongsPerMember;
    const limitError = `Bạn đã đạt giới hạn ${activeLimit} bài đang chờ. Hãy đợi phát bớt bài hoặc nhờ host tăng giới hạn.`;
    const queuedForMember = queueItems.filter((item) => item.addedByUid === user.uid).length;
    const visiblePendingAdds = queueItems.filter((item) =>
      item.addedByUid === user.uid && pendingQueueEntryIdsRef.current.has(item.queueId)
    ).length;
    if (queuedForMember + queueAddsInProgressRef.current - visiblePendingAdds >= activeLimit) {
      throw new Error(limitError);
    }

    queueAddsInProgressRef.current += 1;
    setQueueAddsInProgress(queueAddsInProgressRef.current);
    let pendingQueueEntryId = null;
    try {
      const memberQueueRef = ref(rtdb, `rooms/${currentRoomId}/memberQueue/${user.uid}`);
      const memberQueueSnapshot = await get(memberQueueRef);
      const currentMemberQueue = memberQueueSnapshot.val() || {};
      const legacyPendingCount = queueItems.filter((item) =>
        item.queueSource === "queue" && item.addedByUid === user.uid
      ).length;
      const currentMemberItems = Object.values(currentMemberQueue).filter((item) => item?.videoId);
      if (currentMemberItems.length + legacyPendingCount >= activeLimit) throw new Error(limitError);
      const availableSlots = Array.from({ length: activeLimit }, (_, index) => String(index + 1))
        .filter((slot) => currentMemberQueue[slot] == null);

      const maxOrder = queueItems.length > 0
        ? Math.max(...queueItems.map((q) => q.order || 0))
        : 0;

      const sequenceRef = ref(rtdb, `rooms/${currentRoomId}/queueSequence`);
      const sequenceResult = await runTransaction(sequenceRef, (currentSequence) => {
        const sequence = Number.isFinite(currentSequence) ? currentSequence : 0;
        return Math.max(sequence + 1, maxOrder + 1);
      });
      if (!sequenceResult.committed) {
        throw new Error("Không thể xếp thứ tự bài hát. Vui lòng thử lại.");
      }
      const order = sequenceResult.snapshot.val();
      const customSingerName = isHost ? String(song.addedBy || "").trim() : "";
      const defaultAdderName = roomData?.members?.[user.uid]?.name || user.displayName || (isHost ? "Host" : "Khách");
      const queueItem = {
        videoId: song.videoId,
        title: song.title,
        thumbnail: song.thumbnail,
        addedBy: customSingerName || defaultAdderName,
        addedByUid: user.uid,
        order,
        createdAt: getServerTime()
      };
      let committedSlot = null;
      for (const slot of availableSlots) {
        const queueEntryRef = ref(rtdb, `rooms/${currentRoomId}/memberQueue/${user.uid}/${slot}`);
        const queueResult = await runTransaction(queueEntryRef, (currentItem) => {
          if (currentItem != null) return;
          return queueItem;
        });
        if (queueResult.committed) {
          committedSlot = slot;
          break;
        }
      }
      if (!committedSlot) {
        const latestSnapshot = await get(memberQueueRef);
        const latestItems = Object.values(latestSnapshot.val() || {}).filter((item) => item?.videoId);
        if (latestItems.length + legacyPendingCount >= activeLimit) throw new Error(limitError);
        throw new Error("Không thể thêm bài vào hàng chờ. Vui lòng thử lại.");
      }
      pendingQueueEntryId = committedSlot;
      pendingQueueEntryIdsRef.current.add(pendingQueueEntryId);
      return { id: committedSlot, ownerUid: user.uid, order, position: queueItems.length + 1 };
    } finally {
      if (pendingQueueEntryId) pendingQueueEntryIdsRef.current.delete(pendingQueueEntryId);
      queueAddsInProgressRef.current = Math.max(0, queueAddsInProgressRef.current - 1);
      setQueueAddsInProgress(queueAddsInProgressRef.current);
    }
  };

  const handleUndoQueueAddition = async (itemId) => {
    if (!currentRoomId || !user?.uid || !itemId) return false;
    const itemRef = ref(rtdb, `rooms/${currentRoomId}/memberQueue/${user.uid}/${itemId}`);
    const snapshot = await get(itemRef);
    if (!snapshot.exists() || snapshot.val()?.addedByUid !== user.uid) return false;
    await remove(itemRef);
    return true;
  };

  const handleSetQueueLimit = async (limit) => {
    if (!isHost || !currentRoomId) return;
    const nextLimit = Math.min(MAX_MEMBER_QUEUE_LIMIT, Math.max(1, Number(limit) || DEFAULT_MEMBER_QUEUE_LIMIT));
    try {
      await update(ref(rtdb, `rooms/${currentRoomId}/queueSettings`), {
        maxSongsPerMember: nextLimit
      });
    } catch (error) {
      console.error("Could not update the per-member queue limit:", error);
      await showAlert("Không thể cập nhật giới hạn bài chờ. Vui lòng thử lại.");
    }
  };

  const handleUpdateRoomSetting = async (key, value) => {
    if (!isHost || !currentRoomId) return;
    try {
      await update(ref(rtdb, `rooms/${currentRoomId}/roomSettings`), {
        [key]: Boolean(value)
      });
    } catch (error) {
      console.error("Could not update room setting:", error);
      await showAlert("Không thể cập nhật cài đặt phòng. Vui lòng thử lại.");
    }
  };

  const handleResetRoomSettings = async () => {
    if (!isHost || !currentRoomId) return;
    try {
      await set(ref(rtdb, `rooms/${currentRoomId}/roomSettings`), createInitialRoomSettings());
    } catch (error) {
      console.error("Could not reset room settings:", error);
      await showAlert("Không thể khôi phục cài đặt mặc định. Vui lòng thử lại.");
    }
  };

  const handleToggleFullscreenQR = async () => {
    if (!isHost || !currentRoomId) return;
    const isCurrentlyShown = roomData?.playback?.showFullscreenQR !== false;
    await update(ref(rtdb, `rooms/${currentRoomId}/playback`), {
      showFullscreenQR: !isCurrentlyShown
    });
  };

  const handleToggleMemberMute = async () => {
    if (!isHost || !currentRoomId) return;
    await update(ref(rtdb, `rooms/${currentRoomId}/playback`), {
      memberMuted: !roomData?.playback?.memberMuted,
      memberMuteTrigger: Date.now()
    });
  };

  const handleToggleMemberFullscreen = async () => {
    if (!isHost || !currentRoomId) return;
    await update(ref(rtdb, `rooms/${currentRoomId}/playback`), {
      memberFullscreen: !roomData?.playback?.memberFullscreen,
      memberFullscreenTrigger: Date.now()
    });
  };

  // Host: Play a song immediately (Play Now)
  const handlePlayNow = async (song) => {
    if (!isHost || !currentRoomId) return;
    // Give every YouTube iframe time to load the new video before its shared start.
    const startAtServerTime = getServerTime() + 3000;

    await update(ref(rtdb, `rooms/${currentRoomId}/playback`), {
      videoId: song.videoId,
      title: song.title,
      state: "playing",
      anchorServerTime: startAtServerTime,
      pausedAt: 0,
      duration: song.videoId === roomData?.playback?.videoId
        ? (roomData?.playback?.duration ?? null)
        : null,
      advanceToken: createPlaybackToken(user.uid)
    });

    // If item was in queue, remove it
    if (song.dbPath) {
      await remove(ref(rtdb, `rooms/${currentRoomId}/${song.dbPath}`));
    }
  };

  // Any player can advance on video end. Each device transacts against the
  // same playback record, so only the first request for the ended video wins.
  const handleNextSong = async (_endedAt, endedVideoId) => {
    if (!currentRoomId || !user?.uid) return;
    const expectedVideoId = endedVideoId || (isHost ? roomData?.playback?.videoId : null);
    if (!expectedVideoId && !isHost) return;
    const requestKey = `${currentRoomId}:${expectedVideoId || "empty"}`;
    if (pendingAdvanceRequestsRef.current.has(requestKey)) return;
    pendingAdvanceRequestsRef.current.add(requestKey);

    let advanceRequestRef;
    let advanceRequestCreated = false;
    try {
      const roomSnapshot = await get(ref(rtdb, `rooms/${currentRoomId}`));
      const room = roomSnapshot.val();
      const currentPlayback = room?.playback;
      if (!currentPlayback || (expectedVideoId && currentPlayback.videoId !== expectedVideoId)) return;
      if (endedVideoId && currentPlayback.state !== "playing") return;

      let nextEntry = getRoomQueueItems(room)[0] || null;
      // A manual host skip with an empty queue should leave the current song
      // alone. Natural completion moves playback to idle so a newly queued song
      // can start automatically.
      if (isHost && !endedVideoId && !nextEntry) return;

      const playbackRef = ref(rtdb, `rooms/${currentRoomId}/playback`);
      const previousAdvanceToken = currentPlayback.advanceToken ?? null;
      let requestToken = createPlaybackToken(user.uid);

      if (!isHost) {
        // A member can only write the exact queue item they requested for the
        // currently playing video. RTDB Rules validate this before allowing
        // the playback transaction below.
        if (!endedVideoId || currentPlayback.state !== "playing") return;
        const nextSong = nextEntry;
        advanceRequestRef = ref(rtdb, `rooms/${currentRoomId}/advanceClaims/${user.uid}`);
        const proposedClaim = {
          requestedBy: user.uid,
          videoId: currentPlayback.videoId,
          expectedAdvanceToken: previousAdvanceToken,
          queueId: nextSong?.queueId || "__none__",
          queueOwnerUid: nextSong?.queueOwnerUid || "__none__",
          queueSource: nextSong?.queueSource || "__none__",
          nextVideoId: nextSong?.videoId || "__none__",
          nextTitle: nextSong?.title || "__none__",
          requestToken,
          requestedAt: getServerTime()
        };
        const claimResult = await runTransaction(advanceRequestRef, (currentClaim) => {
          const claimIsForThisPlayback = currentClaim?.videoId === currentPlayback.videoId &&
            (currentClaim.expectedAdvanceToken ?? null) === previousAdvanceToken &&
            Number.isFinite(currentClaim.requestedAt) &&
            getServerTime() - currentClaim.requestedAt <= 15000;
          return claimIsForThisPlayback ? currentClaim : proposedClaim;
        });
        if (!claimResult.committed) return;
        advanceRequestCreated = true;
        const claim = claimResult.snapshot.val();
        requestToken = claim.requestToken;
        if (claim.queueId === "__none__") {
          nextEntry = null;
        } else {
          const claimedSong = getRoomQueueItems(room).find((item) =>
            item.queueId === claim.queueId &&
            item.queueOwnerUid === claim.queueOwnerUid &&
            item.queueSource === claim.queueSource
          );
          if (!claimedSong || claimedSong.videoId !== claim.nextVideoId || claimedSong.title !== claim.nextTitle) return;
          nextEntry = claimedSong;
        }
      }

      const result = await runTransaction(playbackRef, (latestPlayback) => {
        if (!latestPlayback || latestPlayback.videoId !== currentPlayback.videoId) return;
        if ((latestPlayback.advanceToken ?? null) !== previousAdvanceToken) return;
        if (endedVideoId && latestPlayback.state !== "playing") return;

        if (nextEntry) {
          return {
            ...latestPlayback,
            videoId: nextEntry.videoId,
            title: nextEntry.title,
            state: "playing",
            anchorServerTime: getServerTime() + 3000,
            pausedAt: 0,
            duration: nextEntry.videoId === latestPlayback.videoId
              ? (latestPlayback.duration ?? null)
              : null,
            advanceToken: requestToken
          };
        }

        return {
          ...latestPlayback,
          videoId: null,
          title: "",
          state: "idle",
          anchorServerTime: null,
          pausedAt: 0,
          duration: null,
          advanceToken: requestToken
        };
      });

      // Remove the queue item only after the playback transaction wins.
      if (result.committed && nextEntry) {
        await remove(ref(rtdb, `rooms/${currentRoomId}/${nextEntry.dbPath}`));
      }
    } catch (error) {
      console.warn("Could not advance the room playback:", error);
    } finally {
      if (advanceRequestRef && advanceRequestCreated) {
        await runTransaction(advanceRequestRef, (claim) => {
          if (claim?.requestToken !== requestToken) return;
          return null;
        }).catch((error) => {
          console.warn("Could not clear the playback advance request:", error);
        });
      }
      pendingAdvanceRequestsRef.current.delete(requestKey);
    }
  };

  // Host: Reorder Queue items (drag & drop)
  const handleReorderQueue = async (newOrderedItems) => {
    if (!isHost || !currentRoomId) return;
    const updates = {};
    newOrderedItems.forEach((item, index) => {
      updates[`rooms/${currentRoomId}/${item.dbPath}/order`] = index + 1;
    });
    await update(ref(rtdb), updates);
  };

  // Host: Remove from Queue
  const handleRemoveFromQueue = async (item) => {
    if (!isHost || !currentRoomId) return;
    const confirmed = await showDialog({
      title: "Xóa bài khỏi danh sách?",
      message: `Bạn có chắc chắn muốn xóa bài "${item?.title || "bài hát này"}" khỏi danh sách chờ không?`,
      confirmLabel: "Xóa bài",
      variant: "danger"
    });
    if (!confirmed) return;
    await remove(ref(rtdb, `rooms/${currentRoomId}/${item.dbPath}`));
  };

  const stableHandleAddHost = useStableCallback(handleAddHost);
  const stableHandleRemoveHost = useStableCallback(handleRemoveHost);
  const stableHandleSetMemberVolume = useStableCallback(handleSetMemberVolume);
  const stableHandleSetMemberVideoDisabled = useStableCallback(handleSetMemberVideoDisabled);
  const stableHandleLeaveRoom = useStableCallback(handleLeaveRoom);
  const stableHandleLogout = useStableCallback(handleLogout);
  const stableHandleAddToQueue = useStableCallback(handleAddToQueue);
  const stableHandleUndoQueueAddition = useStableCallback(handleUndoQueueAddition);
  const stableHandleSetQueueLimit = useStableCallback(handleSetQueueLimit);
  const stableHandlePlayNow = useStableCallback(handlePlayNow);
  const stableHandleNextSong = useStableCallback(handleNextSong);
  const stableHandleReorderQueue = useStableCallback(handleReorderQueue);
  const stableHandleRemoveFromQueue = useStableCallback(handleRemoveFromQueue);
  const stableHandleHostFullscreenToggle = useStableCallback(() => hostFullscreenToggleRef.current?.());

  // Auto-play the first queued song when a guest adds it to an idle room.
  useEffect(() => {
    const isRoomPlaybackIdle = !roomData?.playback?.videoId || roomData?.playback?.state === "idle";
    if (!isHost || !currentRoomId || !roomSettings.autoPlayFirstSong || !isRoomPlaybackIdle) {
      autoPlayAttemptedIdRef.current = null;
      return;
    }

    const firstItem = queueItems[0];
    if (!firstItem) {
      autoPlayAttemptedIdRef.current = null;
      return;
    }

    const autoPlayKey = `${currentRoomId}:${firstItem.id}:${firstItem.videoId}`;
    if (autoPlayAttemptedIdRef.current === autoPlayKey) return;
    autoPlayAttemptedIdRef.current = autoPlayKey;

    stableHandlePlayNow(firstItem).catch((error) => {
      console.warn("Could not auto-play the first queued song:", error);
      if (autoPlayAttemptedIdRef.current === autoPlayKey) {
        autoPlayAttemptedIdRef.current = null;
      }
    });
  }, [isHost, currentRoomId, roomSettings.autoPlayFirstSong, roomData?.playback?.videoId, roomData?.playback?.state, queueItems, stableHandlePlayNow]);
  const handleOpenQR = useCallback(() => setIsQROpen(true), []);
  const handleOpenSettings = useCallback(() => setIsSettingsOpen(true), []);
  const handleHostOpenSearch = useCallback(() => setHostMobileTab("search"), []);
  const handleHostSearchBack = useCallback(() => setHostMobileTab("queue"), []);
  const handleMemberSearchBack = useCallback(() => setMobileTab("queue"), []);

  const currentPlayingVideoId = roomData?.playback?.state === "playing"
    ? roomData.playback.videoId
    : null;

  if (authLoading && isConfigured) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-center p-4">
        <div className="w-12 h-12 rounded-full border-4 border-emerald-500/20 border-t-emerald-400 animate-spin mb-4"></div>
        <p className="text-sm font-semibold text-slate-300">Đang mở ứng dụng...</p>
      </div>
    );
  }

  return (
    <div className="app-shell min-h-screen text-slate-100 flex flex-col font-sans selection:bg-emerald-500 selection:text-slate-950">
      {/* Top Navigation: Hidden when player is in fullscreen mode */}
      {!isPlayerFullscreen && (
        <Navbar
          roomId={currentRoomId}
          isHost={isHost}
          isRoomOwner={isRoomOwner}
          ownerUid={roomData?.info?.hostUid}
          onOpenQR={handleOpenQR}
          onOpenSettings={handleOpenSettings}
          onLeaveRoom={stableHandleLeaveRoom}
          onLogout={stableHandleLogout}
          onAddHost={stableHandleAddHost}
          onRemoveHost={stableHandleRemoveHost}
          onSetMemberVolume={stableHandleSetMemberVolume}
          onSetMemberVideoDisabled={stableHandleSetMemberVideoDisabled}
          wakeLockActive={wakeLockActive}
          memberCount={memberCount}
          membersList={membersList}
        />
      )}

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col">
        {!currentRoomId ? (
          /* Lobby Screen (Create / Join Room) */
          <RoomLobby
            onJoinRoom={handleJoinRoom}
            onNotify={showAlert}
            urlRoomCode={urlRoomCode}
            pendingCreateRoom={pendingCreateRoom}
            onClearPendingCreate={() => setPendingCreateRoom(false)}
            onRequireAuth={({ requiredGoogle, title, pendingRoomCode, pendingAction }) => {
              setAuthModalConfig({
                isOpen: true,
                requiredGoogle,
                title,
                pendingRoomCode,
                pendingAction
              });
            }}
          />
        ) : roomLoading && !roomData ? (
          /* Loading Room State */
          <div className="flex-1 flex flex-col items-center justify-center py-20 px-4 text-center">
            <div className="w-14 h-14 rounded-full border-4 border-emerald-500/20 border-t-emerald-400 animate-spin mb-4"></div>
            <h3 className="text-xl font-bold text-white mb-1">
              Đang kết nối phòng {currentRoomId}...
            </h3>
            <p className="text-xs text-slate-400 max-w-sm">
              Đang kết nối với phòng hát và tải video
            </p>
          </div>
        ) : roomError ? (
          /* Error State (e.g. Permission Denied) */
          <div className="flex-1 max-w-2xl mx-auto p-6 flex flex-col items-center justify-center text-center">
            <div className="w-16 h-16 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 mb-4">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-white mb-2">Không thể tải dữ liệu phòng</h3>
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 px-4 py-2.5 rounded-xl mb-6">
              {roomError}
            </p>

            <div className="flex gap-3">
              <button
                onClick={() => window.location.reload()}
                className="ui-primary-button flex min-h-11 items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Tải lại trang</span>
              </button>
              <button
                onClick={handleLeaveRoom}
                className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold border border-slate-700 transition"
              >
                <LogOut className="w-4 h-4" />
                <span>Về sảnh chính</span>
              </button>
            </div>
          </div>
        ) : (
          /* Room Active View */
          <Suspense fallback={(
            <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-300" />
              <span>Đang tải giao diện phòng...</span>
            </div>
          )}>
          <div className="flex min-h-0 min-w-0 flex-1 max-w-none w-full mx-auto p-3 md:p-6 flex-col">
            {/* Host Layout: Responsive 2-column on PC, Tab-based on Mobile */}
            {isHost ? (
              <div className="flex min-w-0 flex-col flex-1 pb-16 lg:pb-0">
                <div className="grid min-w-0 grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-start">
                  {/* Left Column (Desktop 8 cols, Mobile 1 col): Player, Controls & Mobile Tabs */}
                  <div className="min-w-0 lg:col-span-8 flex flex-col space-y-3">
                    <ErrorBoundary>
                      <KaraokePlayer
                        roomId={currentRoomId}
                        memberId={user?.uid}
                        peerPositions={roomData?.members}
                        isHost={true}
                        externalPlayerRef={hostPlayerRef}
                        playback={roomData?.playback}
                        nextSongTitle={queueItems[0]?.title}
                        nextSongSinger={queueItems[0]?.addedBy}
                        onSongEnd={stableHandleNextSong}
                        onFullscreenChange={setIsPlayerFullscreen}
                        fullscreenToggleRef={hostFullscreenToggleRef}
                        isMobileSearchOpen={hostMobileTab === "search"}
                        onOpenSearch={handleHostOpenSearch}
                      />
                    </ErrorBoundary>

                    <HostControls
                      roomId={currentRoomId}
                      playback={roomData?.playback}
                      peerPositions={roomData?.members}
                      hasNextSong={queueItems.length > 0}
                      onNextSong={stableHandleNextSong}
                      isFullscreen={isPlayerFullscreen}
                      onToggleFullscreen={stableHandleHostFullscreenToggle}
                      playerRef={hostPlayerRef}
                    />

                    {/* Mobile Host Tab Switcher (<lg only) */}
                    <div className="tab-frame mobile-room-tabs lg:hidden flex w-full min-w-0 items-stretch gap-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
                      <button
                        onClick={() => setHostMobileTab("queue")}
                        className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 px-2 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                          hostMobileTab === "queue"
                            ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/15"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        <ListMusic className="w-4 h-4" />
                        <span>Hàng chờ ({queueItems.length})</span>
                      </button>

                      <button
                        onClick={() => setHostMobileTab("search")}
                        className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 px-2 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
                          hostMobileTab === "search"
                            ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/15"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        <Search className="w-4 h-4" />
                        <span>Tìm bài mới</span>
                      </button>

                    </div>

                    {/* Mobile Tab Content for Host (<lg only) */}
                    <div className="lg:hidden">
                      {hostMobileTab === "queue" && (
                        <QueueList
                          queueItems={queueItems}
                          isHost={true}
                          queueLimit={maxSongsPerMember}
                          onQueueLimitChange={stableHandleSetQueueLimit}
                          onReorder={stableHandleReorderQueue}
                          onPlayNow={stableHandlePlayNow}
                          onRemove={stableHandleRemoveFromQueue}
                        />
                      )}

                      {hostMobileTab === "search" && (
                        <SongSearch
                          isHost={true}
                          hostName={roomData?.members?.[user?.uid]?.name || user?.displayName || "Host"}
                          roomSettings={roomSettings}
                          queueSlotsUsed={queueSlotsUsed}
                          queueLimit={maxSongsPerMember}
                          onBack={handleHostSearchBack}
                          onAddToQueue={stableHandleAddToQueue}
                          onUndoAdd={stableHandleUndoQueueAddition}
                          onPlayNow={stableHandlePlayNow}
                          currentPlayingVideoId={currentPlayingVideoId}
                        />
                      )}

                    </div>

                  </div>

                  {/* Right 30% (4 columns): Search & Queue for Host (Desktop only >= lg) */}
                  <div className="hidden lg:flex lg:col-span-4 flex-col space-y-4 h-[calc(100vh-100px)] sticky top-16">
                    {/* Search Section */}
                    <div className={`min-h-0 overflow-hidden transition-all duration-200 ${isDesktopQueueCollapsed ? "flex-1" : "flex-[1.15]"}`}>
                      <SongSearch
                        isHost={true}
                        hostName={roomData?.members?.[user?.uid]?.name || user?.displayName || "Host"}
                        roomSettings={roomSettings}
                        queueSlotsUsed={queueSlotsUsed}
                        queueLimit={maxSongsPerMember}
                        onAddToQueue={stableHandleAddToQueue}
                        onUndoAdd={stableHandleUndoQueueAddition}
                        onPlayNow={stableHandlePlayNow}
                        currentPlayingVideoId={currentPlayingVideoId}
                        onSearchResultsChange={handleDesktopSearchResultsChange}
                      />
                    </div>

                    {/* Drag & Drop Queue Section */}
                    {isDesktopQueueCollapsed ? (
                      <button
                        type="button"
                        onClick={() => setDesktopQueueOverrideOpen(true)}
                        aria-label={`Mở rộng danh sách chờ (${queueItems.length} bài)`}
                        className="flex flex-shrink-0 w-full items-center justify-between gap-3 rounded-2xl border border-indigo-400/25 bg-slate-900/90 px-4 py-3 text-left shadow-lg transition hover:border-emerald-400/40 hover:bg-slate-800/90"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <ListMusic className="h-5 w-5 flex-shrink-0 text-emerald-300" aria-hidden="true" />
                          <span className="flex-shrink-0 text-sm font-bold text-white">Danh sách chờ</span>
                          <span className="flex-shrink-0 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-xs font-bold text-emerald-200">
                            {queueItems.length}
                          </span>
                          {queueItems[0]?.title && (
                            <span className="min-w-0 truncate text-xs text-slate-400">
                              · Tiếp: {queueItems[0].title}
                            </span>
                          )}
                        </div>
                        <span className="flex flex-shrink-0 items-center gap-1 text-xs font-semibold text-emerald-300">
                          <span>Mở</span>
                          <ChevronUp className="h-4 w-4" aria-hidden="true" />
                        </span>
                      </button>
                    ) : (
                      <div className="flex-1 min-h-0 overflow-visible">
                        <QueueList
                          queueItems={queueItems}
                          isHost={true}
                          queueLimit={maxSongsPerMember}
                          onQueueLimitChange={stableHandleSetQueueLimit}
                          onReorder={stableHandleReorderQueue}
                          onPlayNow={stableHandlePlayNow}
                          onRemove={stableHandleRemoveFromQueue}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Member UX Layout (Responsive for Mobile & Desktop - Single Player Instance) */
              <div className="grid min-h-0 min-w-0 grid-cols-1 lg:grid-cols-12 gap-5 flex-1 items-stretch -mb-3 md:-mb-6 pb-[env(safe-area-inset-bottom)] lg:mb-0 lg:items-start lg:pb-6">
                {/* Left/Top: KaraokePlayer & Mobile Tabs */}
                <div className="min-w-0 lg:col-span-8 flex min-h-0 flex-1 flex-col space-y-4">
                  <div className={isPlayerFullscreen ? "relative z-50" : "sticky top-14 z-30 bg-slate-950 pb-2 -mx-3 px-3 lg:static lg:bg-transparent lg:pb-0 lg:mx-0 lg:px-0"}>
                    <ErrorBoundary>
                      <KaraokePlayer
                        roomId={currentRoomId}
                        memberId={user?.uid}
                        peerPositions={roomData?.members}
                        isHost={false}
                        videoDisabled={Boolean(roomData?.memberVideoDisabled?.[user?.uid])}
                        playback={roomData?.playback}
                        nextSongTitle={queueItems[0]?.title}
                        nextSongSinger={queueItems[0]?.addedBy}
                        onSongEnd={stableHandleNextSong}
                        onFullscreenChange={setIsPlayerFullscreen}
                        isMobileSearchOpen={mobileTab === "search"}
                      />
                    </ErrorBoundary>

                    {/* Mobile Tab Switcher (<lg only) */}
                    <div className="tab-frame mobile-room-tabs lg:hidden flex w-full min-w-0 items-stretch gap-1 bg-slate-900 p-1 rounded-xl mt-3 border border-slate-800">
                      <button
                        onClick={() => setMobileTab("queue")}
                        className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                          mobileTab === "queue"
                            ? "bg-emerald-500 text-slate-950 shadow-md"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        <ListMusic className="w-4 h-4" />
                        <span>Hàng chờ ({queueItems.length})</span>
                      </button>

                      <button
                        onClick={() => setMobileTab("search")}
                        className={`flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
                          mobileTab === "search"
                            ? "bg-emerald-500 text-slate-950 shadow-md"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        <Search className="w-4 h-4" />
                        <span>Tìm bài mới</span>
                      </button>

                    </div>
                  </div>

                  {/* Content on Mobile based on Tab (<lg) */}
                  <div className="lg:hidden mt-2 flex min-h-0 flex-1 flex-col">
                    {mobileTab === "queue" ? (
                      <QueueList
                        queueItems={queueItems}
                        isHost={false}
                        queueLimit={maxSongsPerMember}
                        onReorder={stableHandleReorderQueue}
                        onPlayNow={stableHandlePlayNow}
                        onRemove={stableHandleRemoveFromQueue}
                      />
                    ) : mobileTab === "search" ? (
                      <SongSearch
                        isHost={false}
                        roomSettings={roomSettings}
                        queueSlotsUsed={queueSlotsUsed}
                        queueLimit={maxSongsPerMember}
                        onBack={handleMemberSearchBack}
                        onAddToQueue={stableHandleAddToQueue}
                        onUndoAdd={stableHandleUndoQueueAddition}
                        onPlayNow={stableHandlePlayNow}
                        currentPlayingVideoId={currentPlayingVideoId}
                      />
                    ) : null}
                  </div>
                </div>

                {/* Right on PC (>=lg): Both Search & Queue */}
                <div className="hidden lg:flex lg:col-span-4 flex-col space-y-4 h-[calc(100vh-100px)] sticky top-16">
                  <div className={`min-h-0 overflow-hidden transition-all duration-200 ${isDesktopQueueCollapsed ? "flex-1" : "flex-[1.15]"}`}>
                    <SongSearch
                      isHost={false}
                      roomSettings={roomSettings}
                      queueSlotsUsed={queueSlotsUsed}
                      queueLimit={maxSongsPerMember}
                      onAddToQueue={stableHandleAddToQueue}
                      onUndoAdd={stableHandleUndoQueueAddition}
                      onPlayNow={stableHandlePlayNow}
                      currentPlayingVideoId={currentPlayingVideoId}
                      onSearchResultsChange={handleDesktopSearchResultsChange}
                    />
                  </div>
                  {isDesktopQueueCollapsed ? (
                    <button
                      type="button"
                      onClick={() => setDesktopQueueOverrideOpen(true)}
                      aria-label={`Mở rộng danh sách chờ (${queueItems.length} bài)`}
                      className="flex flex-shrink-0 w-full items-center justify-between gap-3 rounded-2xl border border-indigo-400/25 bg-slate-900/90 px-4 py-3 text-left shadow-lg transition hover:border-emerald-400/40 hover:bg-slate-800/90"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <ListMusic className="h-5 w-5 flex-shrink-0 text-emerald-300" aria-hidden="true" />
                        <span className="flex-shrink-0 text-sm font-bold text-white">Danh sách chờ</span>
                        <span className="flex-shrink-0 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-xs font-bold text-emerald-200">
                          {queueItems.length}
                        </span>
                        {queueItems[0]?.title && (
                          <span className="min-w-0 truncate text-xs text-slate-400">
                            · Tiếp: {queueItems[0].title}
                          </span>
                        )}
                      </div>
                      <span className="flex flex-shrink-0 items-center gap-1 text-xs font-semibold text-emerald-300">
                        <span>Mở</span>
                        <ChevronUp className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </button>
                  ) : (
                    <div className="flex-1 min-h-0 overflow-hidden">
                      <QueueList
                        queueItems={queueItems}
                        isHost={false}
                        queueLimit={maxSongsPerMember}
                        onReorder={stableHandleReorderQueue}
                        onPlayNow={stableHandlePlayNow}
                        onRemove={stableHandleRemoveFromQueue}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          </Suspense>
        )}
      </main>

      {/* Global Modals */}
      <AuthModal
        isOpen={authModalConfig.isOpen}
        requiredGoogle={authModalConfig.requiredGoogle}
        title={authModalConfig.title}
        onClose={(googleLoginSucceeded = false) => {
          const action = authModalConfig.pendingAction;
          const code = authModalConfig.pendingRoomCode;
          setAuthModalConfig((prev) => ({ 
            ...prev, 
            isOpen: false, 
            pendingRoomCode: null, 
            pendingAction: null 
          }));

          if (action === "create" && googleLoginSucceeded === true) {
            setPendingCreateRoom(true);
          } else if (code && googleLoginSucceeded === true) {
            handleJoinRoom(code, false);
          }
        }}
      />

      {isQROpen && (
        <Suspense fallback={null}>
          <QRCodeModal
            isOpen={isQROpen}
            roomId={currentRoomId}
            onClose={() => setIsQROpen(false)}
          />
        </Suspense>
      )}

      {isSettingsOpen && isHost && currentRoomId && (
        <Suspense fallback={null}>
          <HostSettingsModal
            isOpen={isSettingsOpen}
            roomId={currentRoomId}
            roomSettings={roomSettings}
            playback={roomData?.playback}
            queueLimit={maxSongsPerMember}
            onClose={() => setIsSettingsOpen(false)}
            onUpdateSetting={handleUpdateRoomSetting}
            onResetSettings={handleResetRoomSettings}
            onQueueLimitChange={stableHandleSetQueueLimit}
            onToggleFullscreenQR={handleToggleFullscreenQR}
            onToggleMemberMute={handleToggleMemberMute}
            onToggleMemberFullscreen={handleToggleMemberFullscreen}
          />
        </Suspense>
      )}

      <AppDialog
        config={dialogConfig}
        onConfirm={() => closeDialog(true)}
        onCancel={() => closeDialog(false)}
      />
    </div>
  );
}
