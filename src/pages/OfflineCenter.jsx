import React, { useCallback, useEffect, useState } from "react";
import AppLayout from "../components/AppLayout";
import { useAuth } from "../auth/AuthContext";
import { hasOfflinePasswordCredential, listOfflineSales, updateOfflineSale, getOfflineAuthorization } from "../offline/offlineStore";
import { syncPendingOfflineSales } from "../offline/offlineSync";
import { api } from "../api/axios";

const money = (value) => new Intl.NumberFormat("en-KE", { style: "currency", currency: "KES" }).format(Number(value || 0));

function OfflineSaleDetailModal({ sale, onClose }) {
  if (!sale) return null;

  const snapshot = sale.receipt_snapshot || {};
  const customer = sale.customer || snapshot.customer || {};
  const receiptItems = Array.isArray(snapshot.items) ? snapshot.items : [];
  const items = (sale.items || []).map((item, index) => {
    const matchingSnapshot = receiptItems.find((line) =>
      Number(line.product_id ?? line.product) === Number(item.product_id ?? item.product) &&
      String(line.unit || "").toUpperCase() === String(item.unit || "").toUpperCase()
    ) || receiptItems[index];

    const quantity = Number(item.quantity || 0);
    const unitPrice = Number(item.unit_price || matchingSnapshot?.unit_price || 0);
    const weightPerUnit = Number(item.weight_per_unit_kg ?? matchingSnapshot?.weight_per_unit_kg ?? 1);

    return {
      ...matchingSnapshot,
      ...item,
      product_name: matchingSnapshot?.product_name || item.product_name || `Product #${item.product_id ?? item.product ?? "—"}`,
      sku: matchingSnapshot?.sku || item.sku || "—",
      quantity,
      unit_price: unitPrice,
      weight_per_unit_kg: weightPerUnit,
      subtotal: Number(item.subtotal ?? matchingSnapshot?.subtotal ?? quantity * unitPrice),
    };
  });

  const payments = Array.isArray(sale.payments) ? sale.payments : [];
  const total = Number(sale.total ?? snapshot.total ?? 0);
  const totalPaid = payments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const balance = Number(sale.balance_due ?? snapshot.balance_due ?? Math.max(0, total - totalPaid));
  const status = snapshot.status || (sale.payment_mode === "CREDIT" ? "CREDIT" : balance > 0 ? "PARTIAL" : "PAID");
  const paymentLabels = {
    CASH: "Cash",
    MPESA: "M-Pesa",
    EQUITEL: "Equitel",
    CARD: "Card",
    BANK: "Bank transfer",
    CHEQUE: "Cheque",
  };

  const detailRow = (label, value) => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 16, padding: "6px 0" }}>
      <span className="muted">{label}</span>
      <strong style={{ textAlign: "right", overflowWrap: "anywhere" }}>{value ?? "—"}</strong>
    </div>
  );

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        background: "rgba(15, 23, 42, 0.62)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="offline-sale-detail-title"
        className="card"
        style={{ width: "100%", maxWidth: 850, maxHeight: "92vh", overflowY: "auto", padding: 20 }}
      >
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
          <div>
            <h2 id="offline-sale-detail-title" style={{ margin: 0 }}>Offline sale details</h2>
            <p className="muted" style={{ margin: "5px 0 0", overflowWrap: "anywhere" }}>
              Receipt {sale.receiptNumber || `OFF-${String(sale.offlineId || "").slice(0, 8).toUpperCase()}`}
            </p>
          </div>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </header>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "16px 0" }}>
          <strong style={{ borderRadius: 6, padding: "5px 9px", background: "#e0f2fe", color: "#075985", fontSize: 12 }}>{sale.status || "UNKNOWN"}</strong>
          <span className="muted" style={{ fontSize: 13, alignSelf: "center" }}>
            {sale.createdAt ? new Date(sale.createdAt).toLocaleString() : "Date unavailable"}
          </span>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 16 }}>
          <section>
            <h4 style={{ margin: "0 0 8px" }}>Transaction</h4>
            {detailRow("Offline transaction ID", sale.offlineId)}
            {detailRow("Cashier", sale.cashier_name || "—")}
            {detailRow("Branch", sale.branch_name || "—")}
            {detailRow("Device ID", sale.device_id || "—")}
            {detailRow("Payment mode", sale.payment_mode || "—")}
          </section>
          <section>
            <h4 style={{ margin: "0 0 8px" }}>Customer</h4>
            {detailRow("Name", customer.name || sale.customer_name || "Walk-in customer")}
            {detailRow("Phone", customer.phone || sale.customer_phone || "—")}
            {detailRow("National ID", customer.id_number || customer.national_id || sale.customer_id_number || "—")}
          </section>
        </div>

        <section style={{ marginTop: 20 }}>
          <h4 style={{ margin: "0 0 8px" }}>Items sold ({items.length})</h4>
          <div style={{ overflowX: "auto" }}>
            <table className="table" style={{ width: "100%", minWidth: 620 }}>
              <thead>
                <tr>
                  <th align="left">Product</th>
                  <th align="right">Quantity</th>
                  <th align="right">Unit price</th>
                  <th align="right">Weight</th>
                  <th align="right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {items.length ? items.map((item, index) => (
                  <tr key={item.id || `${item.product_id || item.product || "item"}-${item.unit}-${index}`}>
                    <td>
                      <strong>{item.product_name}</strong>
                      <div className="muted" style={{ fontSize: 12 }}>SKU: {item.sku}</div>
                    </td>
                    <td align="right">{item.quantity.toLocaleString("en-KE")} {item.unit || "—"}</td>
                    <td align="right">{money(item.unit_price)} / {item.unit || "unit"}</td>
                    <td align="right">{(item.quantity * item.weight_per_unit_kg).toFixed(3)} kg</td>
                    <td align="right"><strong>{money(item.subtotal)}</strong></td>
                  </tr>
                )) : (
                  <tr><td colSpan={5} className="muted">No item details were saved for this transaction.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 20, marginTop: 20 }}>
          <section>
            <h4 style={{ margin: "0 0 8px" }}>Payments</h4>
            {payments.length ? payments.map((payment, index) => (
              <div key={payment.id || `${payment.method}-${index}`} style={{ padding: "8px 0", borderBottom: "1px solid var(--border, #e5e7eb)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                  <strong>{paymentLabels[payment.method] || payment.method || "Payment"}</strong>
                  <strong>{money(payment.amount)}</strong>
                </div>
                {payment.reference && <div className="muted" style={{ fontSize: 12 }}>Reference: {payment.reference}</div>}
              </div>
            )) : <p className="muted">No payment was recorded (credit sale or payment details unavailable).</p>}
            {detailRow("Amount tendered", money(sale.amount_given))}
            {detailRow("Change given", money(sale.change_given))}
          </section>

          <section>
            <h4 style={{ margin: "0 0 8px" }}>Financial summary</h4>
            {detailRow("Subtotal", money(snapshot.subtotal ?? total))}
            {detailRow("Discount", money(snapshot.discount ?? 0))}
            {detailRow("Tax", money(snapshot.tax ?? 0))}
            {detailRow("Total", money(total))}
            {detailRow("Total paid", money(sale.amount_paid ?? snapshot.amount_paid ?? totalPaid))}
            {detailRow("Balance due", money(balance))}
            {detailRow("Payment status", status)}
          </section>
        </div>

        <section style={{ marginTop: 20, padding: 12, borderRadius: 8, background: "var(--surface-muted, #f8fafc)" }}>
          <h4 style={{ margin: "0 0 8px" }}>Synchronization and audit</h4>
          {detailRow("Sync status", sale.status)}
          {detailRow("Attempts", Number(sale.attempts || 0))}
          {detailRow("Created", sale.createdAt ? new Date(sale.createdAt).toLocaleString() : "—")}
          {detailRow("Last updated", sale.updatedAt ? new Date(sale.updatedAt).toLocaleString() : "—")}
          {detailRow("Last sync attempt", sale.lastAttemptAt ? new Date(sale.lastAttemptAt).toLocaleString() : "—")}
          {sale.syncMessage && detailRow("Sync message", sale.syncMessage)}
          {sale.lastError && <div style={{ marginTop: 8, color: "#b91c1c", overflowWrap: "anywhere" }}><strong>Sync error:</strong> {sale.lastError}</div>}
        </section>
      </section>
    </div>
  );
}

export default function OfflineCenter() {
  const { user } = useAuth();
  const [credentialReady, setCredentialReady] = useState(false);
  const [authorization, setAuthorization] = useState(null);
  const [sales, setSales] = useState([]);
  const [serverRecords, setServerRecords] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [selectedSale, setSelectedSale] = useState(null);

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
      <OfflineSaleDetailModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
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
                <thead><tr><th align="left">Created</th><th align="left">Receipt</th><th align="right">Total</th><th align="left">Status</th><th align="left">Sync / review information</th><th align="left">Actions</th></tr></thead>
                <tbody>
                  {sales.map((sale) => (
                    <tr key={sale.offlineId} style={{ borderTop: "1px solid var(--border, #ddd)" }}>
                      <td style={{ padding: 9 }}>{new Date(sale.createdAt).toLocaleString()}</td>
                      <td style={{ padding: 9 }}>{sale.receiptNumber || sale.offlineId.slice(0, 8)}</td>
                      <td style={{ padding: 9, textAlign: "right" }}>{money(sale.total)}</td>
                      <td style={{ padding: 9 }}><strong>{sale.status}</strong></td>
                      <td style={{ padding: 9, maxWidth: 260, overflowWrap: "anywhere" }}>{sale.lastError || sale.syncMessage || (sale.status === "REJECTED" ? "Manager review required" : "—")}</td>
                      <td style={{ padding: 9, whiteSpace: "nowrap" }}>
                        <button type="button" className="btn" onClick={() => setSelectedSale(sale)}>View</button>
                        {sale.status === "PENDING" && (
                          <button type="button" className="btn" style={{ marginLeft: 6 }} disabled={busy || !navigator.onLine || user?.offline_mode} onClick={() => retryPending(sale)}>Retry</button>
                        )}
                      </td>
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
