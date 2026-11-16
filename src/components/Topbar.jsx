import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { useNavigate } from "react-router-dom";
import { api } from "../api/axios";
import NotificationBell from "./NotificationBell";
import { getOfflineQueueSummary } from "../offline/offlineStore";
import { syncPendingOfflineSales } from "../offline/offlineSync";
import toast from "react-hot-toast";

export default function Topbar({ title, subtitle }) {
  const { logout, user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [isOnline, setIsOnline] = useState(false);
  const [pendingOfflineSales, setPendingOfflineSales] = useState(0);
  const serverProbeInFlight = useRef(false);
  const serverWasAvailable = useRef(false);
  const refreshUserRef = useRef(refreshUser);

  useEffect(() => {
    refreshUserRef.current = refreshUser;
  }, [refreshUser]);

  useEffect(() => {
    let disposed = false;

    const refreshQueue = () => {
      getOfflineQueueSummary()
        .then((summary) => {
          if (!disposed) setPendingOfflineSales(
            (summary.PENDING || 0) + (summary.SYNCING || 0)
          );
        })
        .catch(() => undefined);
    };

    // Browser connectivity does not prove that the POS API is reachable.
    // Probe an authenticated, read-only endpoint and use its response as the
    // source of truth for server availability and automatic queue recovery.
    const probeServer = async () => {
      if (disposed || !navigator.onLine || !user?.id || serverProbeInFlight.current) return;
      serverProbeInFlight.current = true;
      try {
        const response = await api.get("/api/auth/me/", { timeout: 8000 });
        if (disposed) return;

        setIsOnline(true);
        const authenticatedUser = response.data?.user ?? response.data;
        const serverJustRestored = !serverWasAvailable.current;
        serverWasAvailable.current = true;

        // An offline-unlocked user must regain a real server session before
        // any queued sale is synchronized.
        if (user.offline_mode) {
          await refreshUserRef.current?.();
        }

        if (serverJustRestored) {
          window.dispatchEvent(new CustomEvent("pos-server-restored", {
            detail: { user: authenticatedUser },
          }));
        }

        const result = await syncPendingOfflineSales(authenticatedUser);
        if (!disposed && result.synced > 0) {
          toast.success(`${result.synced} offline sale(s) synchronized.`);
        }
        refreshQueue();
      } catch (error) {
        serverWasAvailable.current = false;
        const status = error?.response?.status;
        if (!disposed) setIsOnline(status === 401 || status === 403);
        // 401/403 means the server is reachable but this browser session is
        // not authorized. Keep the queue untouched for an explicit sign-in.
        if (status !== 401 && status !== 403) {
          console.debug("POS server is not reachable yet.");
        }
      } finally {
        serverProbeInFlight.current = false;
      }
    };

    const handleBrowserOnline = () => { void probeServer(); };
    const handleBrowserOffline = () => {
      serverWasAvailable.current = false;
      setIsOnline(false);
    };
    const handleWindowFocus = () => { void probeServer(); };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") void probeServer();
    };
    const handleQueueChange = () => {
      refreshQueue();
      if (navigator.onLine) void probeServer();
    };
    const handleApiReachable = () => {
      if (navigator.onLine) void probeServer();
    };

    window.addEventListener("online", handleBrowserOnline);
    window.addEventListener("offline", handleBrowserOffline);
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pos-offline-queue-updated", handleQueueChange);
    window.addEventListener("pos-api-reachable", handleApiReachable);

    refreshQueue();
    void probeServer();
    // Check Django independently of browser connectivity. This catches
    // backend restarts while the browser remains continuously online.
    const probeTimer = window.setInterval(() => { void probeServer(); }, 5000);

    return () => {
      disposed = true;
      window.clearInterval(probeTimer);
      window.removeEventListener("online", handleBrowserOnline);
      window.removeEventListener("offline", handleBrowserOffline);
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pos-offline-queue-updated", handleQueueChange);
      window.removeEventListener("pos-api-reachable", handleApiReachable);
    };
  }, [user?.id, user?.branch?.id, user?.offline_mode]);

  const handleLogout = async () => {
    await logout();
    navigate("/login", { replace: true });
  };

  return (
    <div
      style={{
        background: "white",
        borderBottom: "1px solid var(--border)",
        padding: "14px 18px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      <div>
        <div style={{ fontSize: 18, fontWeight: 900 }}>{title}</div>
        {subtitle ? <div className="muted">{subtitle}</div> : null}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div
          title={isOnline ? "POS server is reachable" : "POS server is unavailable or not authenticated"}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 7,
            fontSize: 12,
            fontWeight: 700,
            color: isOnline ? "#15803d" : "#b45309",
            whiteSpace: "nowrap",
          }}
          role="status"
          aria-live="polite"
        >
          <span style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: isOnline ? "#16a34a" : "#d97706",
          }} />
          {isOnline ? "Server Online" : "Server Unavailable"}
          {pendingOfflineSales > 0 ? ` · ${pendingOfflineSales} queued` : ""}
        </div>

        <NotificationBell />

        <button className="btn" onClick={() => navigate("/offline")}>Offline POS</button>

        <div style={{ textAlign: "right" }}>
          <div style={{ fontWeight: 800, fontSize: 13 }}>{user?.username || "-"}</div>
          <div className="muted" style={{ fontSize: 12 }}>{user?.role || ""}</div>
        </div>

        <button className="btn" onClick={handleLogout}>Logout</button>
      </div>
    </div>
  );
}
