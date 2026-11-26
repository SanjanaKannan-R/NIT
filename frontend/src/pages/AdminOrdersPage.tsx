import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle, Edit3, Factory, FileText, XCircle } from "lucide-react";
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
        text: `Approved & raised GST Invoice ${inv.invoice_number}! Go to Billing & Dispatch to record dispatch.`,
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
      setMessage({ type: "ok", text: "Order approved." });
      await loadOrders();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Approval failed" });
    }
  }

  async function submitReject() {
    if (!rejectingId || !rejectReason.trim()) return;
    try {
      await apiRequest(`/api/orders/${rejectingId}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: rejectReason }),
      });
      setRejectingId(null);
      setRejectReason("");
      await loadOrders();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Reject failed" });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Incoming Sales Orders & Stock Verification</h1>
          <p className="text-xs text-slate-500">
            Verify prices, check finished-goods stock coverage before approval, and raise CGST/SGST or IGST tax invoices.
          </p>
        </div>
        <button
          onClick={loadOrders}
          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 bg-white hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {message && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            message.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
        >
          {message.text}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          Loading orders...
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No orders submitted yet.
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((ord) => {
            const cov = ord.stock_coverage;
            const canVerify = ord.status === "SUBMITTED" || ord.status === "APPROVED";

            return (
              <div key={ord.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-base text-slate-900">{ord.order_number}</span>
                      <StatusBadge status={ord.status} />
                      {ord.created_offline && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200">
                          Synced from Offline
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      Customer: <b>{ord.customer_name}</b> ({ord.customer_type}) • {ord.customer_state} • Salesman:{" "}
                      {ord.salesman_name} • {ord.order_date}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">{cov?.tax_regime}</div>
                    <div className="text-base font-bold text-slate-900">{formatINR(ord.estimated_total_paise)}</div>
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
                        {canVerify && <th className="text-right px-3 py-2">Avail Stock</th>}
                        {canVerify && <th className="text-right px-3 py-2">Coverage</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ord.lines.map((ln) => {
                        const lineCov = cov?.lines.find((c) => c.line_id === ln.id);
                        return (
                          <tr key={ln.id}>
                            <td className="px-3 py-2 font-medium text-slate-900">{ln.item_name}</td>
                            <td className="px-3 py-2 text-right font-semibold">{formatQty(ln.qty_packets)} pkts</td>
                            <td className="px-3 py-2 text-right">{formatINR(ln.unit_price_paise)}</td>
                            <td className="px-3 py-2 text-right">{formatINR(ln.taxable_paise)}</td>
                            {canVerify && (
                              <td className="px-3 py-2 text-right">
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
                                  <span className="inline-flex items-center gap-1 text-red-700 font-bold">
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

                {/* Shortage Banner + Stretch Goal Link */}
                {canVerify && cov && !cov.all_covered && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      <span>
                        <b>Insufficient Finished Stock:</b> Full approval & invoicing is blocked until stock covers the shortage (or reduce quantity to available stock). Tax regime: <b>{cov.tax_regime}</b> (if invoiced: {formatINR(cov.preview_taxable_paise)} + {formatINR(cov.preview_igst_paise + cov.preview_cgst_paise + cov.preview_sgst_paise)} tax = {formatINR(cov.preview_total_paise)}).
                      </span>
                    </div>
                    <button
                      onClick={() => onNavigateTab("production")}
                      className="flex items-center gap-1 bg-red-700 text-white px-2.5 py-1 rounded-lg font-semibold"
                    >
                      <Factory className="w-3.5 h-3.5" />
                      Plan Production Batch
                    </button>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-xs text-slate-500">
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
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit Qty / Price
                      </button>
                    )}
                    {ord.status === "SUBMITTED" && (
                      <>
                        <button
                          onClick={() => setRejectingId(ord.id)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-200 text-red-700 bg-red-50 hover:bg-red-100"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                        <button
                          onClick={() => handleApproveOnly(ord.id)}
                          disabled={!cov?.all_covered}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-40"
                        >
                          Approve Only
                        </button>
                      </>
                    )}
                    {canVerify && (
                      <button
                        onClick={() => handleApproveAndInvoice(ord.id)}
                        disabled={!cov?.all_covered}
                        className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700 disabled:opacity-40"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {ord.status === "APPROVED" ? "Raise GST Invoice" : "Approve & Raise GST Invoice"}
                      </button>
                    )}
                    {ord.invoice_number && (
                      <button
                        onClick={() => onNavigateTab("billing")}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200"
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
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl">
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
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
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
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setEditingOrder(null)} className="px-3 py-1.5 text-xs rounded-lg border">
                Cancel
              </button>
              <button onClick={saveEdit} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-brand-600 text-white">
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectingId && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl">
            <h3 className="font-bold text-base">Reject Sales Order</h3>
            <textarea
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Reason for rejection (e.g. overdue receivables or stock unavailable)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              rows={3}
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setRejectingId(null)} className="px-3 py-1.5 text-xs rounded-lg border">
                Cancel
              </button>
              <button onClick={submitReject} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white">
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
