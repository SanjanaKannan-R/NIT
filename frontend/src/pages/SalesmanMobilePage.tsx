import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CloudOff,
  Download,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Tag,
  Trash2,
  UserCheck,
} from "lucide-react";
import { apiRequest, downloadAuthorizedFile, getStoredToken } from "../api/client";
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

const ORDER_STEPS = ["SUBMITTED", "APPROVED", "INVOICED", "DISPATCHED"];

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
    if (!getStoredToken()) return;
    if (isOffline) {
      const cached = loadCachedSalesCatalog(user.username);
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
      cacheSalesCatalog(user.username, custData, itemData);
      if (!selectedCustomerId && custData.length > 0) {
        const assigned = custData.find((c) => c.assigned_salesman_id === user.id);
        setSelectedCustomerId(assigned ? assigned.id : custData[0].id);
      }
    } catch {
      const cached = loadCachedSalesCatalog(user.username);
      setCustomers(cached.customers);
      setItems(cached.items);
    }
  }

  useEffect(() => {
    loadData();
  }, [user.id, offlineSimulated]);

  useEffect(() => {
    if (!isOffline && loadOfflineQueue(user.username).length > 0) {
      handleSyncOfflineQueue();
    }
  }, [isOffline]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === Number(selectedCustomerId)) || null,
    [customers, selectedCustomerId]
  );

  function getMatchingSpecialPrice(itemId: number, qtyPackets: number) {
    if (!selectedCustomer) return null;
    const sp = selectedCustomer.special_prices.find(
      (p) => p.item_id === itemId && qtyPackets >= parseFloat(p.min_qty)
    );
    return sp || null;
  }

  function getEffectiveUnitPricePaise(item: Item, qtyPackets: number): number {
    const sp = getMatchingSpecialPrice(item.id, qtyPackets);
    return sp ? sp.special_price_paise : item.selling_price_paise || 0;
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

  function stepCartQty(item: Item, delta: number) {
    const existing = cart[item.id];
    const currentVal = parseFloat(existing?.qty || "0") || 0;
    const nextVal = Math.max(0, currentVal + delta);
    updateCartQty(item, nextVal > 0 ? String(nextVal) : "", existing?.unit);
  }

  const cartSummary = useMemo(() => {
    let taxable = 0;
    let tax = 0;
    let totalPackets = 0;
    const lines = Object.values(cart).map((c) => {
      const rawQty = parseFloat(c.qty) || 0;
      const pkts = c.unit === "carton" ? rawQty * (c.item.packets_per_carton || 20) : rawQty;
      const unitPrice = getEffectiveUnitPricePaise(c.item, pkts);
      const lineTaxable = Math.round(pkts * unitPrice);
      const lineTax = Math.round((lineTaxable * c.item.gst_rate_bps) / 10000);
      taxable += lineTaxable;
      tax += lineTax;
      totalPackets += pkts;
      return { ...c, pkts, unitPrice, lineTaxable, lineTax };
    });
    return { lines, taxable, tax, total: taxable + tax, totalPackets };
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

  const totalSalesVal = customerSales.reduce((acc, c) => acc + c.total_value_paise, 0);
  const totalSalesPkts = customerSales.reduce((acc, c) => acc + c.total_packets, 0);

  return (
    <div className="max-w-xl mx-auto space-y-4">
      {isOffline && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 flex items-center gap-2.5 text-amber-900 text-xs shadow-xs">
          <CloudOff className="w-4 h-4 shrink-0 text-amber-700" />
          <span>
            <b>Weak / Offline Mode active:</b> Orders save locally using cached prices and auto-sync when online.
          </span>
        </div>
      )}

      {!isOffline && offlineQueue.length > 0 && (
        <div className="rounded-2xl bg-sky-50 border border-sky-200 px-4 py-3 flex items-center justify-between text-xs text-sky-900 shadow-xs">
          <span>
            <b>{offlineQueue.length}</b> offline order(s) queued to sync.
          </span>
          <button
            onClick={handleSyncOfflineQueue}
            disabled={syncing}
            className="flex items-center gap-1.5 bg-sky-600 hover:bg-sky-700 text-white px-3 py-1.5 rounded-xl font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? "animate-spin" : ""}`} />
            Sync Now
          </button>
        </div>
      )}

      {banner && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs border flex items-center gap-2 shadow-xs ${
            banner.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : banner.type === "warn"
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="font-medium">{banner.text}</span>
        </div>
      )}

      {activeTab === "new_order" && (
        <div className="space-y-4 pb-20">
          {/* Step 1: Customer */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-600 uppercase tracking-wide flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-brand-600" />
                1. Retailer / Distributor
              </label>
              {selectedCustomer && (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                    selectedCustomer.state_code === "33"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-indigo-50 text-indigo-700 border-indigo-200"
                  }`}
                >
                  {selectedCustomer.state_code === "33" ? "CGST + SGST (5%)" : "IGST (5%)"}
                </span>
              )}
            </div>
            <select
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-3 text-sm font-semibold bg-white"
            >
              <option value="">-- Choose Customer --</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.customer_type} • {c.state_name})
                </option>
              ))}
            </select>
            {selectedCustomer && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-0.5">
                <span>
                  Place of Supply: <b>{selectedCustomer.state_name} ({selectedCustomer.state_code})</b>
                </span>
                <span className="font-mono text-[11px]">
                  {selectedCustomer.gstin || "Unregistered B2C"}
                </span>
              </div>
            )}
            {selectedCustomer && selectedCustomer.special_prices.length > 0 && (
              <div className="rounded-xl bg-orange-50 border border-orange-200 px-3 py-1.5 text-[11px] text-brand-700 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {selectedCustomer.special_prices.length} customer-specific price/scheme active for {selectedCustomer.name}
                </span>
              </div>
            )}
          </div>

          {/* Step 2: Products */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="text-xs font-bold text-slate-600 uppercase tracking-wide">
              2. Tap Quantities (Sub-60s Entry)
            </div>

            {items.map((item) => {
              const entry = cart[item.id];
              const currentUnit = entry?.unit || "packet";
              const rawQty = entry?.qty || "";
              const pkts =
                currentUnit === "carton"
                  ? (parseFloat(rawQty) || 0) * (item.packets_per_carton || 20)
                  : parseFloat(rawQty) || 0;
              const special = getMatchingSpecialPrice(item.id, pkts || 1);
              const effPrice = getEffectiveUnitPricePaise(item, pkts);

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-3.5 flex flex-col gap-3 transition ${
                    pkts > 0 ? "border-brand-400 bg-orange-50/30" : "border-slate-200 bg-slate-50/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm text-slate-900">{item.name}</div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                        {special ? (
                          <>
                            <span className="line-through text-slate-400">{formatINR(item.selling_price_paise)}</span>
                            <span className="font-bold text-brand-700">{formatINR(special.special_price_paise)}</span>
                            <span className="px-1.5 py-0.2 rounded bg-orange-100 text-brand-700 text-[10px] font-bold">
                              {special.scheme_note || `Min ${formatQty(special.min_qty)}`}
                            </span>
                          </>
                        ) : (
                          <span>
                            {formatINR(item.selling_price_paise)} / pkt + {(item.gst_rate_bps / 100).toFixed(0)}% GST
                          </span>
                        )}
                        {item.packets_per_carton && (
                          <span className="text-slate-400">• 1 ctn = {item.packets_per_carton} pkts</span>
                        )}
                      </div>
                    </div>
                    {!isOffline && item.current_balance !== null && (
                      <span
                        className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border tabular-nums ${
                          parseFloat(item.current_balance) <= 0
                            ? "bg-rose-50 text-rose-700 border-rose-200"
                            : "bg-white text-slate-700 border-slate-200"
                        }`}
                      >
                        Stock: {formatQty(item.current_balance)} pkts
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden flex-1">
                      <button
                        type="button"
                        onClick={() => stepCartQty(item, -10)}
                        className="px-3 py-2.5 text-slate-600 hover:bg-slate-100 active:bg-slate-200"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={rawQty}
                        onChange={(e) => updateCartQty(item, e.target.value)}
                        className="w-full text-center py-2 text-base font-bold border-0 focus:ring-0 tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => stepCartQty(item, 10)}
                        className="px-3 py-2.5 text-slate-600 hover:bg-slate-100 active:bg-slate-200"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item, rawQty, "packet")}
                        className={`px-2.5 py-2 rounded-lg text-xs font-semibold ${
                          currentUnit === "packet" ? "bg-slate-900 text-white" : "text-slate-600"
                        }`}
                      >
                        Pkts
                      </button>
                      {item.packets_per_carton && (
                        <button
                          type="button"
                          onClick={() => updateCartQty(item, rawQty, "carton")}
                          className={`px-2.5 py-2 rounded-lg text-xs font-semibold ${
                            currentUnit === "carton" ? "bg-slate-900 text-white" : "text-slate-600"
                          }`}
                        >
                          Ctns
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap gap-1.5">
                      {[50, 100, 120, 150, 200].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => updateCartQty(item, String(preset), "packet")}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                            currentUnit === "packet" && rawQty === String(preset)
                              ? "bg-brand-600 text-white border-brand-600"
                              : "bg-white border-slate-200 hover:border-brand-400 text-slate-700"
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>

                    {pkts > 0 && (
                      <div className="text-xs text-slate-700 font-bold tabular-nums">
                        {pkts} pkts = {formatINR(pkts * effPrice)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Delivery / Scheme Note (optional)</label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Morning van dispatch requested"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm bg-white"
              />
            </div>
          </div>

          {/* Sticky Mobile Order Bar */}
          <div className="fixed bottom-16 inset-x-0 z-20 px-3.5 pointer-events-none">
            <div className="max-w-xl mx-auto pointer-events-auto bg-slate-900 text-white rounded-2xl p-3.5 shadow-2xl border border-slate-700 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] text-slate-300">
                  {cartSummary.lines.length} SKU • {cartSummary.totalPackets} pkts •{" "}
                  {selectedCustomer?.state_code === "33" ? "CGST+SGST" : "IGST"}
                </div>
                <div className="text-lg font-extrabold tabular-nums">
                  {formatINR(cartSummary.total)}{" "}
                  <span className="text-[11px] font-normal text-slate-400">
                    (incl. {formatINR(cartSummary.tax)} tax)
                  </span>
                </div>
              </div>
              <button
                onClick={handleSubmitOrder}
                disabled={submitting || cartSummary.lines.length === 0}
                className="bg-brand-500 hover:bg-brand-600 disabled:opacity-40 text-white font-bold px-4 py-3 rounded-xl text-sm flex items-center gap-2 shrink-0 transition"
              >
                <ShoppingBag className="w-4 h-4" />
                {isOffline ? "Save Offline" : submitting ? "Sending..." : "Submit Order"}
              </button>
            </div>
          </div>
        </div>
      )}

      {activeTab === "my_orders" && (
        <div className="space-y-3">
          {offlineQueue.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-2">
              <div className="text-xs font-bold text-amber-900 uppercase">Queued Offline Orders (Pending Sync)</div>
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
                    className="text-rose-600 p-1.5"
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
            orders.map((ord) => {
              const stepIdx = ORDER_STEPS.indexOf(
                ord.status === "PARTIALLY_DISPATCHED" ? "INVOICED" : ord.status
              );
              return (
                <div key={ord.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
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

                  {ord.status !== "REJECTED" && (
                    <div className="grid grid-cols-4 gap-1 text-[10px] font-semibold text-center">
                      {ORDER_STEPS.map((st, idx) => (
                        <div
                          key={st}
                          className={`py-1 rounded-md border ${
                            idx <= stepIdx
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-50 text-slate-400 border-slate-200"
                          }`}
                        >
                          {st}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="text-xs text-slate-700 space-y-1 bg-slate-50 rounded-xl p-2.5">
                    {ord.lines.map((ln) => (
                      <div key={ln.id} className="flex justify-between">
                        <span>
                          {ln.item_name} × {formatQty(ln.qty_packets)} pkts
                        </span>
                        <span className="font-semibold tabular-nums">{formatINR(ln.total_paise)}</span>
                      </div>
                    ))}
                  </div>

                  {ord.rejection_reason && (
                    <div className="text-xs text-rose-700 bg-rose-50 rounded-xl px-3 py-2 border border-rose-200">
                      Rejected: {ord.rejection_reason}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <div className="text-sm font-extrabold text-slate-900 tabular-nums">
                      Total: {formatINR(ord.estimated_total_paise)}
                    </div>
                    {ord.invoice_id && (
                      <button
                        onClick={() =>
                          downloadAuthorizedFile(`/api/invoices/${ord.invoice_id}/pdf`, `${ord.invoice_number}.pdf`)
                        }
                        className="flex items-center gap-1.5 text-xs font-semibold text-brand-700 bg-orange-50 px-3 py-1.5 rounded-xl border border-orange-200 hover:bg-orange-100"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {ord.invoice_number} PDF
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === "customer_sales" && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
              <div className="text-xs text-slate-500">Total Booked Value</div>
              <div className="text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">{formatINR(totalSalesVal)}</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
              <div className="text-xs text-slate-500">Total Packets Sold</div>
              <div className="text-xl font-extrabold text-brand-700 tabular-nums mt-0.5">{totalSalesPkts} pkts</div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <h2 className="text-sm font-bold text-slate-900 mb-3">My Customer-Wise Sales</h2>
            {customerSales.length === 0 ? (
              <div className="text-xs text-slate-500">No active customer orders recorded yet.</div>
            ) : (
              <div className="space-y-2.5">
                {customerSales.map((cs) => (
                  <div key={cs.customer_id} className="rounded-xl border border-slate-200 p-3 flex justify-between items-center bg-slate-50/50">
                    <div>
                      <div className="font-bold text-sm text-slate-900">{cs.customer_name}</div>
                      <div className="text-xs text-slate-500">
                        {cs.customer_type} • {cs.state} • {cs.order_count} order(s)
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div className="font-extrabold text-sm text-slate-900">{formatINR(cs.total_value_paise)}</div>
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
