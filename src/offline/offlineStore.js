const DB_NAME = "pos-offline";
const DB_VERSION = 1;
const STORES = { catalog: "catalog", sales: "sales", metadata: "metadata" };

function notifyOfflineQueueChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("pos-offline-queue-updated"));
  }
}
let databasePromise;

function openDatabase() {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is not available in this browser."));
  }
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.catalog)) {
          db.createObjectStore(STORES.catalog, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.sales)) {
          const sales = db.createObjectStore(STORES.sales, { keyPath: "offlineId" });
          sales.createIndex("status", "status", { unique: false });
          sales.createIndex("createdAt", "createdAt", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORES.metadata)) {
          db.createObjectStore(STORES.metadata, { keyPath: "key" });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); databasePromise = undefined; };
        resolve(db);
      };
      request.onerror = () => {
        databasePromise = undefined;
        reject(request.error || new Error("Unable to open local POS storage."));
      };
      request.onblocked = () => reject(new Error("POS storage upgrade is blocked by another open tab."));
    });
  }
  return databasePromise;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Local storage request failed."));
  });
}

export async function saveCatalogSnapshot(products, metadata = {}) {
  if (!Array.isArray(products)) throw new TypeError("Products must be an array.");
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORES.catalog, STORES.metadata, STORES.sales], "readwrite");
    const catalogStore = tx.objectStore(STORES.catalog);
    const salesRequest = tx.objectStore(STORES.sales).getAll();
    const branchId = metadata.branchId == null ? null : String(metadata.branchId);
    let adjustedCount = 0;

    salesRequest.onsuccess = () => {
      try {
        const unsyncedSales = (salesRequest.result || []).filter((sale) =>
          sale.status !== "SYNCED" &&
          branchId !== null &&
          String(sale.branch_id) === branchId &&
          Array.isArray(sale.items)
        );
        const deductionsByProduct = new Map();
        const productsById = new Map(
          products.filter((product) => product?.id != null)
            .map((product) => [String(product.id), product])
        );

        for (const sale of unsyncedSales) {
          for (const line of sale.items) {
            const productId = String(line.product_id ?? line.product ?? "");
            const quantity = Number(line.quantity);
            const unit = String(line.unit || "KG").toUpperCase();
            if (!productId || !Number.isFinite(quantity) || quantity <= 0) continue;

            const product = productsById.get(productId);
            if (!product) continue;

            let weightPerUnit = Number(line.weight_per_unit_kg);
            if (!Number.isFinite(weightPerUnit) || weightPerUnit <= 0) {
              weightPerUnit = 1;
              if (unit === "BAG") {
                if (!product.allows_bag) continue;
                weightPerUnit = Number(product.bag_weight_kg);
              } else if (unit === "PIECE") {
                if (!product.allows_piece) continue;
                weightPerUnit = Number(product.piece_weight_kg);
              } else if (unit !== "KG") {
                continue;
              }
            }

            if (!Number.isFinite(weightPerUnit) || weightPerUnit <= 0) continue;
            const weight = Math.round(quantity * weightPerUnit * 1000) / 1000;
            deductionsByProduct.set(
              productId,
              (deductionsByProduct.get(productId) || 0) + weight
            );
          }
        }

        catalogStore.clear();
        for (const product of products) {
          if (product?.id == null) continue;
          const deduction = deductionsByProduct.get(String(product.id)) || 0;
          if (deduction > 0) {
            const serverStock = Number(product.stock_kg);
            if (Number.isFinite(serverStock) && serverStock >= 0) {
              const remaining = Math.max(
                0,
                Math.round((serverStock - deduction) * 1000) / 1000
              );
              catalogStore.put({
                ...product,
                stock_kg: remaining.toFixed(3),
                out_of_stock: remaining <= 0,
              });
              adjustedCount += 1;
              continue;
            }
          }
          catalogStore.put(product);
        }

        tx.objectStore(STORES.metadata).put({
          key: "catalogSnapshot",
          savedAt: new Date().toISOString(),
          productCount: products.length,
          unsyncedSaleCount: unsyncedSales.length,
          ...metadata,
        });
      } catch (error) {
        try { tx.abort(); } catch { reject(error); }
      }
    };

    salesRequest.onerror = () => {
      try { tx.abort(); } catch {
        reject(salesRequest.error || new Error("Could not read offline sales for stock reconciliation."));
      }
    };
    tx.oncomplete = () => resolve({ saved: true, adjustedProducts: adjustedCount });
    tx.onerror = () => reject(tx.error || new Error("Could not save product catalogue."));
    tx.onabort = () => reject(tx.error || new Error("Catalogue save was aborted."));
  });
}

export async function getCatalogSnapshot() {
  const db = await openDatabase();
  const tx = db.transaction([STORES.catalog, STORES.metadata], "readonly");
  const productsRequest = tx.objectStore(STORES.catalog).getAll();
  const metadataRequest = tx.objectStore(STORES.metadata).get("catalogSnapshot");
  const [products, metadata] = await Promise.all([
    requestResult(productsRequest), requestResult(metadataRequest),
  ]);
  return { products, metadata: metadata || null };
}

export async function enqueueOfflineSale(sale) {
  if (!sale || typeof sale !== "object" || !sale.offlineId) {
    throw new TypeError("An offline sale with a stable offlineId is required.");
  }
  const record = {
    ...sale, status: "PENDING", attempts: 0,
    createdAt: sale.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.sales, "readwrite");
    const request = tx.objectStore(STORES.sales).add(record);
    request.onsuccess = () => resolve(record);
    request.onerror = () => reject(
      request.error?.name === "ConstraintError"
        ? new Error("This offline sale has already been recorded.")
        : request.error || new Error("Could not queue offline sale.")
    );
    tx.onabort = () => reject(tx.error || new Error("Offline sale queue transaction aborted."));
  });
}

export async function listOfflineSales(status) {
  const db = await openDatabase();
  const tx = db.transaction(STORES.sales, "readonly");
  const store = tx.objectStore(STORES.sales);
  return requestResult(status ? store.index("status").getAll(status) : store.getAll());
}

export async function updateOfflineSale(offlineId, updates) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.sales, "readwrite");
    const store = tx.objectStore(STORES.sales);
    const request = store.get(offlineId);
    request.onsuccess = () => {
      if (!request.result) {
        tx.abort();
        reject(new Error("Offline sale was not found."));
        return;
      }
      store.put({ ...request.result, ...updates, offlineId, updatedAt: new Date().toISOString() });
    };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => { notifyOfflineQueueChange(); resolve(true); };
    tx.onerror = () => reject(tx.error || new Error("Could not update offline sale."));
  });
}

export async function getOfflineQueueSummary() {
  const records = await listOfflineSales();
  return records.reduce((summary, sale) => {
    summary[sale.status] = (summary[sale.status] || 0) + 1;
    return summary;
  }, { PENDING: 0, SYNCING: 0, SYNCED: 0, REJECTED: 0, CONFLICT: 0 });
}

export async function saveOfflineMetadata(key, value) {
  if (!key) throw new TypeError("Metadata key is required.");
  const db = await openDatabase();
  const tx = db.transaction(STORES.metadata, "readwrite");
  tx.objectStore(STORES.metadata).put({ key, value, updatedAt: new Date().toISOString() });
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not save POS metadata."));
  });
}

export async function getOfflineMetadata(key) {
  const db = await openDatabase();
  const tx = db.transaction(STORES.metadata, "readonly");
  return requestResult(tx.objectStore(STORES.metadata).get(key));
}

function createDeviceIdentifier() {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("Secure browser randomness is required for offline POS.");
  }
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A stable browser installation identifier used to bind server-issued offline
 * authorization to this POS installation. It is not hardware attestation.
 */
export async function getOrCreateDeviceId() {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.metadata, "readwrite");
    const store = tx.objectStore(STORES.metadata);
    const request = store.get("deviceId");
    let deviceId;
    request.onsuccess = () => {
      deviceId = request.result?.value;
      if (!deviceId) {
        deviceId = createDeviceIdentifier();
        store.put({ key: "deviceId", value: deviceId, updatedAt: new Date().toISOString() });
      }
    };
    request.onerror = () => reject(request.error || new Error("Could not read POS device identity."));
    tx.oncomplete = () => resolve(deviceId);
    tx.onerror = () => reject(tx.error || new Error("Could not persist POS device identity."));
    tx.onabort = () => reject(tx.error || new Error("POS device identity transaction aborted."));
  });
}

export async function saveOfflineAuthorization(authorization) {
  if (!authorization?.ticket || !authorization?.device_id || !authorization?.expires_at || !authorization?.cashier?.id) {
    throw new TypeError("A complete cashier-bound server-issued offline authorization is required.");
  }
  const deviceId = await getOrCreateDeviceId();
  if (authorization.device_id !== deviceId) {
    throw new Error("Offline authorization belongs to a different POS device.");
  }
  return saveOfflineMetadata(offlineAuthorizationKey(authorization.cashier.id), authorization);
}

export async function getOfflineAuthorization(cashierId) {
  if (!cashierId) return null;
  const record = await getOfflineMetadata(offlineAuthorizationKey(cashierId));
  const authorization = record?.value;
  if (!authorization?.ticket || !authorization?.expires_at) return null;
  if (Date.parse(authorization.expires_at) <= Date.now()) return null;
  const deviceId = await getOrCreateDeviceId();
  if (authorization.device_id !== deviceId || Number(authorization.cashier?.id) !== Number(cashierId)) return null;
  return authorization;
}

function resolveOfflinePrice(product, unit) {
  const normalizedUnit = String(unit || "KG").toUpperCase();
  const priceMap = {
    KG: product?.price_per_kg,
    BAG: product?.price_per_bag,
    PIECE: product?.price_per_piece,
  };
  if (!(normalizedUnit in priceMap)) throw new Error("Unsupported sales unit.");
  if (normalizedUnit === "BAG" && !product?.allows_bag) throw new Error("This product cannot be sold by bag.");
  if (normalizedUnit === "PIECE" && !product?.allows_piece) throw new Error("This product cannot be sold by piece.");
  const price = Number(priceMap[normalizedUnit]);
  if (!Number.isFinite(price) || price < 0) throw new Error("This product has no valid offline selling price.");
  const weight = normalizedUnit === "BAG"
    ? Number(product?.bag_weight_kg)
    : normalizedUnit === "PIECE"
      ? Number(product?.piece_weight_kg)
      : 1;
  if (normalizedUnit !== "KG" && (!Number.isFinite(weight) || weight <= 0)) {
    throw new Error("This product has an invalid unit weight configuration.");
  }
  return { unit: normalizedUnit, price, weight };
}

function normalizeOfflineQuantity(quantity, unit) {
  const value = Number(quantity);
  if (!Number.isFinite(value) || value <= 0) throw new Error("Quantity must be greater than zero.");
  if (unit !== "KG" && !Number.isInteger(value)) throw new Error("Bag and piece quantities must be whole numbers.");
  if (value > 100000) throw new Error("Quantity exceeds the allowed limit.");
  return value;
}

function recalculateOfflineLine(line, quantity) {
  const normalized = normalizeOfflineQuantity(quantity, line.unit);
  const subtotalCents = Math.round(normalized * Number(line.unit_price) * 100);
  return { ...line, quantity: normalized, subtotal: (subtotalCents / 100).toFixed(2) };
}

export async function getLocalOfflineCart() {
  const record = await getOfflineMetadata("localCart");
  return Array.isArray(record?.value) ? record.value : [];
}

export async function addLocalOfflineCartItem(product, unit, quantity) {
  if (!product?.id || product.is_active === false) throw new Error("Product is unavailable.");
  const pricing = resolveOfflinePrice(product, unit);
  const normalizedQuantity = normalizeOfflineQuantity(quantity, pricing.unit);
  const key = `${product.id}:${pricing.unit}`;
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.metadata, "readwrite");
    const store = tx.objectStore(STORES.metadata);
    const request = store.get("localCart");
    let nextCart = [];
    request.onsuccess = () => {
      const current = Array.isArray(request.result?.value) ? request.result.value : [];
      const existingIndex = current.findIndex((line) => line.key === key);
      nextCart = [...current];
      if (existingIndex >= 0) {
        const combinedQuantity = Number(nextCart[existingIndex].quantity) + normalizedQuantity;
        nextCart[existingIndex] = recalculateOfflineLine(nextCart[existingIndex], combinedQuantity);
      } else {
        const line = {
          key,
          product_id: product.id,
          product_name: String(product.name || "Unnamed product"),
          sku: String(product.sku || ""),
          unit: pricing.unit,
          quantity: normalizedQuantity,
          unit_price: pricing.price.toFixed(2),
          subtotal: (Math.round(normalizedQuantity * pricing.price * 100) / 100).toFixed(2),
          cost_snapshot: product[`cost_per_${pricing.unit.toLowerCase()}`] ?? null,
          weight_per_unit_kg: pricing.weight,
          added_at: new Date().toISOString(),
        };
        nextCart.push(line);
      }
      store.put({ key: "localCart", value: nextCart, updatedAt: new Date().toISOString() });
    };
    request.onerror = () => reject(request.error || new Error("Could not read the offline cart."));
    tx.oncomplete = () => resolve(nextCart);
    tx.onerror = () => reject(tx.error || new Error("Could not save the offline cart."));
    tx.onabort = () => reject(tx.error || new Error("Offline cart update was aborted."));
  });
}

export async function updateLocalOfflineCartItem(productId, unit, quantity) {
  const normalizedUnit = String(unit || "KG").toUpperCase();
  const key = `${productId}:${normalizedUnit}`;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.metadata, "readwrite");
    const store = tx.objectStore(STORES.metadata);
    const request = store.get("localCart");
    let nextCart = [];
    request.onsuccess = () => {
      const current = Array.isArray(request.result?.value) ? request.result.value : [];
      nextCart = current.map((line) => line.key === key ? recalculateOfflineLine(line, quantity) : line);
      if (!nextCart.some((line) => line.key === key)) {
        tx.abort();
        reject(new Error("Offline cart item was not found."));
        return;
      }
      store.put({ key: "localCart", value: nextCart, updatedAt: new Date().toISOString() });
    };
    request.onerror = () => reject(request.error || new Error("Could not read the offline cart."));
    tx.oncomplete = () => resolve(nextCart);
    tx.onerror = () => reject(tx.error || new Error("Could not update the offline cart."));
  });
}

export async function removeLocalOfflineCartItem(productId, unit) {
  const key = `${productId}:${String(unit || "KG").toUpperCase()}`;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.metadata, "readwrite");
    const store = tx.objectStore(STORES.metadata);
    const request = store.get("localCart");
    let nextCart = [];
    request.onsuccess = () => {
      const current = Array.isArray(request.result?.value) ? request.result.value : [];
      nextCart = current.filter((line) => line.key !== key);
      store.put({ key: "localCart", value: nextCart, updatedAt: new Date().toISOString() });
    };
    request.onerror = () => reject(request.error || new Error("Could not read the offline cart."));
    tx.oncomplete = () => resolve(nextCart);
    tx.onerror = () => reject(tx.error || new Error("Could not update the offline cart."));
  });
}

export async function clearLocalOfflineCart() {
  return saveOfflineMetadata("localCart", []);
}

/**
 * Atomically enqueue a completed offline sale and empty the working cart.
 * A failed queue write leaves the cart intact; a successful commit cannot
 * clear the cart without also persisting the sale.
 */
export async function commitOfflineSale(sale) {
  if (!sale || typeof sale !== "object" || !sale.offlineId) {
    throw new TypeError("A completed offline sale with a stable offlineId is required.");
  }
  if (!Array.isArray(sale.items) || sale.items.length === 0) {
    throw new TypeError("An offline sale must contain at least one item.");
  }

  const record = {
    ...sale,
    status: "PENDING",
    attempts: 0,
    createdAt: sale.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const db = await openDatabase();

  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORES.sales, STORES.metadata, STORES.catalog], "readwrite");
    const catalogStore = tx.objectStore(STORES.catalog);
    const catalogRequest = catalogStore.getAll();
    let validationError = null;
    let stockChanged = false;

    const abortWithError = (error) => {
      validationError = error instanceof Error ? error : new Error(String(error));
      try { tx.abort(); } catch { reject(validationError); }
    };

    catalogRequest.onsuccess = () => {
      try {
        const catalog = catalogRequest.result || [];
        const productsById = new Map(catalog.map((product) => [String(product.id), product]));
        const requiredWeightByProduct = new Map();

        for (const line of sale.items) {
          const productId = Number(line.product_id ?? line.product);
          const unit = String(line.unit || "KG").toUpperCase();
          const quantity = Number(line.quantity);

          if (!Number.isSafeInteger(productId) || productId <= 0) {
            throw new Error("An offline sale contains an invalid product ID.");
          }
          if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) {
            throw new Error("An offline sale contains an invalid quantity.");
          }
          if (!["KG", "BAG", "PIECE"].includes(unit)) {
            throw new Error("An offline sale contains an unsupported sales unit.");
          }
          if (unit !== "KG" && !Number.isInteger(quantity)) {
            throw new Error("Bag and piece quantities must be whole numbers.");
          }

          const product = productsById.get(String(productId));
          if (!product || product.is_active === false) {
            throw new Error("A product in this offline sale is missing from the cached catalogue. Refresh the catalogue while online before selling it offline.");
          }

          let weightPerUnit = 1;
          if (unit === "BAG") {
            if (!product.allows_bag) throw new Error((product.name || "This product") + " cannot be sold by bag.");
            weightPerUnit = Number(product.bag_weight_kg);
          } else if (unit === "PIECE") {
            if (!product.allows_piece) throw new Error((product.name || "This product") + " cannot be sold by piece.");
            weightPerUnit = Number(product.piece_weight_kg);
          }
          if (!Number.isFinite(weightPerUnit) || weightPerUnit <= 0) {
            throw new Error((product.name || "A product") + " has an invalid " + unit.toLowerCase() + " weight configuration in the cached catalogue.");
          }

          const requiredWeight = Math.round(quantity * weightPerUnit * 1000) / 1000;
          const key = String(productId);
          requiredWeightByProduct.set(key, (requiredWeightByProduct.get(key) || 0) + requiredWeight);
        }

        for (const [productId, requiredWeight] of requiredWeightByProduct) {
          const product = productsById.get(productId);
          const availableWeight = Number(product.stock_kg);
          if (!Number.isFinite(availableWeight) || availableWeight < 0) {
            throw new Error((product.name || "A product") + " has invalid cached stock. Refresh the catalogue while online before selling offline.");
          }
          const remainingWeight = Math.round((availableWeight - requiredWeight) * 1000) / 1000;
          if (remainingWeight < -0.0005) {
            throw new Error(
              "Insufficient cached stock for " + (product.name || "product") + ": " +
              availableWeight.toFixed(3) + " KG available, " + requiredWeight.toFixed(3) +
              " KG required. The offline sale was not saved."
            );
          }
          const normalizedRemaining = Math.max(0, remainingWeight);
          catalogStore.put({
            ...product,
            stock_kg: normalizedRemaining.toFixed(3),
            out_of_stock: normalizedRemaining <= 0,
          });
          stockChanged = true;
        }

        tx.objectStore(STORES.sales).add(record);
        tx.objectStore(STORES.metadata).put({
          key: "localCart",
          value: [],
          updatedAt: new Date().toISOString(),
        });
      } catch (error) {
        abortWithError(error);
      }
    };

    catalogRequest.onerror = () => abortWithError(
      catalogRequest.error || new Error("Could not read cached stock for the offline sale.")
    );
    tx.oncomplete = () => {
      notifyOfflineQueueChange();
      if (stockChanged && typeof window !== "undefined") {
        window.dispatchEvent(new Event("pos-offline-stock-updated"));
      }
      resolve(record);
    };
    tx.onerror = () => reject(validationError || tx.error || new Error("Could not safely save the offline sale."));
    tx.onabort = () => reject(validationError || tx.error || new Error("Offline sale transaction was aborted."));
  });
}

export async function clearOfflineAuthorization(cashierId) {
  if (!cashierId) throw new TypeError("Cashier ID is required to clear offline authorization.");
  const db = await openDatabase();
  const tx = db.transaction(STORES.metadata, "readwrite");
  tx.objectStore(STORES.metadata).delete(offlineAuthorizationKey(cashierId));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not clear offline authorization."));
  });
}

const OFFLINE_CASHIER_INDEX_KEY = "offlineCashierIds";
const OFFLINE_LEGACY_KEYS = ["offlinePassphrase", "offlineProfile", "offlineUnlockAttempts", "offlineAuthorization"];
const PBKDF2_ITERATIONS = 600000;

const offlineCredentialKey = (cashierId) => `offlineCredential:${cashierId}`;
const offlineProfileKey = (cashierId) => `offlineProfile:${cashierId}`;
const offlineAuthorizationKey = (cashierId) => `offlineAuthorization:${cashierId}`;
const offlineAttemptsKey = (cashierId) => `offlineUnlockAttempts:${cashierId}`;

function bytesToBase64(bytes) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToBytes(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function derivePasswordVerifier(password, salt) {
  if (!globalThis.crypto?.subtle) throw new Error("Secure WebCrypto is required for offline login.");
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]
  );
  return crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    material, 256
  );
}

async function addOfflineCashierId(cashierId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.metadata, "readwrite");
    const store = tx.objectStore(STORES.metadata);
    const request = store.get(OFFLINE_CASHIER_INDEX_KEY);
    request.onsuccess = () => {
      const ids = Array.isArray(request.result?.value) ? request.result.value : [];
      if (!ids.some((id) => String(id) === String(cashierId))) {
        store.put({
          key: OFFLINE_CASHIER_INDEX_KEY,
          value: [...ids, cashierId],
          updatedAt: new Date().toISOString(),
        });
      }
    };
    request.onerror = () => reject(request.error || new Error("Could not read offline cashier index."));
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not update offline cashier index."));
    tx.onabort = () => reject(tx.error || new Error("Offline cashier index update was aborted."));
  });
}

export async function saveOfflineProfile(user) {
  if (!user?.id || !user?.branch?.id) throw new Error("A cashier with an assigned branch is required.");
  const safeProfile = {
    id: user.id,
    username: user.username,
    email: user.email || "",
    role: user.role,
    branch: { id: user.branch.id, name: user.branch.name || "" },
  };
  await saveOfflineMetadata(offlineProfileKey(user.id), safeProfile);
  await addOfflineCashierId(user.id);
  return true;
}

export async function saveOfflinePasswordCredential(user, password) {
  if (!user?.id || !user?.username || !user?.branch?.id) {
    throw new Error("A valid cashier profile with an assigned branch is required.");
  }
  if (typeof password !== "string" || password.length < 1 || password.length > 1024) {
    throw new Error("The online password is invalid.");
  }
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const verifier = await derivePasswordVerifier(password, salt);
  await saveOfflineMetadata(offlineCredentialKey(user.id), {
    salt: bytesToBase64(salt),
    verifier: bytesToBase64(new Uint8Array(verifier)),
    iterations: PBKDF2_ITERATIONS,
    algorithm: "PBKDF2-SHA256",
    username: String(user.username).toLowerCase(),
    provisionedAt: new Date().toISOString(),
  });
  await saveOfflineProfile(user);
  await saveOfflineMetadata(offlineAttemptsKey(user.id), { failures: 0, lockedUntil: 0 });
  // Retire the old separate-passphrase scheme after this cashier signs in online.
  for (const key of OFFLINE_LEGACY_KEYS) await deleteOfflineMetadata(key);
  return true;
}

export async function hasOfflinePasswordCredential(cashierId) {
  if (cashierId) {
    const record = await getOfflineMetadata(offlineCredentialKey(cashierId));
    return Boolean(record?.value?.salt && record?.value?.verifier);
  }
  const index = await getOfflineMetadata(OFFLINE_CASHIER_INDEX_KEY);
  const ids = Array.isArray(index?.value) ? index.value : [];
  for (const id of ids) {
    const record = await getOfflineMetadata(offlineCredentialKey(id));
    if (record?.value?.salt && record?.value?.verifier) return true;
  }
  return false;
}

export async function verifyOfflinePassword(username, password) {
  const normalizedUsername = String(username || "").trim().toLowerCase();
  if (!normalizedUsername || typeof password !== "string" || !password) {
    throw new Error("Enter your usual POS username and password.");
  }

  const index = await getOfflineMetadata(OFFLINE_CASHIER_INDEX_KEY);
  const ids = Array.isArray(index?.value) ? index.value : [];
  let matchedProfile = null;
  let credential = null;

  for (const cashierId of ids) {
    const profileRecord = await getOfflineMetadata(offlineProfileKey(cashierId));
    const candidateProfile = profileRecord?.value;
    if (String(candidateProfile?.username || "").toLowerCase() !== normalizedUsername) continue;
    matchedProfile = candidateProfile;
    credential = (await getOfflineMetadata(offlineCredentialKey(cashierId)))?.value;
    break;
  }

  if (!matchedProfile || !credential?.salt || !credential?.verifier) {
    throw new Error("Offline access is not provisioned for this user on this device. Sign in online first.");
  }

  const attemptsKey = offlineAttemptsKey(matchedProfile.id);
  const attemptsRecord = (await getOfflineMetadata(attemptsKey))?.value || {};
  const now = Date.now();
  if (Number(attemptsRecord.lockedUntil || 0) > now) {
    const seconds = Math.ceil((attemptsRecord.lockedUntil - now) / 1000);
    throw new Error(`Offline login is temporarily locked. Try again in ${seconds} seconds.`);
  }

  const candidate = await derivePasswordVerifier(password, base64ToBytes(credential.salt));
  const expected = base64ToBytes(credential.verifier);
  const actual = new Uint8Array(candidate);
  let mismatch = actual.length ^ expected.length;
  for (let i = 0; i < Math.max(actual.length, expected.length); i += 1) {
    mismatch |= (actual[i] || 0) ^ (expected[i] || 0);
  }

  if (mismatch !== 0) {
    const failures = Number(attemptsRecord.failures || 0) + 1;
    const delaySeconds = Math.min(900, 2 ** Math.min(failures, 10));
    await saveOfflineMetadata(attemptsKey, {
      failures,
      lockedUntil: failures >= 5 ? now + delaySeconds * 1000 : 0,
    });
    throw new Error(failures >= 5
      ? `Incorrect password. Offline login is locked for ${delaySeconds} seconds.`
      : "Incorrect username or password.");
  }

  await saveOfflineMetadata(attemptsKey, { failures: 0, lockedUntil: 0 });
  const authorization = await getOfflineAuthorization(matchedProfile.id);
  if (!authorization || Number(matchedProfile.id) !== Number(authorization.cashier?.id)
      || Number(matchedProfile.branch?.id) !== Number(authorization.branch?.id)) {
    throw new Error("Offline authorization is missing, expired, or does not match this cashier and branch. Connect to the internet and sign in again.");
  }
  return matchedProfile;
}

async function deleteOfflineMetadata(key) {
  const db = await openDatabase();
  const tx = db.transaction(STORES.metadata, "readwrite");
  tx.objectStore(STORES.metadata).delete(key);
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not remove legacy offline credentials."));
  });
}

export async function clearOfflineCredentials(cashierId) {
  const db = await openDatabase();
  const tx = db.transaction(STORES.metadata, "readwrite");
  const store = tx.objectStore(STORES.metadata);
  if (cashierId) {
    [offlineCredentialKey(cashierId), offlineProfileKey(cashierId), offlineAuthorizationKey(cashierId), offlineAttemptsKey(cashierId)]
      .forEach((key) => store.delete(key));
    const indexRequest = store.get(OFFLINE_CASHIER_INDEX_KEY);
    indexRequest.onsuccess = () => {
      const ids = Array.isArray(indexRequest.result?.value) ? indexRequest.result.value : [];
      store.put({ key: OFFLINE_CASHIER_INDEX_KEY, value: ids.filter((id) => String(id) !== String(cashierId)) });
    };
  } else {
    const indexRequest = store.get(OFFLINE_CASHIER_INDEX_KEY);
    indexRequest.onsuccess = () => {
      const ids = Array.isArray(indexRequest.result?.value) ? indexRequest.result.value : [];
      for (const id of ids) {
        [offlineCredentialKey(id), offlineProfileKey(id), offlineAuthorizationKey(id), offlineAttemptsKey(id)]
          .forEach((key) => store.delete(key));
      }
      OFFLINE_LEGACY_KEYS.forEach((key) => store.delete(key));
      store.delete(OFFLINE_CASHIER_INDEX_KEY);
    };
  }
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not clear offline credentials."));
  });
}
