import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "../../components/AppLayout";
import { api } from "../../api/client";
import { addLocalOfflineCartItem, getCatalogSnapshot, saveCatalogSnapshot } from "../../offline/offlineStore";

/**
 * Modal for adding product with KG / BAG / PIECE support
 * UPDATED: Shows KG, BAG, and PIECE pricing
 */
function isServerUnavailable(error) {
  const status = error?.response?.status;
  return !error?.response || status >= 500;
}

function AddToCartModal({ product, onClose, onAdded }) {
  const [unit, setUnit] = useState("KG");
  const [qty, setQty] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");

  if (!product) return null;

  const kgPerBag = product.bag_weight_kg || 0;
  const kgPerPiece = product.piece_weight_kg || 0;

  // Calculate total weight in KG based on selected unit
  const totalKg =
    unit === "KG"
      ? Number(qty || 0)
      : unit === "BAG"
      ? Number(qty || 0) * Number(kgPerBag)
      : Number(qty || 0) * Number(kgPerPiece);

  // Get the price for selected unit
  const getSelectedPrice = () => {
    if (unit === "KG") return product.price_per_kg;
    if (unit === "BAG") return product.price_per_bag;
    if (unit === "PIECE") return product.price_per_piece;
    return product.price_per_kg;
  };

  const selectedPrice = getSelectedPrice();

  // Build available units dynamically
  const availableUnits = [];
  
  if (product.price_per_kg) {
    availableUnits.push({ value: "KG", label: `KG - KES ${Number(product.price_per_kg).toFixed(2)}/KG` });
  }
  
  if (product.allows_bag && product.price_per_bag) {
    availableUnits.push({ value: "BAG", label: `BAG - KES ${Number(product.price_per_bag).toFixed(2)}/bag (${kgPerBag} KG)` });
  }
  
  if (product.allows_piece && product.price_per_piece) {
    availableUnits.push({ value: "PIECE", label: `PIECE - KES ${Number(product.price_per_piece).toFixed(2)}/piece (${kgPerPiece} KG)` });
  }

  const submit = async () => {
    setMsg("");

    if (product.out_of_stock) {
      setMsg("This product is out of stock");
      return;
    }

    if (!qty || totalKg <= 0) {
      setMsg("Enter a valid quantity");
      return;
    }

    setLoading(true);

    if (!navigator.onLine) {
      try {
        await addLocalOfflineCartItem(product, unit, Number(qty));
        onAdded({ offline: true });
        onClose();
      } catch (error) {
        setMsg(error?.message || "Could not add this item to the offline cart.");
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      await api.post("/api/cart/pos/cart/add/", {
        product: product.id,
        unit: unit,
        quantity: Number(qty),
      });

      onAdded();
      onClose();
    } catch (err) {
      if (isServerUnavailable(err)) {
        try {
          await addLocalOfflineCartItem(product, unit, Number(qty));
          onAdded({ offline: true });
          onClose();
        } catch (offlineError) {
          setMsg(offlineError?.message || "The server is unavailable and this item could not be saved locally.");
        }
      } else {
        setMsg(err?.response?.data?.detail || "Failed to add to cart");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        justifyContent: "center",
        alignItems: "center",
        padding: 16,
        zIndex: 9999,
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <div style={{ fontWeight: 900 }}>Add to Cart</div>
          <button className="btn btn-danger" onClick={onClose}>
            Close
          </button>
        </div>

        <div style={{ marginTop: 10 }}>
          <div style={{ fontWeight: 800 }}>{product.name}</div>
          <div className="muted" style={{ marginTop: 4 }}>
            SKU: {product.sku}
          </div>

          <div className="muted" style={{ marginTop: 4 }}>
            {product.out_of_stock ? (
              <span style={{ color: "red" }}>Out of stock</span>
            ) : (
              <span>
                Available: {Number(product.stock_kg).toFixed(2)} KG
              </span>
            )}
          </div>

          {/* Show all pricing options */}
          <div style={{ marginTop: 8 }}>
            <div className="muted">
              <strong>KG:</strong> KES {Number(product.price_per_kg).toFixed(2)} / KG
            </div>
            {product.allows_bag && product.price_per_bag && (
              <div className="muted">
                <strong>BAG:</strong> KES {Number(product.price_per_bag).toFixed(2)} / bag ({kgPerBag} KG)
              </div>
            )}
            {product.allows_piece && product.price_per_piece && (
              <div className="muted">
                <strong>PIECE:</strong> KES {Number(product.price_per_piece).toFixed(2)} / piece ({kgPerPiece} KG)
              </div>
            )}
          </div>
        </div>

        <div style={{ marginTop: 12 }}>
          {availableUnits.length > 1 ? (
            <select
              className="input"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            >
              {availableUnits.map((u) => (
                <option key={u.value} value={u.value}>
                  {u.label}
                </option>
              ))}
            </select>
          ) : (
            <div className="muted">
              Sold in {availableUnits[0]?.value || "KG"} only - KES {Number(selectedPrice).toFixed(2)}/{availableUnits[0]?.value || "KG"}
            </div>
          )}
        </div>

        <div style={{ marginTop: 10 }}>
          <input
            className="input"
            type="number"
            min="0.01"
            step={unit === "KG" ? "0.01" : "1"}
            placeholder={
              unit === "KG" 
                ? `Quantity in KG (max ${Number(product.stock_kg).toFixed(2)} KG)` 
                : unit === "BAG"
                ? `Number of bags (${kgPerBag} KG each)`
                : `Number of pieces (${kgPerPiece} KG each)`
            }
            value={qty}
            onChange={(e) => setQty(e.target.value)}
          />
        </div>

        <div className="muted" style={{ marginTop: 8 }}>
          Total weight: <b>{totalKg.toFixed(3)} KG</b>
          {selectedPrice && qty && totalKg > 0 && (
            <>
              <br />
              Total price: <b>KES {(Number(qty) * Number(selectedPrice)).toFixed(2)}</b>
            </>
          )}
        </div>

        {msg && <div style={{ marginTop: 8, color: "red" }}>{msg}</div>}

        <button
          className="btn btn-primary"
          style={{ width: "100%", marginTop: 14 }}
          disabled={loading || !qty || totalKg <= 0 || product.out_of_stock}
          onClick={submit}
        >
          {loading ? "Adding..." : `Add ${unit} to Cart`}
        </button>
      </div>
    </div>
  );
}

export default function Products() {
  const navigate = useNavigate();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [q, setQ] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [backendSearched, setBackendSearched] = useState(false);

  const loadProducts = async () => {
    setLoading(true);
    setMsg("");
    try {
      const res = await api.get("/api/products/");
      const freshProducts = res.data || [];
      await saveCatalogSnapshot(freshProducts, {
        branchId: localStorage.getItem("branch_id") || null,
      });
      // Render the reconciled local snapshot, not the raw server response.
      // This reapplies stock consumed by offline sales that are still awaiting sync.
      const reconciledCatalog = await getCatalogSnapshot();
      setProducts(
        reconciledCatalog.products?.length
          ? reconciledCatalog.products
          : freshProducts
      );
    } catch (err) {
      if (!isServerUnavailable(err)) {
        setProducts([]);
        setMsg(err?.response?.data?.detail || "Could not load products. Check your access and try again.");
        return;
      }

      try {
        const cached = await getCatalogSnapshot();
        const activeBranchId = localStorage.getItem("branch_id");
        const cachedBranchId = cached.metadata?.branchId;

        if (
          cached.products?.length &&
          activeBranchId &&
          cachedBranchId &&
          String(activeBranchId) === String(cachedBranchId)
        ) {
          setProducts(cached.products);
          setMsg(
            "Server unavailable. Showing the last catalogue saved for this branch. Stock and prices may have changed; offline checkout with Cash and manual M-Pesa payments will be used."
          );
        } else {
          setProducts([]);
          setMsg(
            "Server unavailable and no verified catalogue snapshot for this branch is available."
          );
        }
      } catch (cacheError) {
        console.error("Failed to read cached catalogue", cacheError);
        setProducts([]);
        setMsg("Server unavailable and the cached catalogue is unavailable.");
      }
    } finally {
      setLoading(false);
    }
  };

  const loadCategories = async () => {
    try {
      const res = await api.get("/api/categories/");
      setCategories(res.data || []);
    } catch (err) {
      console.error("Failed to load categories", err);
    }
  };

  useEffect(() => {
    loadProducts();
    loadCategories();

    const handleServerRestored = () => {
      void loadProducts();
      void loadCategories();
    };

    const handleOfflineStockUpdated = async () => {
      try {
        const cached = await getCatalogSnapshot();
        const activeBranchId = localStorage.getItem("branch_id");
        const cachedBranchId = cached.metadata?.branchId;
        if (
          !cached.products?.length ||
          !activeBranchId ||
          !cachedBranchId ||
          String(activeBranchId) !== String(cachedBranchId)
        ) return;

        const cachedById = new Map(cached.products.map((product) => [String(product.id), product]));
        setProducts((current) => current.map((product) => cachedById.get(String(product.id)) || product));
        setSelectedProduct((current) => current
          ? (cachedById.get(String(current.id)) || current)
          : current);
      } catch (error) {
        console.error("Failed to refresh product stock after offline sale", error);
      }
    };

    window.addEventListener("pos-server-restored", handleServerRestored);
    window.addEventListener("pos-offline-stock-updated", handleOfflineStockUpdated);
    return () => {
      window.removeEventListener("pos-server-restored", handleServerRestored);
      window.removeEventListener("pos-offline-stock-updated", handleOfflineStockUpdated);
    };
  }, []);

  useEffect(() => {
    setBackendSearched(false);
  }, [q, selectedCategory]);

  const localResults = useMemo(() => {
    let filtered = products;
    
    // Filter by search query
    const query = q.trim().toLowerCase();
    if (query) {
      filtered = filtered.filter((p) =>
        String(p.name || "").toLowerCase().includes(query) ||
        String(p.sku || "").toLowerCase().includes(query)
      );
    }
    
    // Filter by category
    if (selectedCategory) {
      filtered = filtered.filter((p) => p.category === parseInt(selectedCategory) || p.category?.toString() === selectedCategory);
    }
    
    return filtered;
  }, [products, q, selectedCategory]);

  const searchBackend = async () => {
    if (!q.trim() && !selectedCategory) return;

    setLoading(true);
    setMsg("");

    try {
      const params = {};
      if (q.trim()) params.search = q;
      if (selectedCategory) params.category = selectedCategory;
      
      const res = await api.get(`/api/products/`, { params });
      setProducts(res.data || []);
      setBackendSearched(true);
    } catch (err) {
      setMsg("Γ¥î Failed to search in store");
    } finally {
      setLoading(false);
    }
  };

  const resetSearch = async () => {
    setQ("");
    setSelectedCategory("");
    setBackendSearched(false);
    await loadProducts();
  };

  const displayProducts = q || selectedCategory
    ? backendSearched
      ? products
      : localResults
    : products;

  // Helper to get unit display text
  const getUnitDisplayText = (product) => {
    const units = [];
    units.push("KG");
    if (product.allows_bag) units.push("BAG");
    if (product.allows_piece) units.push("PIECE");
    
    if (units.length === 1) return `Sold in ${units[0]} only`;
    if (units.length === 2) return `Sold in ${units[0]} / ${units[1]}`;
    return `Sold in ${units[0]} / ${units[1]} / ${units[2]}`;
  };

  const getWeightInfo = (product, unit) => {
    if (unit === "BAG") return `${product.bag_weight_kg} KG per bag`;
    if (unit === "PIECE") return `${product.piece_weight_kg} KG per piece`;
    return null;
  };

  return (
    <AppLayout title="Products" subtitle="Search products and add to cart">
      <AddToCartModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAdded={(result) => setMsg(result?.offline ? "Added to offline cart" : "Added to cart")}
      />

      <div className="card">
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input
            className="input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search product name or SKU..."
            style={{ flex: 2, minWidth: 200 }}
          />

          <select
            className="input"
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            style={{ flex: 1, minWidth: 150 }}
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          {(q || selectedCategory) && (
            <button className="btn btn-secondary" onClick={resetSearch}>
              Clear
            </button>
          )}

          <button className="btn btn-primary" onClick={() => navigate("/cart")}>
            Go to Cart
          </button>
        </div>

        {(q || selectedCategory) && !backendSearched && (
          <div style={{ marginTop: 12 }}>
            <button
              className="btn btn-primary"
              onClick={searchBackend}
              style={{ width: "100%" }}
            >
              Search in Store
            </button>
          </div>
        )}

        {msg && <div style={{ marginTop: 10, fontWeight: 800 }}>{msg}</div>}
      </div>

      <div style={{ marginTop: 16 }}>
        {loading ? (
          <div className="muted">Loading products...</div>
        ) : displayProducts.length === 0 ? (
          <div className="card" style={{ textAlign: "center" }}>
            <div className="muted">No products found.</div>
            {(q || selectedCategory) && !backendSearched && (
              <button
                className="btn btn-primary"
                style={{ marginTop: 10 }}
                onClick={searchBackend}
              >
                Search in Store
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-4">
            {displayProducts.map((p) => (
              <div className="card" key={p.id}>
                <div style={{ fontWeight: 900 }}>{p.name}</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  SKU: {p.sku}
                </div>

                <div className="muted" style={{ marginTop: 4 }}>
                  {getUnitDisplayText(p)}
                </div>

                {/* Show KG price prominently */}
                <div style={{ marginTop: 8, fontWeight: 900 }}>
                  KES {Number(p.price_per_kg).toFixed(2)} / KG
                </div>

                {/* Show bag price if available */}
                {p.allows_bag && p.price_per_bag && (
                  <div className="muted" style={{ marginTop: 4 }}>
                    KES {Number(p.price_per_bag).toFixed(2)} / bag ({p.bag_weight_kg} KG)
                  </div>
                )}

                {/* Show piece price if available */}
                {p.allows_piece && p.price_per_piece && (
                  <div className="muted" style={{ marginTop: 4 }}>
                    KES {Number(p.price_per_piece).toFixed(2)} / piece ({p.piece_weight_kg} KG)
                  </div>
                )}

                <div style={{ marginTop: 6 }}>
                  {p.out_of_stock ? (
                    <span style={{ color: "red", fontWeight: 800 }}>
                      OUT OF STOCK
                    </span>
                  ) : (
                    <span style={{ color: "green", fontWeight: 800 }}>
                      Stock: {Number(p.stock_kg).toFixed(2)} KG
                    </span>
                  )}
                </div>

                <button
                  className="btn btn-primary"
                  style={{
                    width: "100%",
                    marginTop: 10,
                    opacity: p.out_of_stock ? 0.6 : 1,
                    cursor: p.out_of_stock ? "not-allowed" : "pointer",
                  }}
                  disabled={p.out_of_stock}
                  onClick={() => {
                    if (!p.out_of_stock) {
                      setSelectedProduct(p);
                    }
                  }}
                >
                  {p.out_of_stock ? "Out of Stock" : "Add to Cart"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
