import React, { useCallback, useEffect, useState } from "react";
import AppLayout from "../components/AppLayout";
import { useAuth } from "../auth/AuthContext";
import { hasOfflinePasswordCredential, listOfflineSales, updateOfflineSale, getOfflineAuthorization } from "../offline/offlineStore";
import { syncPendingOfflineSales } from "../offline/offlineSync";
import { api } from "../api/axios";

const money = (value) => new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES" }).format(Number(value || 0));

export default function OfflineCenter() {
  const { user } = useAuth();
  const [credentialReady, setCredentialReady] = useState(false);
  const [authorization, setAuthorization] = useState(null);
  const [sales, setSales] = useState([]);
  const [serverRecords, setServerRecords] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const [ready, lease, records] = await Promise.all([
      hasOfflinePasswordCredential(user?.id), getOfflineAuthorization(user?.id), listOfflineSales(),
    ]);
    setCredentialReady(ready);
    setAuthorization(lease);
    const visibleRecords = String(user?.role || "").toUpperCase() === "ADMIN"
      ? records
      : records.filter((sale) => Number(sale.cashier_id) === Number(user?.id));
    setSales(visibleRecords.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
    if (String(user?.role || "").toUpperCase() === "ADMIN" && navigator.onLine) {
      try {
        const response = await api.get("/api/pos/offline-sales/");
        setServerRecords(Array.isArray(response.data) ? response.data : []);
      } catch (requestError) {
        console.warn("Could not load server offline-sale reconciliation records:", requestError);
      }
    }
  }, [user?.id, user?.role]);

  useEffect(() => { refresh().catch((e) => setError(e.message)); }, [refresh]);

  const syncNow = async () => {
    setBusy(true); setError(""); setMessage("");
    try {
      if (!navigator.onLine) throw new Error("Connect to the internet before synchronizing queued sales.");
      const result = await syncPendingOfflineSales(user);
      setMessage(`Synchronization finished. ${result?.synced || 0} sale(s) synchronized.`);
      await refresh();
    } catch (e) { setError(e?.message || "Could not synchronize offline sales."); }
    finally { setBusy(false); }
  };

  const retryPending = async (sale) => {
    if (sale.status !== "PENDING") return;
    setBusy(true);
    try {
      if (!navigator.onLine) throw new Error("Connect to the internet before retrying a queued sale.");
      await updateOfflineSale(sale.offlineId, { status: "PENDING", lastError: null });
      const result = await syncPendingOfflineSales(user);
      await refresh();
      setMessage(`Retry finished. ${result.synced} sale(s) synchronized; ${result.rejected} rejected for review.`);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  };

  const summary = sales.reduce((acc, sale) => {
    acc[sale.status] = (acc[sale.status] || 0) + 1;
    return acc;
  }, {});

  return (
    <AppLayout title="Offline POS" subtitle="Offline access, queued transactions and synchronization">
      <div style={{ display: "grid", gap: 18, maxWidth: 1100, margin: "0 auto" }}>
        <section className="card" style={{ padding: 18 }}>
          <h3 style={{ marginTop: 0 }}>Offline access security</h3>
          <p className="muted">Cashiers use their normal POS username and password. After a successful online login, this device stores only a salted PBKDF2-SHA256 verifier (600,000 iterations), never the password itself. Each cashier has a separate local verifier and signed device-bound authorization.</p>
          <p><strong>Authorization:</strong> {authorization ? `Valid until ${new Date(authorization.expires_at).toLocaleString()}` : "Not available or expired — sign in online to renew."}</p>
          <p><strong>Local password verification:</strong> {credentialReady ? "Provisioned for this cashier on this device" : "Not provisioned — this cashier must sign in online on this device first."}</p>
          <p><strong>Offline lease:</strong> Up to 7 days, renewed automatically when the server is reachable and the cashier has a valid online session.</p>
          <p className="muted" style={{ fontSize: 12, marginBottom: 0 }}>Logging out locks the POS but retains this device's offline credentials and lease. Offline access is browser-local, not hardware-backed; secure the Windows user account and POS device. Password changes and account revocations are enforced when the device reconnects, or when the signed lease expires.</p>
        </section>

        <section className="card" style={{ padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div><h3 style={{ margin: 0 }}>Offline sales queue</h3><p className="muted" style={{ margin: "5px 0 0" }}>Pending sales are synchronized automatically when this POS is online and authenticated.</p></div>
            <button className="btn btn-primary" onClick={syncNow} disabled={busy || !navigator.onLine || user?.offline_mode}>{busy ? "Working..." : "Synchronize now"}</button>
          </div>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "14px 0" }}>
            {["PENDING", "SYNCING", "SYNCED", "REJECTED", "CONFLICT"].map((status) => (
              <div key={status} style={{ border: "1px solid var(--border, #ddd)", borderRadius: 8, padding: "8px 12px" }}>
                <strong>{summary[status] || 0}</strong><div className="muted" style={{ fontSize: 11 }}>{status}</div>
              </div>
            ))}
          </div>
          {sales.length === 0 ? <p className="muted">No offline sales have been recorded on this browser.</p> : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 700 }}>
                <thead><tr><th align="left">Created</th><th align="left">Receipt</th><th align="right">Total</th><th align="left">Status</th><th align="left">Details</th><th /></tr></thead>
                <tbody>
                  {sales.map((sale) => (
                    <tr key={sale.offlineId} style={{ borderTop: "1px solid var(--border, #ddd)" }}>
                      <td style={{ padding: 9 }}>{new Date(sale.createdAt).toLocaleString()}</td>
                      <td style={{ padding: 9 }}>{sale.receiptNumber || sale.offlineId.slice(0, 8)}</td>
                      <td style={{ padding: 9, textAlign: "right" }}>{money(sale.total)}</td>
                      <td style={{ padding: 9 }}><strong>{sale.status}</strong></td>
                      <td style={{ padding: 9, maxWidth: 260, overflowWrap: "anywhere" }}>{sale.lastError || sale.syncMessage || (sale.status === "REJECTED" ? "Manager review required" : "—")}</td>
                      <td style={{ padding: 9 }}>{sale.status === "PENDING" && <button className="btn" disabled={busy || !navigator.onLine || user?.offline_mode} onClick={() => retryPending(sale)}>Retry</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted" style={{ fontSize: 12 }}>Rejected and conflicting transactions are intentionally not editable or blindly retried. They require manager review against the server's current prices and stock.</p>
        </section>
        {String(user?.role || "").toUpperCase() === "ADMIN" && (
          <section className="card" style={{ padding: 18 }}>
            <h3 style={{ marginTop: 0 }}>Server reconciliation records</h3>
            <p className="muted">Authoritative sync audit records received by the server. Rejected records require review against current product prices, cashier permissions and branch stock.</p>
            {serverRecords.length === 0 ? <p className="muted">No server-side offline sync records are available.</p> : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
                  <thead><tr><th align="left">Date</th><th align="left">Offline ID</th><th align="left">Cashier</th><th align="left">Status</th><th align="left">Server sale</th><th align="left">Rejection reason</th></tr></thead>
                  <tbody>{serverRecords.map((record) => (
                    <tr key={record.id} style={{ borderTop: "1px solid var(--border, #ddd)" }}>
                      <td style={{ padding: 9 }}>{record.created_at ? new Date(record.created_at).toLocaleString() : "—"}</td>
                      <td style={{ padding: 9, fontFamily: "monospace" }}>{record.offline_id}</td>
                      <td style={{ padding: 9 }}>{record.cashier?.username || "—"}</td>
                      <td style={{ padding: 9 }}><strong>{record.status}</strong></td>
                      <td style={{ padding: 9 }}>{record.sale?.id ? `#${record.sale.id} · ${money(record.sale.total)}` : "—"}</td>
                      <td style={{ padding: 9, maxWidth: 300, overflowWrap: "anywhere" }}>{record.rejection_reason || "—"}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </section>
        )}
        {(error || message) && <div role="status" style={{ padding: 12, borderRadius: 8, background: error ? "#fee2e2" : "#dcfce7", color: error ? "#991b1b" : "#166534" }}>{error || message}</div>}
      </div>
    </AppLayout>
  );
}
