import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import ExportMenu from "../../../components/Common/ExportMenu";
import { exportToExcel, exportToPDF } from "../../../utils/exportReports";

export default function AdminBranchInventory({ branchId, branchName = "" }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // inline edit state
  const [editing, setEditing] = useState(null); // product_id
  const [newThreshold, setNewThreshold] = useState("");
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState(null);

  /* ================= LOAD INVENTORY ================= */

  useEffect(() => {
    if (!branchId) return;

    async function loadInventory() {
      setLoading(true);
      setError("");

      try {
        const res = await api.get("/api/inventory/admin-branch/", {
          params: { branch: branchId },
        });
        setData(res.data);
      } catch (err) {
        console.error(err);
        setError("Failed to load inventory");
      } finally {
        setLoading(false);
      }
    }

    loadInventory();
  }, [branchId]);

  /* ================= SAVE THRESHOLD ================= */

  async function saveThreshold(productId) {
  if (newThreshold === "") return;

  try {
    setSaving(true);

    await api.post("/api/inventory/threshold/", {
      branch: branchId,
      product: productId,
      threshold: Number(newThreshold),
    });

    // update UI locally
    setData((prev) => ({
      ...prev,
      items: prev.items.map((i) =>
        i.product_id === productId
          ? {
              ...i,
              threshold_kg: Number(newThreshold),
              is_ok: i.stock > Number(newThreshold),
              status: i.stock > Number(newThreshold) ? "OK" : "LOW",
            }
          : i
      ),
    }));

    setEditing(null);
    setNewThreshold("");
  } catch (err) {
    console.error(err);
    alert("Failed to update threshold");
  } finally {
    setSaving(false);
  }
}

  const showToast = (message, type = "success") => {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3000);
  };

  const handleExport = (format) => {
    if (!data || exporting) return;

    setExporting(true);
    try {
      const items = Array.isArray(data.items) ? data.items : [];
      const rows = items.length
        ? items.map((item) => ({
            product: item.product || "",
            sku: item.sku || "",
            stockKg: Number(item.stock_kg || 0),
            fullBags: Number(item.full_bags || 0),
            remainingKg: Number(item.remaining_kg || 0),
            bagWeightKg: Number(item.bag_weight_kg || 0),
            thresholdKg: Number(item.threshold_kg || 0),
            status: item.status || (item.is_ok ? "OK" : "LOW"),
          }))
        : [{
            product: "No inventory records",
            sku: "",
            stockKg: 0,
            fullBags: 0,
            remainingKg: 0,
            bagWeightKg: 0,
            thresholdKg: 0,
            status: "N/A",
          }];

      const safeBranch = (branchName || `branch-${branchId}`)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-");
      const generatedDate = new Date().toISOString().slice(0, 10);

      const options = {
        filename: `branch-inventory-${safeBranch}-${generatedDate}.${format === "excel" ? "xlsx" : "pdf"}`,
        title: "Branch Inventory Report",
        subtitle: `Branch: ${branchName || data.branch_id} | Generated: ${new Date().toLocaleString()}`,
        sheetName: "Branch Inventory",
        summary: [
          { label: "Branch", value: branchName || data.branch_id },
          { label: "Total Stock (kg)", value: Number(data.total_stock_kg || 0).toFixed(3) },
          { label: "Low Stock Items", value: data.low_stock_items || 0 },
          { label: "Products Listed", value: items.length },
        ],
        columns: [
          { label: "Product", value: (row) => row.product, width: 30 },
          { label: "SKU", value: (row) => row.sku, width: 16 },
          { label: "Stock (kg)", value: (row) => row.stockKg, width: 14 },
          { label: "Full Bags", value: (row) => row.fullBags, width: 12 },
          { label: "Remaining (kg)", value: (row) => row.remainingKg, width: 16 },
          { label: "Bag Weight (kg)", value: (row) => row.bagWeightKg, width: 16 },
          { label: "Threshold (kg)", value: (row) => row.thresholdKg, width: 16 },
          { label: "Status", value: (row) => row.status, width: 12 },
        ],
        rows,
      };

      if (format === "excel") exportToExcel(options);
      else exportToPDF(options);

      showToast(`Branch inventory exported to ${format === "excel" ? "Excel" : "PDF"} successfully`);
    } catch (exportError) {
      console.error("Branch inventory export failed:", exportError);
      showToast(exportError.message || "Failed to export branch inventory", "error");
    } finally {
      setExporting(false);
    }
  };

  /* ================= UI ================= */

  if (loading) return <div className="muted">Loading inventory…</div>;
  if (error) return <div className="card error">{error}</div>;
  if (!data) return null;

  return (
    <>
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            top: 20,
            right: 20,
            zIndex: 9999,
            padding: "12px 18px",
            borderRadius: 8,
            background: toast.type === "success" ? "#059669" : "#dc2626",
            color: "#fff",
            boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
          }}
        >
          {toast.message}
        </div>
      )}

      {/* ================= SUMMARY ================= */}
      <div className="grid grid-3" style={{ marginTop: 20 }}>
        <StatCard label="Total Stock Units in kg" value={data.total_stock_kg}  />
        <StatCard label="Low Stock Items" value={data.low_stock_items} />
        <StatCard label="Branch" value={branchName || data.branch_id} />
      </div>

      {/* ================= INVENTORY TABLE ================= */}
      <div className="card" style={{ marginTop: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ fontWeight: 900 }}>
            Branch Inventory — {branchName || `Branch ${data.branch_id}`}
          </div>
          <ExportMenu
            exporting={exporting}
            onExportExcel={() => handleExport("excel")}
            onExportPDF={() => handleExport("pdf")}
          />
        </div>

        {data.items.length === 0 ? (
          <div className="muted">No inventory data</div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Image</th>
                <th>Product</th>
                <th>SKU</th>
                <th>Stock</th>
                <th>Threshold</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((i) => (
                <tr key={i.product_id}>
                  <td>
                  {i.image ? (
                    <img
                      src={i.image}
                      alt=""
                      style={{ width: 40, height: 40, objectFit: "cover" }}
                    />
                  ) : (
                    "—"
                  )}
                </td>
                  <td>{i.product}</td>
                  <td>{i.sku}</td>
                  <td>{i.stock_kg}kg ({i.full_bags}bags {i.remaining_kg}kg)</td>

                  {/* ===== INLINE THRESHOLD EDIT ===== */}
                  <td>
                    {editing === i.product_id ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <input
                          type="number"
                          className="input"
                          style={{ width: 70 }}
                          value={newThreshold}
                          onChange={(e) => setNewThreshold(e.target.value)}
                        />

                        <button
                          className="btn"
                          disabled={saving}
                          onClick={() => saveThreshold(i.product_id)}
                        >
                          ✓
                        </button>

                        <button
                          className="btn"
                          onClick={() => {
                            setEditing(null);
                            setNewThreshold("");
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <span>{i.threshold_kg} kg</span>

                        <button
                          className="btn"
                          style={{ padding: "2px 6px" }}
                          onClick={() => {
                            setEditing(i.product_id);
                            setNewThreshold(i.threshold_kg);
                          }}
                        >
                          ✎
                        </button>
                      </div>
                    )}
                  </td>

                  {/* ===== STATUS ===== */}
                  <td>
                    {i.is_ok ? (
                      <span style={{ color: "green", fontWeight: 700 }}>
                        OK
                      </span>
                    ) : (
                      <span style={{ color: "red", fontWeight: 700 }}>
                        LOW
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

/* ================= SMALL UI ================= */

function StatCard({ label, value }) {
  return (
    <div className="card">
      <div className="muted">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 900 }}>{value}</div>
    </div>
  );
}
