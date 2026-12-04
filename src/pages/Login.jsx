import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { hasOfflinePasswordCredential } from "../offline/offlineStore";

export default function Login() {
  const { login, unlockOffline } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [offlineReady, setOfflineReady] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const update = () => setIsOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    let active = true;
    hasOfflinePasswordCredential()
      .then((ready) => { if (active) setOfflineReady(ready); })
      .catch(() => { if (active) setOfflineReady(false); });
    return () => { active = false; };
  }, []);

  const goToDashboard = (loggedInUser) => {
    navigate((loggedInUser?.role || "").toUpperCase() === "ACCOUNTANT"
      ? "/accountant/dashboard" : "/dashboard");
  };

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (!isOnline) {
        goToDashboard(await unlockOffline(username, password));
        return;
      }

      try {
        goToDashboard(await login(username, password));
      } catch (onlineError) {
        const status = onlineError?.response?.status;
        const connectivityFailure = !onlineError?.response || status >= 500;
        if (!connectivityFailure) throw onlineError;
        // Only fall back for a network/server outage. Never bypass a real
        // online 401/403 authentication or account-policy rejection.
        goToDashboard(await unlockOffline(username, password));
      }
    } catch (err) {
      setError(err?.response?.data?.detail
        || err?.response?.data?.error
        || err?.message
        || "Login failed");
    } finally {
      setLoading(false);
      setPassword("");
      hasOfflinePasswordCredential().then(setOfflineReady).catch(() => setOfflineReady(false));
    }
  };

  return (
    <div style={{ display: "grid", placeItems: "center", minHeight: "100vh", padding: 16 }}>
      <div style={{ width: "min(420px, 100%)", display: "grid", gap: 16 }}>
        <form onSubmit={submit} className="card" style={{ width: "100%", padding: 22 }}>
          <h2 style={{ margin: 0 }}>POS Login</h2>
          <p className="muted" style={{ marginTop: 6 }}>Sign in using your POS username and password.</p>
          {error && <div role="alert" style={{ marginTop: 10, background: "#fee2e2", border: "1px solid #fecaca", padding: 10, borderRadius: 10, color: "#991b1b", fontWeight: 700 }}>{error}</div>}
          <div style={{ marginTop: 14 }}>
            <label className="muted" htmlFor="pos-username">Username</label>
            <input id="pos-username" className="input" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="cashier" required />
          </div>
          <div style={{ marginTop: 12 }}>
            <label className="muted" htmlFor="pos-password">Password</label>
            <input id="pos-password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" required />
          </div>
          <button className="btn btn-primary" style={{ width: "100%", marginTop: 16 }} disabled={loading || !username.trim() || !password}>
            {loading ? "Signing in..." : isOnline ? "Login" : "Login offline"}
          </button>
          {!isOnline && (
            <p className="muted" style={{ fontSize: 12 }}>
              Internet unavailable. Use the same username and password you previously used to sign in online on this device.
              {offlineReady ? " This device has locally provisioned offline credentials." : " Offline access has not been provisioned on this device."}
            </p>
          )}
          {isOnline && offlineReady && (
            <p className="muted" style={{ fontSize: 12 }}>
              If the POS server is temporarily unreachable, this device can verify a previously provisioned cashier password offline.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
