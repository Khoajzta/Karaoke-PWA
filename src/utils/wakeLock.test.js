import test from "node:test";
import assert from "node:assert/strict";
import { releaseWakeLock, requestWakeLock } from "./wakeLock.js";

const createMockEnv = ({ supported = true } = {}) => {
  const listeners = new Map();
  let requestCount = 0;
  let releaseCount = 0;

  const mockDocument = {
    visibilityState: "visible",
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
    dispatch(type) {
      listeners.get(type)?.forEach((fn) => fn());
    }
  };

  const mockNavigator = supported ? {
    wakeLock: {
      async request() {
        requestCount += 1;
        return {
          addEventListener() {},
          async release() {
            releaseCount += 1;
          }
        };
      }
    }
  } : {};

  return {
    mockDocument,
    mockNavigator,
    getRequestCount: () => requestCount,
    getReleaseCount: () => releaseCount
  };
};

test("requestWakeLock returns false when Wake Lock API is unsupported", async () => {
  const origNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const origDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const env = createMockEnv({ supported: false });

  Object.defineProperty(globalThis, "navigator", { value: env.mockNavigator, configurable: true });
  Object.defineProperty(globalThis, "document", { value: env.mockDocument, configurable: true });
  try {
    assert.equal(await requestWakeLock(), false);
  } finally {
    if (origNav) Object.defineProperty(globalThis, "navigator", origNav);
    if (origDoc) Object.defineProperty(globalThis, "document", origDoc);
  }
});

test("requestWakeLock avoids duplicate visibilitychange listeners and releases cleanly", async () => {
  const origNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const origDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const env = createMockEnv({ supported: true });

  Object.defineProperty(globalThis, "navigator", { value: env.mockNavigator, configurable: true });
  Object.defineProperty(globalThis, "document", { value: env.mockDocument, configurable: true });
  try {
    assert.equal(await requestWakeLock(), true);
    assert.equal(await requestWakeLock(), true);
    assert.equal(env.mockDocument.listenerCount("visibilitychange"), 1);
    assert.equal(env.getReleaseCount(), 1);

    releaseWakeLock();
    assert.equal(env.mockDocument.listenerCount("visibilitychange"), 0);
    assert.equal(env.getReleaseCount(), 2);
  } finally {
    if (origNav) Object.defineProperty(globalThis, "navigator", origNav);
    if (origDoc) Object.defineProperty(globalThis, "document", origDoc);
  }
});
