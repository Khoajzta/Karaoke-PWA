import test from "node:test";
import assert from "node:assert/strict";
import { copyTextToClipboard } from "./clipboard.js";

const makeDocument = (copyResult) => {
  let removed = false;
  const input = {
    value: "",
    style: {},
    setAttribute() {},
    focus() {},
    select() {},
    setSelectionRange() {},
    remove() { removed = true; }
  };
  return {
    input,
    wasRemoved: () => removed,
    body: { appendChild() {} },
    createElement: () => input,
    execCommand: () => copyResult
  };
};

test("copies room links through the Clipboard API when it is available", async () => {
  let copiedText = "";
  const documentRef = makeDocument(false);
  const result = await copyTextToClipboard(
    "https://karaoke.example/?room=ABC123",
    { writeText: async (text) => { copiedText = text; } },
    documentRef
  );

  assert.equal(result, true);
  assert.equal(copiedText, "https://karaoke.example/?room=ABC123");
  assert.equal(documentRef.wasRemoved(), false);
});

test("falls back to a temporary text field when clipboard access is denied", async () => {
  const documentRef = makeDocument(true);
  const result = await copyTextToClipboard(
    "https://karaoke.example/?room=ABC123",
    { writeText: async () => { throw new Error("permission denied"); } },
    documentRef
  );

  assert.equal(result, true);
  assert.equal(documentRef.input.value, "https://karaoke.example/?room=ABC123");
  assert.equal(documentRef.wasRemoved(), true);
});

test("reports failure when neither clipboard method is available", async () => {
  const result = await copyTextToClipboard("link", null, {
    body: {},
    createElement: () => ({}),
    execCommand: () => false
  });

  assert.equal(result, false);
});
