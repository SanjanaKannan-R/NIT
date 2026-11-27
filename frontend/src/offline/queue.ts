import { Customer, Item } from "../types";

export interface OfflineOrderDraft {
  client_order_id: string;
  username: string;
  customer_id: number;
  customer_name: string;
  lines: Array<{ item_id: number; item_name: string; qty: string; unit: string; unit_price_paise?: number }>;
  notes?: string;
  created_at: string;
}

const QUEUE_KEY = "kaveri_offline_order_queue_v1";
const CATALOG_CACHE_KEY = "kaveri_offline_catalog_v1";

export function loadOfflineQueue(username?: string): OfflineOrderDraft[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const items: OfflineOrderDraft[] = raw ? JSON.parse(raw) : [];
    return username ? items.filter((i) => i.username === username) : items;
  } catch {
    return [];
  }
}

export function enqueueOfflineOrder(order: OfflineOrderDraft): void {
  const existing = loadOfflineQueue();
  existing.push(order);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(existing));
}

export function removeOfflineOrders(clientOrderIds: string[]): void {
  const idSet = new Set(clientOrderIds);
  const remaining = loadOfflineQueue().filter((o) => !idSet.has(o.client_order_id));
  localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
}

export function cacheSalesCatalog(username: string, customers: Customer[], items: Item[]): void {
  try {
    localStorage.setItem(
      `${CATALOG_CACHE_KEY}:${username}`,
      JSON.stringify({ customers, items, cached_at: new Date().toISOString() })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedSalesCatalog(username: string): { customers: Customer[]; items: Item[]; cached_at: string | null } {
  try {
    const raw = localStorage.getItem(`${CATALOG_CACHE_KEY}:${username}`);
    if (!raw) return { customers: [], items: [], cached_at: null };
    return JSON.parse(raw);
  } catch {
    return { customers: [], items: [], cached_at: null };
  }
}

export function makeClientOrderId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return `off-${crypto.randomUUID()}`;
  }
  return `off-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}
