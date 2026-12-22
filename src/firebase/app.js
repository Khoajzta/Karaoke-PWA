import { getApp, getApps, initializeApp } from "firebase/app";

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

export const isFirebaseConfigured = Boolean(
  config.apiKey && config.projectId && config.databaseURL
);

let app = null;

if (isFirebaseConfigured) {
  try {
    app = getApps().length === 0 ? initializeApp(config) : getApp();
  } catch (error) {
    console.error("Firebase init error:", error);
  }
}

export { app };
