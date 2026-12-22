import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { app } from "./app";

let auth = null;
let googleProvider = null;

if (app) {
  try {
    auth = getAuth(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: "select_account" });
  } catch (error) {
    console.error("Firebase Auth init error:", error);
  }
}

export { auth, googleProvider };

export {
  signInWithPopup,
  signInAnonymously,
  updateProfile,
  signOut,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence
} from "firebase/auth";
