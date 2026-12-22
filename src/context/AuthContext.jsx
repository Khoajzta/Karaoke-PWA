import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { isFirebaseConfigured } from "../firebase/app";
import {
  auth,
  googleProvider,
  signInWithPopup, 
  signInAnonymously, 
  updateProfile, 
  signOut as fbSignOut, 
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence
} from "../firebase/auth";

const AuthContext = createContext(null);

const clearLegacyGuestName = () => {
  try {
    localStorage.removeItem("karaoke_guest_name");
  } catch {
    // Clearing an old preference must not interrupt authentication.
  }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!auth) {
      setLoading(false);
      return;
    }

    let active = true;
    let unsubscribe = null;
    const startAuthListener = () => {
      if (!active) return;
      unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
        clearLegacyGuestName();
        if (currentUser?.isAnonymous && currentUser.displayName) {
          try {
            await updateProfile(currentUser, { displayName: null });
          } catch (e) {
            console.warn("Failed to clear saved guest name:", e);
          }
        }
        setUser(currentUser?.isAnonymous ? { ...currentUser, displayName: null } : currentUser);
        setLoading(false);
      });
    };

    // Keep anonymous guest sessions across browser and PWA restarts.
    setPersistence(auth, browserLocalPersistence)
      .catch((error) => console.warn("Could not enable persistent sign-in:", error))
      .finally(startAuthListener);

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const loginWithGoogle = async () => {
    if (!auth) throw new Error("Firebase chưa được cấu hình!");
    if (auth.currentUser && auth.currentUser.isAnonymous) {
      try {
        await fbSignOut(auth);
      } catch (e) {
        console.warn("Sign out anonymous user error:", e);
      }
    }
    const result = await signInWithPopup(auth, googleProvider);
    setUser(result.user);
    clearLegacyGuestName();
    return result.user;
  };

  const loginAsGuest = useCallback(async (displayName) => {
    const trimmedName = displayName?.trim() || null;
    if (!auth) throw new Error("Firebase chưa được cấu hình!");
    
    // If already authenticated and not anonymous, do not downgrade to guest!
    if (auth.currentUser && !auth.currentUser.isAnonymous) {
      return auth.currentUser;
    }

    clearLegacyGuestName();

    // Guest names are room-only data; never persist them in Firebase Auth.
    if (auth.currentUser && auth.currentUser.isAnonymous) {
      if (auth.currentUser.displayName) {
        await updateProfile(auth.currentUser, { displayName: null });
      }
      setUser({ ...auth.currentUser, displayName: trimmedName });
      return auth.currentUser;
    }

    const result = await signInAnonymously(auth);
    setUser({ ...result.user, displayName: trimmedName });
    return result.user;
  }, []);

  const logout = async () => {
    clearLegacyGuestName();
    if (auth) {
      await fbSignOut(auth);
    }
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isConfigured: isFirebaseConfigured,
        loginWithGoogle,
        loginAsGuest,
        logout
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
