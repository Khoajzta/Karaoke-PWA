import {
  getDatabase,
  ref,
  set,
  get,
  onValue,
  runTransaction,
  push,
  remove,
  update,
  serverTimestamp,
  onDisconnect
} from "firebase/database";
import { app } from "./app";

let rtdb = null;

if (app) {
  try {
    rtdb = getDatabase(app);
  } catch (error) {
    console.error("Firebase Realtime Database init error:", error);
  }
}

let serverTimeOffset = 0;
let offsetListeners = [];

export const getServerTimeOffset = () => serverTimeOffset;
export const getServerTime = () => Date.now() + serverTimeOffset;

if (rtdb) {
  const offsetRef = ref(rtdb, ".info/serverTimeOffset");
  onValue(offsetRef, (snapshot) => {
    serverTimeOffset = snapshot.val() || 0;
    offsetListeners.forEach((listener) => listener(serverTimeOffset));
  });
}

export const subscribeServerTimeOffset = (callback) => {
  offsetListeners.push(callback);
  callback(serverTimeOffset);
  return () => {
    offsetListeners = offsetListeners.filter((listener) => listener !== callback);
  };
};

export {
  rtdb,
  ref,
  set,
  get,
  onValue,
  runTransaction,
  push,
  remove,
  update,
  serverTimestamp,
  onDisconnect
};
