import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, CloudOff, Download, RefreshCw, ShoppingBag, Trash2 } from "lucide-react";
import { apiRequest, downloadAuthorizedFile } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import {
  OfflineOrderDraft,
  cacheSalesCatalog,
  enqueueOfflineOrder,
  loadCachedSalesCatalog,
  loadOfflineQueue,
  makeClientOrderId,
  removeOfflineOrders,
} from "../offline/queue";
import { Customer, Item, SalesOrder, User } from "../types";
import { formatINR, formatQty } from "../utils/format";

interface Props {
  user: User;
  activeTab: string;
  offlineSimulated: boolean;
  onQueueCountChange: (count: number) => void;
}

interface CartLine {
  item: Item;
  qty: string;
  unit: "packet" | "carton";
}

export function SalesmanMobilePage({ user, activeTab, offlineSimulated, onQueueCountChange }: Props) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [customerSales, setCustomerSales] = useState<
    Array<{
      customer_id: number;
      customer_name: string;
      customer_type: string;
      state: string;
      order_count: number;
      total_packets: number;
      total_value_paise: number;
    }>
  >([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineOrderDraft[]>([]);

  const [selectedCustomerId, setSelectedCustomerId] = useState<number | "">("");
  const [cart, setCart] = useState<Record<number, CartLine>>({});
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [banner, setBanner] = useState<{ type: "success" | "warn" | "error"; text: string } | null>(null);

  const isOffline = offlineSimulated || (typeof navigator !== "undefined" && !navigator.onLine);

  function refreshQueueState() {
    const q = loadOfflineQueue(user.username);
    setOfflineQueue(q);
    onQueueCountChange(q.length);
  }

  async function loadData() {
    refreshQueueState();
    if (isOffline) {
      const cached = loadCachedSalesCatalog();
      if (cached.customers.length) setCustomers(cached.customers);
      if (cached.items.length) setItems(cached.items);
      return;
    }

    try {
      const [custData, itemData, ordData, summaryData] = await Promise.all([
        apiRequest<Customer[]>("/api/masters/customers"),
        apiRequest<Item[]>("/api/masters/items"),
        apiRequest<SalesOrder[]>("/api/orders"),
        apiRequest<typeof customerSales>("/api/orders/salesman-summary"),
      ]);
      setCustomers(custData);
      setItems(itemData);
      setOrders(ordData);
      setCustomerSales(summaryData);
      cacheSalesCatalog(custData, itemData);
      if (!selectedCustomerId && custData.length > 0) {
        const assigned = custData.find((c) => c.assigned_salesman_id === user.id);
        setSelectedCustomerId(assigned ? assigned.id : custData[0].id);
      }
    } catch {
      const cached = loadCachedSalesCatalog();
      setCustomers(cached.customers);
      setItems(cached.items);
    }
  }

  useEffect(() => {
    loadData();
  }, [user.id, offlineSimulated]);

  // Auto-sync when switching back online with queued orders
  useEffect(() => {
    if (!isOffline && loadOfflineQueue(user.username).length > 0) {
      handleSyncOfflineQueue();
    }
  }, [isOffline]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === Number(selectedCustomerId)) || null,
    [customers, selectedCustomerId]
  );

  function getEffectiveUnitPricePaise(item: Item, qtyPackets: number): number {
    if (selectedCustomer) {
      const sp = selectedCustomer.special_prices.find(
        (p) => p.item_id === item.id && qtyPackets >= parseFloat(p.min_qty)
      );
      if (sp) return sp.special_price_paise;
    }
    return item.selling_price_paise || 0;
  }

  function updateCartQty(item: Item, qty: string, unit?: "packet" | "carton") {
    setCart((prev) => {
      const existing = prev[item.id];
      const nextUnit = unit ?? existing?.unit ?? "packet";
      if (!qty || parseFloat(qty) <= 0) {
        const copy = { ...prev };
        delete copy[item.id];
        return copy;
      }
      return { ...prev, [item.id]: { item, qty, unit: nextUnit } };
    });
  }

  const cartSummary = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    const lines = Object.values(cart).map((c) => {
      const rawQty = parseFloat(c.qty) || 0;
      const pkts = c.unit === "carton" ? rawQty * (c.item.packets_per_carton || 20) : rawQty;
      const unitPrice = getEffectiveUnitPricePaise(c.item, pkts);
      const lineTaxable = Math.round(pkts * unitPrice);
      const lineTax = Math.round((lineTaxable * c.item.gst_rate_bps) / 10000);
      taxable += lineTaxable;
      tax += lineTax;
      return { ...c, pkts, unitPrice, lineTaxable, lineTax };
    });
    return { lines, taxable, tax, total: taxable + tax };
  }, [cart, selectedCustomer]);

  async function handleSubmitOrder() {
    if (!selectedCustomer) {
      setBanner({ type: "error", text: "Please select a customer first." });
      return;
    }
    if (cartSummary.lines.length === 0) {
      setBanner({ type: "error", text: "Add at least one product quantity." });
      return;
    }

    const clientOrderId = makeClientOrderId();
    const payloadLines = cartSummary.lines.map((l) => ({
      item_id: l.item.id,
      qty: l.qty,
      unit: l.unit,
    }));

    if (isOffline) {
      enqueueOfflineOrder({
        client_order_id: clientOrderId,
        username: user.username,
        customer_id: selectedCustomer.id,
        customer_name: selectedCustomer.name,
        lines: cartSummary.lines.map((l) => ({
          item_id: l.item.id,
          item_name: l.item.name,
          qty: l.qty,
          unit: l.unit,
        })),
        notes: notes || undefined,
        created_at: new Date().toISOString(),
      });
      refreshQueueState();
      setCart({});
      setNotes("");
      setBanner({
        type: "warn",
        text: `Saved offline for ${selectedCustomer.name}. It will sync automatically when network returns.`,
      });
      return;
    }

    setSubmitting(true);
    setBanner(null);
    try {
      const created = await apiRequest<SalesOrder>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          customer_id: selectedCustomer.id,
          lines: payloadLines,
          notes: notes || null,
          client_order_id: clientOrderId,
          created_offline: false,
        }),
      });
      setCart({});
      setNotes("");
      setBanner({
        type: "success",
        text: `Order ${created.order_number} submitted straight to Factory Admin!`,
      });
      await loadData();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Failed to submit order" });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncOfflineQueue() {
    const queue = loadOfflineQueue(user.username);
    if (queue.length === 0) return;
    setSyncing(true);
    try {
      const res = await apiRequest<{ synced_count: number }>("/api/orders/sync", {
        method: "POST",
        body: JSON.stringify({
          orders: queue.map((q) => ({
            customer_id: q.customer_id,
            client_order_id: q.client_order_id,
            created_offline: true,
            notes: q.notes || null,
            lines: q.lines.map((l) => ({ item_id: l.item_id, qty: l.qty, unit: l.unit })),
          })),
        }),
      });
      removeOfflineOrders(queue.map((q) => q.client_order_id));
      refreshQueueState();
      setBanner({ type: "success", text: `Synced ${res.synced_count} offline order(s) to factory!` });
      await loadData();
    } catch (err) {
      setBanner({ type: "error", text: err instanceof Error ? err.message : "Offline sync failed" });
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto space-y-4">
      {isOffline && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-center gap-2.5 text-amber-900 text-xs">
          <CloudOff className="w-4 h-4 shrink-0" />
          <span>
            <b>Weak / Offline Mode active:</b> Orders are captured locally using cached price lists and synced when network returns.
          </span>
        </div>
      )}

      {!isOffline && offlineQueue.length > 0 && (
        <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 flex items-center justify-between text-xs text-sky-900">
          <span>
            <b>{offlineQueue.length}</b> offline order(s) waiting to sync.
          </span>
          <button
            onClick={handleSyncOfflineQueue}
            disabled={syncing}
            className="flex items-center gap-1 bg-sky-600 text-white px-3 py-1 rounded-lg font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            Sync Now
          </button>
        </div>
      )}

      {banner && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs border flex items-center gap-2 ${
            banner.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : banner.type === "warn"
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{banner.text}</span>
        </div>
      )}

      {activeTab === "new_order" && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <label className="block text-xs font-bold text-slate-600 uppercase mb-2">
              1. Select Retailer / Distributor
            </label>
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3 py-3 text-sm font-medium bg-white focus:ring-2 focus:ring-brand-500"
            >
              <option value="">-- Choose Customer --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.customer_type} • {c.state_name})
                </option>
              ))}
            </select>
            {selectedCustomer && (
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                <span>Place of Supply: {selectedCustomer.state_name} ({selectedCustomer.state_code})</span>
                <span>{selectedCustomer.state_code === "33" ? "CGST + SGST (5%)" : "IGST (5%)"}</span>
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="text-xs font-bold text-slate-600 uppercase">2. Add Products & Quantities</div>

            {items.map((item) => {
              const entry = cart[item.id];
              const currentUnit = entry?.unit || "packet";
              const rawQty = entry?.qty || "";
              const pkts =
                currentUnit === "carton"
                  ? (parseFloat(rawQty) || 0) * (item.packets_per_carton || 20)
                  : parseFloat(rawQty) || 0;

              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 p-3 flex flex-col gap-2.5 bg-slate-50/50"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500">
                        {formatINR(item.selling_price_paise)} / packet + {(item.gst_rate_bps / 100).toFixed(0)}% GST
                        {item.packets_per_carton ? ` • 1 carton = ${item.packets_per_carton} pkts` : ""}
                      </div>
                    </div>
                    {!isOffline && item.current_balance !== null && (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                        Stock: {formatQty(item.current_balance)} pkts
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Qty"
                      value={rawQty}
                      onChange={(e) => updateCartQty(item, e.target.value)}
                      className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base font-semibold focus:ring-2 focus:ring-brand-500"
                    />
                    <select
                      value={currentUnit}
                      onChange={(e) => updateCartQty(item, rawQty, e.target.value as "packet" | "carton")}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium"
                    >
                      <option value="packet">Packets</option>
                      {item.packets_per_carton && <option value="carton">Cartons ({item.packets_per_carton})</option>}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[50, 100, 120, 150, 200].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateCartQty(item, String(preset), "packet")}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white border border-slate-200 hover:border-brand-400 text-slate-700"
                      >
                        {preset} pkts
                      </button>
                    ))}
                  </div>

                  {pkts > 0 && (
                    <div className="text-xs text-right text-slate-600 font-medium">
                      {pkts} packets = {formatINR(pkts * getEffectiveUnitPricePaise(item, pkts))} taxable
                    </div>
                  )}
                </div>
              );
            })}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Delivery / Scheme Note (optional)</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Morning van dispatch requested"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex justify-between text-xs text-slate-600">
              <span>Taxable Subtotal</span>
              <span>{formatINR(cartSummary.taxable)}</span>
            </div>
            <div className="flex justify-between text-xs text-slate-600">
              <span>Estimated GST ({selectedCustomer?.state_code === "33" ? "CGST+SGST" : "IGST"})</span>
              <span>{formatINR(cartSummary.tax)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 pt-2 border-t border-slate-100">
              <span>Order Total</span>
              <span>{formatINR(cartSummary.total)}</span>
            </div>

            <button
              onClick={handleSubmitOrder}
              disabled={submitting || cartSummary.lines.length === 0}
              className="w-full bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white font-bold py-3.5 rounded-xl text-sm flex items-center justify-center gap-2 shadow-sm"
            >
              <ShoppingBag className="w-4 h-4" />
              {isOffline ? "Save Order Offline" : submitting ? "Submitting..." : "Submit Order to Factory"}
            </button>
          </div>
        </div>
      )}

      {activeTab === "my_orders" && (
        <div className="space-y-3">
          {offlineQueue.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-2">
              <div className="text-xs font-bold text-amber-900 uppercase">Queued Offline Orders (Not Yet Synced)</div>
              {offlineQueue.map((q) => (
                <div key={q.client_order_id} className="bg-white rounded-xl p-3 border border-amber-200 flex justify-between items-center">
                  <div>
                    <div className="font-semibold text-sm">{q.customer_name}</div>
                    <div className="text-xs text-slate-500">
                      {q.lines.map((l) => `${l.item_name}: ${l.qty} ${l.unit}`).join(", ")}
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      removeOfflineOrders([q.client_order_id]);
                      refreshQueueState();
                    }}
                    className="text-red-600 p-1.5"
                    title="Discard draft"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {orders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              No orders placed yet. Tap "New Order" below to create one.
            </div>
          ) : (
            orders.map((ord) => (
              <div key={ord.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-slate-900">{ord.order_number}</div>
                    <div className="text-xs text-slate-600">
                      {ord.customer_name} • {ord.order_date}
                      {ord.created_offline && (
                        <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">
                          Synced Offline
                        </span>
                      )}
                    </div>
                  </div>
                  <StatusBadge status={ord.status} />
                </div>

                <div className="text-xs text-slate-700 space-y-1 bg-slate-50 rounded-xl p-2.5">
                  {ord.lines.map((ln) => (
                    <div key={ln.id} className="flex justify-between">
                      <span>
                        {ln.item_name} × {formatQty(ln.qty_packets)} pkts
                      </span>
                      <span className="font-semibold">{formatINR(ln.total_paise)}</span>
                    </div>
                  ))}
                </div>

                {ord.rejection_reason && (
                  <div className="text-xs text-red-700 bg-red-50 rounded-lg px-2.5 py-1.5">
                    Rejected: {ord.rejection_reason}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <div className="text-sm font-bold text-slate-900">
                    Total: {formatINR(ord.estimated_total_paise)}
                  </div>
                  {ord.invoice_id && (
                    <button
                      onClick={() =>
                        downloadAuthorizedFile(`/api/invoices/${ord.invoice_id}/pdf`, `${ord.invoice_number}.pdf`)
                      }
                      className="flex items-center gap-1 text-xs font-semibold text-brand-700 bg-brand-50 px-2.5 py-1.5 rounded-lg border border-brand-200"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {ord.invoice_number}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === "customer_sales" && (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 mb-3">My Customer-Wise Sales</h2>
            {customerSales.length === 0 ? (
              <div className="text-xs text-slate-500">No active customer orders recorded yet.</div>
            ) : (
              <div className="space-y-2.5">
                {customerSales.map((cs) => (
                  <div key={cs.customer_id} className="rounded-xl border border-slate-200 p-3 flex justify-between items-center">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{cs.customer_name}</div>
                      <div className="text-xs text-slate-500">
                        {cs.customer_type} • {cs.state} • {cs.order_count} order(s)
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-sm text-slate-900">{formatINR(cs.total_value_paise)}</div>
                      <div className="text-xs text-slate-500">{cs.total_packets} packets</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
