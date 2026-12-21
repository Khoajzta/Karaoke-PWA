import { initializeApp, getApps, getApp } from "firebase/app";
import { 
  getAuth, 
  signInWithPopup, 
  GoogleAuthProvider, 
  signInAnonymously, 
  updateProfile,
  signOut, 
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence
} from "firebase/auth";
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
import { getFirestore } from "firebase/firestore";

// Firebase web configuration is fixed at build time; it is not editable from the UI.
const config = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || "").trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "").trim(),
  databaseURL: (import.meta.env.VITE_FIREBASE_DATABASE_URL || "").trim().replace(/\/+$/, ""),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || "").trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "").trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "").trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || "").trim()
};

// Check if config is present
export const isFirebaseConfigured = Boolean(
  config.apiKey && config.projectId && config.databaseURL
);

let app = null;
let auth = null;
let rtdb = null;
let firestore = null;
let googleProvider = null;

if (isFirebaseConfigured) {
  try {
    app = getApps().length === 0 ? initializeApp(config) : getApp();
    auth = getAuth(app);
    rtdb = getDatabase(app);
    firestore = getFirestore(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });
  } catch (error) {
    console.error("Firebase init error:", error);
  }
}

// Track server time offset via RTDB .info/serverTimeOffset
let serverTimeOffset = 0;
let offsetListeners = [];

export const getServerTimeOffset = () => serverTimeOffset;
export const getServerTime = () => Date.now() + serverTimeOffset;

if (rtdb) {
  const offsetRef = ref(rtdb, ".info/serverTimeOffset");
  onValue(offsetRef, (snap) => {
    serverTimeOffset = snap.val() || 0;
    offsetListeners.forEach((fn) => fn(serverTimeOffset));
  });
}

export const subscribeServerTimeOffset = (callback) => {
  offsetListeners.push(callback);
  callback(serverTimeOffset);
  return () => {
    offsetListeners = offsetListeners.filter((fn) => fn !== callback);
  };
};

export {
  app,
  auth,
  rtdb,
  firestore,
  googleProvider,
  signInWithPopup,
  signInAnonymously,
  updateProfile,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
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
