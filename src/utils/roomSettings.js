export const DEFAULT_ROOM_SETTINGS = Object.freeze({
  allowNonKaraokeSearch: false,
  allowHostSingerNameInput: false,
  autoPlayFirstSong: true,
  allowGuestAddSongs: true,
  allowGuestUrlPaste: true
});

export const getRoomSettings = (roomSettings) => ({
  allowNonKaraokeSearch: roomSettings?.allowNonKaraokeSearch === true,
  allowHostSingerNameInput: roomSettings?.allowHostSingerNameInput === true,
  autoPlayFirstSong: roomSettings?.autoPlayFirstSong !== false,
  allowGuestAddSongs: roomSettings?.allowGuestAddSongs !== false,
  allowGuestUrlPaste: roomSettings?.allowGuestUrlPaste !== false
});

export const createInitialRoomSettings = () => ({ ...DEFAULT_ROOM_SETTINGS });
