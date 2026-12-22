import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";

let vite;
let GuestNameDialog;

before(async () => {
  const root = fileURLToPath(new URL("../../../../", import.meta.url));
  vite = await createServer({
    configFile: fileURLToPath(new URL("../../../../vite.config.js", import.meta.url)),
    root,
    server: { middlewareMode: true },
    appType: "custom"
  });
  ({ GuestNameDialog } = await vite.ssrLoadModule("/src/screens/lobby/components/GuestNameDialog.jsx"));
});

after(async () => {
  await vite?.close();
});

const renderDialog = (overrides = {}) => renderToStaticMarkup(React.createElement(GuestNameDialog, {
  isOpen: true,
  ownerName: "Chủ phòng Lan",
  loadingOwner: false,
  loading: false,
  error: "",
  value: "",
  onChange: () => {},
  onSubmit: () => {},
  onClose: () => {},
  ...overrides
}));

test("does not render until the QR flow opens the prompt", () => {
  assert.equal(renderDialog({ isOpen: false }), "");
});

test("shows the owner and autofocuses the guest name field without exposing a room code", () => {
  const markup = renderDialog({ roomCode: "ABC123" });

  assert.match(markup, /role="dialog"/);
  assert.match(markup, /Chủ phòng Lan/);
  assert.match(markup, /id="qr-guest-name"/);
  assert.match(markup, /autofocus=""/);
  assert.doesNotMatch(markup, /ABC123/);
});

test("keeps join disabled while the host name is loading and shows loading feedback", () => {
  const markup = renderDialog({ loadingOwner: true });

  assert.match(markup, /Đang tìm chủ phòng/);
  assert.match(markup, /disabled=""/);
});

test("requires a name before enabling the join action", () => {
  const emptyNameMarkup = renderDialog({ value: "   " });
  const namedMarkup = renderDialog({ value: "Minh" });

  assert.match(emptyNameMarkup, /disabled=""/);
  assert.doesNotMatch(namedMarkup, /disabled=""/);
});

test("shows join errors and retains the guest name in the field", () => {
  const markup = renderDialog({ value: "Minh", error: "Phòng không tồn tại hoặc đã đóng." });

  assert.match(markup, /role="alert"/);
  assert.match(markup, /Phòng không tồn tại hoặc đã đóng\./);
  assert.match(markup, /value="Minh"/);
});
