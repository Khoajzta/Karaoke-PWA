export const getRoomCodeFromQR = (value) => {
  const text = value?.trim();
  if (!text) return "";
  if (/^[A-Z0-9]{6}$/i.test(text)) return text.toUpperCase();

  try {
    const roomCode = new URL(text).searchParams.get("room")?.trim();
    return roomCode && /^[A-Z0-9]{6}$/i.test(roomCode) ? roomCode.toUpperCase() : "";
  } catch {
    return "";
  }
};

export const isGuestUser = (user) => !user || user.isAnonymous;

export const shouldPromptForGuestName = (user, guestName) =>
  isGuestUser(user) && !guestName?.trim();

export const getRoomOwnerName = (room) => {
  const hostName = room?.info?.hostName;
  return typeof hostName === "string" ? hostName.trim() || "Chủ phòng" : "Chủ phòng";
};
