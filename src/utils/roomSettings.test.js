import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_ROOM_SETTINGS,
  createInitialRoomSettings,
  getRoomSettings
} from "./roomSettings.js";

test("default room settings disable non-karaoke search and host singer name input", () => {
  assert.equal(DEFAULT_ROOM_SETTINGS.allowNonKaraokeSearch, false);
  assert.equal(DEFAULT_ROOM_SETTINGS.allowHostSingerNameInput, false);
  assert.equal(DEFAULT_ROOM_SETTINGS.autoPlayFirstSong, true);
  assert.equal(DEFAULT_ROOM_SETTINGS.allowGuestAddSongs, true);
  assert.equal(DEFAULT_ROOM_SETTINGS.allowGuestUrlPaste, true);
});

test("createInitialRoomSettings returns a fresh copy with defaults", () => {
  const settings = createInitialRoomSettings();
  assert.deepEqual(settings, DEFAULT_ROOM_SETTINGS);
  assert.notEqual(settings, DEFAULT_ROOM_SETTINGS);
  settings.allowNonKaraokeSearch = true;
  assert.equal(DEFAULT_ROOM_SETTINGS.allowNonKaraokeSearch, false);
});

test("getRoomSettings falls back safely when roomSettings is missing or partial", () => {
  assert.deepEqual(getRoomSettings(null), DEFAULT_ROOM_SETTINGS);
  assert.deepEqual(getRoomSettings(undefined), DEFAULT_ROOM_SETTINGS);
  assert.deepEqual(getRoomSettings({}), DEFAULT_ROOM_SETTINGS);

  assert.deepEqual(
    getRoomSettings({
      allowNonKaraokeSearch: true,
      allowGuestAddSongs: false
    }),
    {
      allowNonKaraokeSearch: true,
      allowHostSingerNameInput: false,
      autoPlayFirstSong: true,
      allowGuestAddSongs: false,
      allowGuestUrlPaste: true
    }
  );
});

test("getRoomSettings requires explicit true for opt-in settings and explicit false for opt-out settings", () => {
  const normalized = getRoomSettings({
    allowNonKaraokeSearch: "true",
    allowHostSingerNameInput: 1,
    autoPlayFirstSong: 0,
    allowGuestAddSongs: null,
    allowGuestUrlPaste: false
  });

  assert.deepEqual(normalized, {
    allowNonKaraokeSearch: false,
    allowHostSingerNameInput: false,
    autoPlayFirstSong: true,
    allowGuestAddSongs: true,
    allowGuestUrlPaste: false
  });
});
