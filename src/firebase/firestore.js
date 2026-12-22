import { getFirestore } from "firebase/firestore";
import { app } from "./app";

let firestore = null;

if (app) {
  try {
    firestore = getFirestore(app);
  } catch (error) {
    console.error("Firebase Firestore init error:", error);
  }
}

export { firestore };
