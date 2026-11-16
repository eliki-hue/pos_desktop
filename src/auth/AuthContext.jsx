import React from "react";
import { createContext, useContext, useEffect, useState } from "react";
import { api } from "../api/axios";
import {
  clearLocalOfflineCart,
  getOfflineAuthorization,
  getOrCreateDeviceId,
  saveOfflineAuthorization,
  saveOfflinePasswordCredential,
  saveOfflineProfile,
  verifyOfflinePassword,
} from "../offline/offlineStore";

const AuthContext = createContext(null);
const LEASE_RENEWAL_THRESHOLD_MS = 48 * 60 * 60 * 1000;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(false);

  const provisionOfflineAuthorization = async (authenticatedUser, forceRenew = false) => {
    if (!authenticatedUser || !["cashier", "manager", "admin"].includes(authenticatedUser.role)) return null;
    if (!authenticatedUser.branch?.id || authenticatedUser.must_change_password || !navigator.onLine) return null;

    try {
      const existing = await getOfflineAuthorization(authenticatedUser.id);
      const expiresAt = Date.parse(existing?.expires_at || "");
      if (!forceRenew && existing && expiresAt - Date.now() > LEASE_RENEWAL_THRESHOLD_MS) {
        await saveOfflineProfile(authenticatedUser);
        return existing;
      }

      const deviceId = await getOrCreateDeviceId();
      const response = await api.post("/api/pos/offline-authorization/", { device_id: deviceId });
      await saveOfflineAuthorization(response.data);
      await saveOfflineProfile(authenticatedUser);
      return response.data;
    } catch (error) {
      // Offline authorization is optional and must never block a valid online login.
      console.warn(
        "Could not refresh offline POS authorization:",
        error?.response?.data?.detail || error.message
      );
      return null;
    }
  };

  const fetchMe = async () => {
    try {
      const res = await api.get("/api/auth/me/");
      setUser(res.data);
      void provisionOfflineAuthorization(res.data);
      if (res.data.branch) localStorage.setItem("branch_id", String(res.data.branch.id));
      setMustChangePassword(res.data.must_change_password || false);
    } catch {
      setUser(null);
      setMustChangePassword(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let refreshTimer;
    let disposed = false;

    const init = async () => {
      try {
        await api.post("/api/auth/pos/refresh/");
      } catch {
        // No active online session is expected on the login screen.
      } finally {
        if (!disposed) {
          await fetchMe();
          refreshTimer = setInterval(async () => {
            try {
              await api.post("/api/auth/pos/refresh/");
            } catch {
              // Session refresh failure is handled by the next authenticated request.
            }
          }, 270000);
        }
      }
    };

    void init();
    return () => {
      disposed = true;
      if (refreshTimer) clearInterval(refreshTimer);
    };
  }, []);

  const login = async (username, password) => {
    await api.post("/api/auth/pos/login/", { username, password });
    const me = await api.get("/api/auth/me/");

    setUser(me.data);
    setMustChangePassword(me.data.must_change_password || false);
    if (me.data.branch) localStorage.setItem("branch_id", String(me.data.branch.id));

    // The verifier is derived from the exact online password just accepted by Django.
    // Neither the password nor a reusable server credential is persisted locally.
    if (!me.data.must_change_password && me.data.branch?.id) {
      try {
        await saveOfflinePasswordCredential(me.data, password);
      } catch (error) {
        console.warn("Could not provision local offline password verification:", error.message);
      }
    }
    await provisionOfflineAuthorization(me.data, true);
    return me.data;
  };

  const unlockOffline = async (username, password) => {
    const profile = await verifyOfflinePassword(username, password);
    const offlineUser = { ...profile, offline_mode: true, must_change_password: false };
    setUser(offlineUser);
    setMustChangePassword(false);
    if (offlineUser.branch?.id) localStorage.setItem("branch_id", String(offlineUser.branch.id));
    return offlineUser;
  };

  const logout = async () => {
    if (user?.offline_mode || !navigator.onLine) {
      setUser(null);
      setMustChangePassword(false);
      return;
    }
    await api.post("/api/auth/pos/logout/");
    // Lock the app but retain device-provisioned credentials and the signed lease.
    // This allows the same cashier to sign back in if connectivity drops after logout.
    await clearLocalOfflineCart();
    setUser(null);
    localStorage.removeItem("branch_id");
    setMustChangePassword(false);
  };

  const refreshUser = async () => {
    await fetchMe();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        loading,
        mustChangePassword,
        login,
        unlockOffline,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
