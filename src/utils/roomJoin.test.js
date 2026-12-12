import test from "node:test";
import assert from "node:assert/strict";
import {
  getRoomCodeFromQR,
  getRoomOwnerName,
  isGuestUser,
  shouldPromptForGuestName
} from "./roomJoin.js";

test("reads and normalizes a six-character room code from QR content", () => {
  assert.equal(getRoomCodeFromQR(" ab12cd "), "AB12CD");
  assert.equal(getRoomCodeFromQR("https://karaoke.example/?room=abc123&source=qr"), "ABC123");
});

test("rejects empty, malformed, or invalid room QR content", () => {
  assert.equal(getRoomCodeFromQR(""), "");
  assert.equal(getRoomCodeFromQR(undefined), "");
  assert.equal(getRoomCodeFromQR("not a url"), "");
  assert.equal(getRoomCodeFromQR("https://karaoke.example/?room=ABCDE"), "");
  assert.equal(getRoomCodeFromQR("https://karaoke.example/?room=ABC1234"), "");
});

test("asks anonymous or signed-out guests for a name only when they have none", () => {
  assert.equal(isGuestUser(null), true);
  assert.equal(isGuestUser({ isAnonymous: true }), true);
  assert.equal(isGuestUser({ isAnonymous: false }), false);
  assert.equal(shouldPromptForGuestName(null, ""), true);
  assert.equal(shouldPromptForGuestName({ isAnonymous: true }, "   "), true);
  assert.equal(shouldPromptForGuestName({ isAnonymous: true }, "Linh"), false);
  assert.equal(shouldPromptForGuestName({ isAnonymous: false }, ""), false);
});

test("uses the room host name and falls back when it is missing", () => {
  assert.equal(getRoomOwnerName({ info: { hostName: "  Hà  " } }), "Hà");
  assert.equal(getRoomOwnerName({ info: {} }), "Chủ phòng");
  assert.equal(getRoomOwnerName({ info: { hostName: 42 } }), "Chủ phòng");
  assert.equal(getRoomOwnerName(null), "Chủ phòng");
});
