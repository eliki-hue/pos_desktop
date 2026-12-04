import { api } from "../api/axios";
import { listOfflineSales, updateOfflineSale } from "./offlineStore";

let activeSync = null;

/**
 * Reconcile queued offline sales for the currently authenticated cashier.
 * The server's offline UUID remains the final idempotency guard, so retries
 * after a lost response cannot create duplicate sales.
 */
export function syncPendingOfflineSales(user) {
  if (!navigator.onLine || !user?.id || user?.offline_mode) {
    return Promise.resolve({ synced: 0, rejected: 0, conflicts: 0 });
  }
  if (activeSync) return activeSync;

  activeSync = (async () => {
    let synced = 0;
    let rejected = 0;
    let conflicts = 0;
    const queue = await listOfflineSales();
    const pending = queue.filter((sale) => ["PENDING", "SYNCING"].includes(sale.status));

    for (const sale of pending) {
      if (Number(sale.cashier_id) !== Number(user.id)) continue;
      if (Number(sale.branch_id) !== Number(user.branch?.id)) continue;

      if (!sale.offline_ticket || !sale.device_id || !Array.isArray(sale.items) || !sale.items.length) {
        await updateOfflineSale(sale.offlineId, {
          status: "REJECTED",
          lastError: "Offline sale record is incomplete.",
        });
        rejected += 1;
        continue;
      }

      await updateOfflineSale(sale.offlineId, {
        status: "SYNCING",
        attempts: Number(sale.attempts || 0) + 1,
        lastError: null,
      });

      try {
        const response = await api.post("/api/pos/offline-sync/", {
          offline_ticket: sale.offline_ticket,
          offline_id: sale.offlineId,
          device_id: sale.device_id,
          branch_id: sale.branch_id,
          amount_given: sale.amount_given,
          change_given: sale.change_given,
          payment_method: sale.payment_method || "CASH",
          mpesa_reference: sale.mpesa_reference || "",
          payment_mode: sale.payment_mode || "FULL",
          customer: sale.customer || null,
          ...(Array.isArray(sale.payments) ? { payments: sale.payments } : {}),
          items: sale.items,
        }, { timeout: 15000 });
        await updateOfflineSale(sale.offlineId, {
          status: "SYNCED",
          server_sale_id: response.data?.sale_id || null,
          syncedAt: new Date().toISOString(),
          lastError: null,
        });
        synced += 1;
      } catch (error) {
        const statusCode = error?.response?.status;
        const reason = error?.response?.data?.reason
          || error?.response?.data?.detail
          || error.message
          || "Sync failed.";

        if (statusCode === 409) {
          await updateOfflineSale(sale.offlineId, {
            status: "CONFLICT",
            lastError: String(reason).slice(0, 1000),
          });
          conflicts += 1;
          continue;
        }

        if (statusCode === 400 || statusCode === 403) {
          await updateOfflineSale(sale.offlineId, {
            status: "REJECTED",
            lastError: String(reason).slice(0, 1000),
          });
          rejected += 1;
          continue;
        }

        // A 401 means the cashier must re-authenticate; network and server
        // failures are retryable. Keep the sale queued and stop this batch.
        await updateOfflineSale(sale.offlineId, {
          status: "PENDING",
          lastError: String(reason).slice(0, 1000),
        });
        break;
      }
    }

    return { synced, rejected, conflicts };
  })().finally(() => {
    activeSync = null;
  });

  return activeSync;
}
