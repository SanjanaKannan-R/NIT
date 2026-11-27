import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle, Edit3, Factory, FileText, RefreshCw, Search, XCircle } from "lucide-react";
import { apiRequest } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { SalesOrder } from "../types";
import { formatINR, formatQty, rupeesInputToPaise } from "../utils/format";

interface Props {
  onNavigateTab: (tab: string) => void;
}

export function AdminOrdersPage({ onNavigateTab }: Props) {
  const [orders, setOrders] = useState<SalesOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [editingOrder, setEditingOrder] = useState<SalesOrder | null>(null);
  const [editLines, setEditLines] = useState<Array<{ item_id: number; item_name: string; qty: string; price_inr: string }>>([]);
  const [rejectingId, setRejectingId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  async function loadOrders() {
    setLoading(true);
    try {
      const data = await apiRequest<SalesOrder[]>("/api/orders");
      setOrders(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOrders();
  }, []);

  function openEdit(ord: SalesOrder) {
    setEditingOrder(ord);
    setEditLines(
      ord.lines.map((l) => ({
        item_id: l.item_id,
        item_name: l.item_name,
        qty: String(parseFloat(l.qty_packets)),
        price_inr: (l.unit_price_paise / 100).toFixed(2),
      }))
    );
  }

  async function saveEdit() {
    if (!editingOrder) return;
    setMessage(null);
    try {
      await apiRequest(`/api/orders/${editingOrder.id}`, {
        method: "PUT",
        body: JSON.stringify({
          lines: editLines.map((l) => ({
            item_id: l.item_id,
            qty: l.qty,
            unit: "packet",
            unit_price_paise: rupeesInputToPaise(l.price_inr),
          })),
          notes: editingOrder.notes,
        }),
      });
      setEditingOrder(null);
      setMessage({ type: "ok", text: `Updated ${editingOrder.order_number} (logged in Audit Trail).` });
      await loadOrders();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to update order" });
    }
  }

  async function handleApproveAndInvoice(orderId: number) {
    setMessage(null);
    try {
      const inv = await apiRequest<{ invoice_number: string }>(`/api/orders/${orderId}/invoice`, {
        method: "POST",
      });
      setMessage({
        type: "ok",
        text: `Approved & raised GST Invoice ${inv.invoice_number}! Switch to Billing & Dispatch to record dispatch.`,
      });
      await loadOrders();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to invoice order" });
    }
  }

  async function handleApproveOnly(orderId: number) {
    setMessage(null);
    try {
      await apiRequest(`/api/orders/${orderId}/approve`, { method: "POST" });
      setMessage({ type: "ok", text: "Order approved and stock reserved." });
      await loadOrders();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Approval failed" });
    }
  }

  async function submitReject() {
    if (!rejectingId || !rejectReason.trim()) return;
    setMessage(null);
    try {
      await apiRequest(`/api/orders/${rejectingId}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: rejectReason }),
      });
      setRejectingId(null);
      setRejectReason("");
      setMessage({ type: "ok", text: "Order rejected and logged in Audit Trail." });
      await loadOrders();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Reject failed" });
    }
  }

  const stats = useMemo(() => {
    const pending = orders.filter((o) => o.status === "SUBMITTED");
    const shortages = pending.filter((o) => o.stock_coverage && !o.stock_coverage.all_covered).length;
    const ready = pending.filter((o) => o.stock_coverage?.all_covered).length;
    const invoiced = orders.filter((o) => o.status === "INVOICED" || o.status === "DISPATCHED" || o.status === "PARTIALLY_DISPATCHED").length;
    return { total: orders.length, pending: pending.length, ready, shortages, invoiced };
  }, [orders]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== "ALL" && o.status !== statusFilter) return false;
      if (q && !o.order_number.toLowerCase().includes(q) && !o.customer_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [orders, statusFilter, query]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Incoming Sales Orders & Stock Verification
          </h1>
          <p className="text-xs text-slate-500">
            Verify prices, inspect live finished-goods stock coverage, and raise CGST/SGST or IGST tax invoices.
          </p>
        </div>
        <button
          onClick={loadOrders}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-300 bg-white hover:bg-slate-50 shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Pending Verification</div>
          <div className="text-2xl font-extrabold text-slate-900 tabular-nums mt-0.5">{stats.pending}</div>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-3.5 shadow-sm">
          <div className="text-xs text-emerald-700">Stock Covered & Ready</div>
          <div className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-0.5">{stats.ready}</div>
        </div>
        <div className="bg-white rounded-2xl border border-rose-200 p-3.5 shadow-sm">
          <div className="text-xs text-rose-700">Stock Shortage Flagged</div>
          <div className="text-2xl font-extrabold text-rose-700 tabular-nums mt-0.5">{stats.shortages}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Invoiced / Dispatched</div>
          <div className="text-2xl font-extrabold text-violet-700 tabular-nums mt-0.5">{stats.invoiced}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2.5 rounded-2xl border border-slate-200">
        <div className="flex flex-wrap gap-1">
          {["ALL", "SUBMITTED", "APPROVED", "INVOICED", "DISPATCHED", "REJECTED"].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                statusFilter === st ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {st === "ALL" ? `All (${orders.length})` : st}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search order # or customer..."
            className="w-full rounded-xl border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
      </div>

      {message && (
        <div
          className={`rounded-2xl px-4 py-3 text-sm border font-medium ${
            message.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {message.text}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading orders...
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No orders match your filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ord) => {
            const cov = ord.stock_coverage;
            const canVerify = ord.status === "SUBMITTED" || ord.status === "APPROVED";

            return (
              <div key={ord.id} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-extrabold text-base text-slate-900">{ord.order_number}</span>
                      <StatusBadge status={ord.status} />
                      {ord.created_offline && (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                          Synced from Offline
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 mt-1">
                      Customer: <b>{ord.customer_name}</b> ({ord.customer_type}) • {ord.customer_state} • Salesman:{" "}
                      {ord.salesman_name} • {ord.order_date}
                    </div>
                  </div>
                  <div className="text-right tabular-nums">
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                      {cov?.tax_regime}
                    </span>
                    <div className="text-lg font-extrabold text-slate-900 mt-0.5">
                      {formatINR(ord.estimated_total_paise)}
                    </div>
                  </div>
                </div>

                {/* Line Items + Stock Coverage */}
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-3 py-2">Product</th>
                        <th className="text-right px-3 py-2">Ordered</th>
                        <th className="text-right px-3 py-2">Rate</th>
                        <th className="text-right px-3 py-2">Taxable</th>
                        {canVerify && <th className="text-right px-3 py-2">Physical / Reserved</th>}
                        {canVerify && <th className="text-right px-3 py-2">Net Free</th>}
                        {canVerify && <th className="text-right px-3 py-2">Coverage</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      {ord.lines.map((ln) => {
                        const lineCov = cov?.lines.find((c) => c.line_id === ln.id);
                        return (
                          <tr key={ln.id}>
                            <td className="px-3 py-2 font-semibold text-slate-900">{ln.item_name}</td>
                            <td className="px-3 py-2 text-right font-bold">{formatQty(ln.qty_packets)} pkts</td>
                            <td className="px-3 py-2 text-right">{formatINR(ln.unit_price_paise)}</td>
                            <td className="px-3 py-2 text-right">{formatINR(ln.taxable_paise)}</td>
                            {canVerify && (
                              <td className="px-3 py-2 text-right text-slate-500">
                                {lineCov
                                  ? `${formatQty(lineCov.physical_stock_packets)} / ${formatQty(lineCov.committed_other_packets)}`
                                  : "-"}
                              </td>
                            )}
                            {canVerify && (
                              <td className="px-3 py-2 text-right font-semibold">
                                {lineCov ? `${formatQty(lineCov.available_packets)} pkts` : "-"}
                              </td>
                            )}
                            {canVerify && (
                              <td className="px-3 py-2 text-right">
                                {lineCov?.is_covered ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                    <CheckCircle className="w-3.5 h-3.5" /> Covered
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
                                    <AlertTriangle className="w-3.5 h-3.5" /> Short {formatQty(lineCov?.shortage_packets)} pkts
                                  </span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {canVerify && cov && !cov.all_covered && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>
                        <b>Insufficient Finished Stock:</b> Full approval & invoicing blocked until stock covers shortage
                        (or reduce qty). Regime: <b>{cov.tax_regime}</b> (preview:{" "}
                        {formatINR(cov.preview_taxable_paise)} +{" "}
                        {formatINR(cov.preview_igst_paise + cov.preview_cgst_paise + cov.preview_sgst_paise)} tax ={" "}
                        <b>{formatINR(cov.preview_total_paise)}</b>).
                      </span>
                    </div>
                    <button
                      onClick={() => onNavigateTab("production")}
                      className="flex items-center gap-1.5 bg-rose-700 hover:bg-rose-800 text-white px-3 py-1.5 rounded-xl font-semibold"
                    >
                      <Factory className="w-3.5 h-3.5" />
                      Plan Production Batch
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-xs text-slate-500 tabular-nums">
                    {cov && (
                      <>
                        Tax Preview ({cov.tax_regime}): Taxable {formatINR(cov.preview_taxable_paise)} | CGST{" "}
                        {formatINR(cov.preview_cgst_paise)} | SGST {formatINR(cov.preview_sgst_paise)} | IGST{" "}
                        {formatINR(cov.preview_igst_paise)}
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {canVerify && (
                      <button
                        onClick={() => openEdit(ord)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit Qty / Price
                      </button>
                    )}
                    {ord.status === "SUBMITTED" && (
                      <>
                        <button
                          onClick={() => setRejectingId(ord.id)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                        <button
                          onClick={() => handleApproveOnly(ord.id)}
                          disabled={!cov?.all_covered}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40"
                        >
                          Approve Only
                        </button>
                      </>
                    )}
                    {canVerify && (
                      <button
                        onClick={() => handleApproveAndInvoice(ord.id)}
                        disabled={!cov?.all_covered}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40 shadow-xs"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {ord.status === "APPROVED" ? "Raise GST Invoice" : "Approve & Raise GST Invoice"}
                      </button>
                    )}
                    {ord.invoice_number && (
                      <button
                        onClick={() => onNavigateTab("billing")}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                      >
                        View {ord.invoice_number} →
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Edit Modal */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base">Edit Order {editingOrder.order_number}</h3>
            <div className="space-y-3">
              {editLines.map((ln, idx) => (
                <div key={ln.item_id} className="grid grid-cols-3 gap-2 items-center">
                  <div className="text-sm font-medium">{ln.item_name}</div>
                  <div>
                    <label className="text-[11px] text-slate-500">Qty (Packets)</label>
                    <input
                      type="number"
                      value={ln.qty}
                      onChange={(e) => {
                        const copy = [...editLines];
                        copy[idx].qty = e.target.value;
                        setEditLines(copy);
                      }}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-500">Unit Price (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={ln.price_inr}
                      onChange={(e) => {
                        const copy = [...editLines];
                        copy[idx].price_inr = e.target.value;
                        setEditLines(copy);
                      }}
                      className="w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setEditingOrder(null)} className="px-3 py-1.5 text-xs rounded-xl border">
                Cancel
              </button>
              <button onClick={saveEdit} className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-brand-600 text-white">
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectingId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base">Reject Sales Order</h3>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Reason for rejection (e.g. overdue receivables or stock unavailable)"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              rows={3}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setRejectingId(null)} className="px-3 py-1.5 text-xs rounded-xl border">
                Cancel
              </button>
              <button onClick={submitReject} className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-rose-600 text-white">
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
