import React, { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import AppLayout from "../../components/AppLayout";
import { api } from "../../api/client";
import AdminBranchInventory from "./tabs/BranchInventory";
import ExportMenu from "../../components/Common/ExportMenu";
import { exportToExcel, exportToPDF, fetchAllPages } from "../../utils/exportReports";

/* ================= DATE RANGE HELPER ================= */

function getRange(type) {
  const today = new Date();
  const toISO = (d) => d.toISOString().slice(0, 10);

  switch (type) {
    case "day":
      return { start: toISO(today), end: toISO(today) };
    case "week": {
      const first = new Date(today);
      first.setDate(today.getDate() - today.getDay());
      return { start: toISO(first), end: toISO(today) };
    }
    case "month":
      return {
        start: toISO(new Date(today.getFullYear(), today.getMonth(), 1)),
        end: toISO(today),
      };
    case "year":
      return {
        start: toISO(new Date(today.getFullYear(), 0, 1)),
        end: toISO(today),
      };
    default:
      return null;
  }
}

/* ================= COMPONENT ================= */

export default function AdminBranchDetail() {
  const { branchId } = useParams();
  const navigate = useNavigate();

  const todayISO = new Date().toISOString().slice(0, 10);

  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState(String(branchId || ""));

  const [rangeType, setRangeType] = useState("day");
  const [start, setStart] = useState(todayISO);
  const [end, setEnd] = useState(todayISO);

  const [summary, setSummary] = useState(null);
  const [products, setProducts] = useState([]);
  const [productsPage, setProductsPage] = useState(1);
  const [productsTotal, setProductsTotal] = useState(0);
  const [productsNext, setProductsNext] = useState(null);
  const [productsPrevious, setProductsPrevious] = useState(null);
  const [productsMaxRevenue, setProductsMaxRevenue] = useState(0);
  const [cashiers, setCashiers] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState(null);

  const [tab, setTab] = useState("summary");

  /* ================= LOAD BRANCHES ================= */

  useEffect(() => {
    async function loadBranches() {
      try {
        const res = await api.get("/api/branches/");
        setBranches(res.data || []);
        if (!branchId && res.data?.length) {
          setSelectedBranch(res.data[0].id);
          navigate(`/pos-admin/branch/${res.data[0].id}`, { replace: true });
        }
      } catch (err) {
        console.error(err);
        setError("❌ Failed to load branches");
      }
    }
    loadBranches();
  }, [branchId, navigate]);

  // Keep the selected branch synchronized with direct URL changes as well
  // as changes made through the branch selector.
  useEffect(() => {
    if (branchId && String(branchId) !== String(selectedBranch)) {
      setSelectedBranch(String(branchId));
      setProductsPage(1);
    }
  }, [branchId, selectedBranch]);

  /* ================= RANGE EFFECT ================= */

  useEffect(() => {
    const range = getRange(rangeType);
    if (range) {
      setStart(range.start);
      setEnd(range.end);
    }
  }, [rangeType]);

  /* ================= LOAD DASHBOARD DATA ================= */

  useEffect(() => {
    if (!selectedBranch) return undefined;

    const controller = new AbortController();
    let isCurrentRequest = true;

    async function loadBranchData() {
      setLoading(true);
      setError("");
      setSummary(null);
      setProducts([]);
      setCashiers([]);

      try {
        const [summaryRes, productsRes, cashiersRes] = await Promise.all([
          api.get("/api/reports/branch-sales-summary/", {
            params: { branch_id: selectedBranch, start, end },
            signal: controller.signal,
          }),
          api.get("/api/reports/product-performance/", {
            params: {
              branch_id: selectedBranch,
              start,
              end,
              page: productsPage,
            },
            signal: controller.signal,
          }),
          api.get("/api/reports/cashiers-performance/", {
            params: { branch_id: selectedBranch, start, end },
            signal: controller.signal,
          }),
        ]);

        if (!isCurrentRequest) return;

        setSummary(summaryRes.data ?? {});
        const productData = productsRes.data;

        setProducts(productData?.results || []);
        setProductsTotal(productData?.count || 0);
        setProductsNext(productData?.next || null);
        setProductsPrevious(productData?.previous || null);
        setProductsMaxRevenue(Number(productData?.max_revenue || 0));
        setCashiers(Array.isArray(cashiersRes.data) ? cashiersRes.data : []);
      } catch (err) {
        if (controller.signal.aborted || !isCurrentRequest) return;
        console.error(err);
        setError("Failed to load branch data");
      } finally {
        if (isCurrentRequest) setLoading(false);
      }
    }

    loadBranchData();

    return () => {
      isCurrentRequest = false;
      controller.abort();
    };
  }, [selectedBranch, start, end, productsPage]);


  useEffect(() => {
    setProductsPage(1);
  }, [selectedBranch, start, end]);

  /* ================= DERIVED DATA ================= */

  const branchName = useMemo(() => {
    return (
      branches.find((b) => String(b.id) === String(selectedBranch))?.name || "—"
    );
  }, [branches, selectedBranch]);

  const showToast = (message, type = "success") => {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3000);
  };

  const handleExport = async (format) => {
    if (!selectedBranch || !summary || exporting) return;

    setExporting(true);
    try {
      // Fetch every page so the export is complete, not limited to the
      // 20 product rows currently visible in the dashboard.
      const allProducts = await fetchAllPages(
        (params) => api.get("/api/reports/product-performance/", { params }),
        { branch_id: selectedBranch, start, end },
        100
      );

      const rows = [
        ...allProducts.map((product) => ({
          recordType: "Product",
          name: product.product || "",
          quantity: product.quantity_display || product.weight_display || "0",
          orders: "",
          revenue: Number(product.revenue || 0),
        })),
        ...cashiers.map((cashier) => ({
          recordType: "Cashier",
          name: cashier.cashier || "",
          quantity: "",
          orders: Number(cashier.orders || 0),
          revenue: Number(cashier.revenue || 0),
        })),
      ];

      if (!rows.length) {
        rows.push({
          recordType: "Information",
          name: "No sales activity for the selected branch and period",
          quantity: "",
          orders: "",
          revenue: 0,
        });
      }

      const itemsSold = summary.items_sold ?? summary.total_qty ?? 0;
      const ordersCount = summary.orders ?? summary.orders_count ?? 0;
      const revenue = Number(summary.revenue ?? summary.total_revenue ?? 0);
      const profit = Number(summary.profit ?? summary.total_profit ?? 0);
      const safeBranch = branchName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const generatedDate = new Date().toISOString().slice(0, 10);

      const options = {
        filename: `branch-summary-${safeBranch}-${generatedDate}.${format === "excel" ? "xlsx" : "pdf"}`,
        title: "Branch Summary Report",
        subtitle: `Branch: ${branchName} | Period: ${start} to ${end} | Generated: ${new Date().toLocaleString()}`,
        sheetName: "Branch Summary",
        summary: [
          { label: "Branch", value: branchName },
          { label: "Reporting Period", value: `${start} to ${end}` },
          { label: "Total Items Sold", value: itemsSold },
          { label: "Total Orders", value: ordersCount },
          { label: "Total Revenue", value: `KES ${revenue.toFixed(2)}` },
          { label: "Branch Profit", value: `KES ${profit.toFixed(2)}` },
        ],
        columns: [
          { label: "Record Type", value: (row) => row.recordType, width: 16 },
          { label: "Product / Cashier", value: (row) => row.name, width: 32 },
          { label: "Quantity Sold", value: (row) => row.quantity, width: 22 },
          { label: "Orders", value: (row) => row.orders, width: 12 },
          { label: "Revenue (KES)", value: (row) => row.revenue, width: 18 },
        ],
        rows,
      };

      if (format === "excel") exportToExcel(options);
      else exportToPDF(options);

      showToast(`Branch summary exported to ${format === "excel" ? "Excel" : "PDF"} successfully`);
    } catch (exportError) {
      console.error("Branch summary export failed:", exportError);
      showToast(exportError.message || "Failed to export branch summary", "error");
    } finally {
      setExporting(false);
    }
  };

  /* ================= UI ================= */

  return (
    <AppLayout title="Branch Dashboard" subtitle={branchName}>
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

      {/* ================= BRANCH SWITCHER ================= */}
      <div className="card">
        <div style={{ fontWeight: 900, marginBottom: 8 }}>Select Branch</div>
        <select
          className="input"
          value={selectedBranch}
          onChange={(e) => {
            const nextBranchId = String(e.target.value);
            setProductsPage(1);
            navigate(`/pos-admin/branch/${nextBranchId}`);
          }}
        >
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {/* ================= TABS ================= */}
      <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
        <button
          className="btn"
          onClick={() => setTab("summary")}
          style={{ fontWeight: tab === "summary" ? 900 : 400 }}
        >
          Summary
        </button>
        <button
          className="btn"
          onClick={() => setTab("inventory")}
          style={{ fontWeight: tab === "inventory" ? 900 : 400 }}
        >
          Inventory
        </button>
      </div>

      {/* ================= DATE FILTER (UNCHANGED) ================= */}
      {tab === "summary" && (
        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ fontWeight: 900, marginBottom: 10 }}>Date Filter</div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: 10,
            }}
          >
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {["day", "week", "month", "year", "custom"].map((t) => (
                <button key={t} className="btn" onClick={() => setRangeType(t)}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <StatCard label="Branch" value={branchName} />
              {summary && (
                <ExportMenu
                  exporting={exporting}
                  onExportExcel={() => handleExport("excel")}
                  onExportPDF={() => handleExport("pdf")}
                />
              )}
            </div>
          </div>
           

          {rangeType === "custom" && (
            <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
              <input
                type="date"
                className="input"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
              <input
                type="date"
                className="input"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </div>
          )}

          <div className="muted" style={{ marginTop: 8 }}>
            Showing data from <strong>{start}</strong> to <strong>{end}</strong>
          </div>
        </div>
      )}

      {/* ================= SUMMARY TAB (UNCHANGED LOGIC) ================= */}
      {tab === "summary" &&
        (loading ? (
          <div className="muted">Loading branch data…</div>
        ) : error ? (
          <div className="card" style={{ color: "red", fontWeight: 700 }}>
            {error}
          </div>
        ) : (
          <>
            <div className="grid grid-4" style={{ marginTop: 20 }}>
              <StatCard label="Total Items Sold" value={summary.items_sold ?? summary.total_qty ?? 0} />
              <StatCard label="Total Orders" value={summary.orders ?? summary.orders_count ?? 0} />
              <StatCard
                label="Total Revenue"
                value={`KES ${Number(summary.revenue ?? summary.total_revenue ?? 0).toFixed(2)}`}
              />
              <StatCard
                label="Branch Profit"
                value={`KES ${Number(summary.profit ?? summary.total_profit ?? 0).toFixed(2)}`}
              />
             
            </div>

            <div className="card" style={{ marginTop: 20 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <div style={{ fontWeight: 900 }}>
                  Product Performance
                </div>

                <div className="muted">
                  {productsTotal} products with sales
                </div>
              </div>

              {products.length === 0 ? (
                <div className="muted" style={{ marginTop: 15 }}>
                  No product sales data available.
                </div>
              ) : (
                <>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Sold Qty</th>
                        <th>Revenue</th>
                        <th>Performance</th>
                      </tr>
                    </thead>

                    <tbody>
                      {products.map((p) => {
                        const percentage =
                          productsMaxRevenue > 0
                            ? Math.min(
                                (Number(p.revenue) / productsMaxRevenue) * 100,
                                100
                              )
                            : 0;

                        return (
                          <tr key={p.product_id}>
                            <td>{p.product}</td>

                            <td>
                                {p.quantity_display || "0 kg"}                           

                              
                            </td>

                            <td>
                              KES{" "}
                              {Number(p.revenue).toLocaleString(
                                undefined,
                                {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                }
                              )}
                            </td>

                            <td style={{ minWidth: 150 }}>
                              <div
                                style={{
                                  height: 8,
                                  background: "#e5e7eb",
                                  borderRadius: 4,
                                  overflow: "hidden",
                                }}
                              >
                                <div
                                  style={{
                                    width: `${percentage}%`,
                                    height: "100%",
                                    background: "#10b981",
                                    borderRadius: 4,
                                  }}
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>

                  {/* Pagination */}
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginTop: 16,
                    }}
                  >
                    <div className="muted">
                      Showing{" "}
                      {(productsPage - 1) * 20 + 1}
                      {"–"}
                      {(productsPage - 1) * 20 + products.length}
                      {" of "}
                      {productsTotal}
                    </div>

                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <button
                        className="btn"
                        disabled={!productsPrevious}
                        onClick={() =>
                          setProductsPage((page) =>
                            Math.max(1, page - 1)
                          )
                        }
                      >
                        Previous
                      </button>

                      <span>
                        Page {productsPage}
                      </span>

                      <button
                        className="btn"
                        disabled={!productsNext}
                        onClick={() =>
                          setProductsPage((page) => page + 1)
                        }
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <DataTable
              title="Cashier Performance"
              headers={["Cashier", "Orders", "Revenue"]}
              rows={cashiers.map((c) => [
                c.cashier,
                c.orders,
                `KES ${Number(c.revenue).toFixed(2)}`,
              ])}
            />
          </>
        ))}

      {/* ================= INVENTORY TAB (APPENDED) ================= */}
      {tab === "inventory" && (
        <AdminBranchInventory key={selectedBranch} branchId={selectedBranch} branchName={branchName} />
      )}
    </AppLayout>
  );
}

/* ================= REUSABLE UI ================= */

function StatCard({ label, value }) {
  return (
    <div className="card">
      <div className="muted">{label}</div>
      <div style={{ fontSize: 22, fontWeight: 900 }}>{value}</div>
    </div>
  );
}

function DataTable({ title, headers, rows }) {
  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div style={{ fontWeight: 900 }}>{title}</div>

      {rows.length === 0 ? (
        <div className="muted">No data available</div>
      ) : (
        <table className="table">
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
