import { useEffect, useMemo, useState } from "react";
import { Ban, CreditCard, Download, Mail, MessageCircle, Search, Truck } from "lucide-react";
import { apiRequest, downloadAuthorizedFile } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { Invoice, UserRole } from "../types";
import { formatINR, formatQty, rupeesInputToPaise } from "../utils/format";

interface Props {
  role: UserRole;
}

export function AdminBillingPage({ role }: Props) {
  const isReadOnly = role === "accountant" || role === "owner";
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [filter, setFilter] = useState<"ALL" | "PENDING_DISPATCH" | "UNPAID" | "PAID" | "CANCELLED">("ALL");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [dispatchInv, setDispatchInv] = useState<Invoice | null>(null);
  const [vehicle, setVehicle] = useState("TN-45-AB-2211 (Factory Van)");
  const [dispatchLineQty, setDispatchLineQty] = useState<Record<number, string>>({});

  const [payInv, setPayInv] = useState<Invoice | null>(null);
  const [payAmountInr, setPayAmountInr] = useState("");
  const [payMode, setPayMode] = useState("UPI");
  const [payRef, setPayRef] = useState("");
  const [cancelInv, setCancelInv] = useState<Invoice | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRestock, setCancelRestock] = useState(true);

  async function loadInvoices() {
    const data = await apiRequest<Invoice[]>("/api/invoices");
    setInvoices(data);
  }

  useEffect(() => {
    loadInvoices();
  }, []);

  function openDispatchModal(inv: Invoice) {
    setDispatchInv(inv);
    const map: Record<number, string> = {};
    for (const ln of inv.lines) {
      const rem = Math.max(0, parseFloat(ln.qty_packets) - parseFloat(ln.dispatched_qty_packets));
      if (rem > 0) map[ln.id] = String(rem);
    }
    setDispatchLineQty(map);
  }

  async function submitDispatch() {
    if (!dispatchInv) return;
    setMessage(null);
    try {
      const linesPayload = Object.entries(dispatchLineQty)
        .map(([lineId, qty]) => ({ invoice_line_id: Number(lineId), qty_packets: qty }))
        .filter((l) => parseFloat(l.qty_packets) > 0);
      await apiRequest(`/api/invoices/${dispatchInv.id}/dispatch`, {
        method: "POST",
        body: JSON.stringify({
          vehicle_or_courier: vehicle,
          lines: linesPayload.length > 0 ? linesPayload : undefined,
        }),
      });
      setDispatchInv(null);
      setMessage({ type: "ok", text: `Dispatched ${dispatchInv.invoice_number} using FEFO batches (stock updated).` });
      await loadInvoices();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Dispatch failed" });
    }
  }

  async function submitPayment() {
    if (!payInv) return;
    setMessage(null);
    try {
      const amtPaise = rupeesInputToPaise(payAmountInr);
      await apiRequest("/api/invoices/payments", {
        method: "POST",
        body: JSON.stringify({
          invoice_id: payInv.id,
          amount_paise: amtPaise,
          mode: payMode,
          reference_no: payRef || null,
        }),
      });
      setPayInv(null);
      setPayAmountInr("");
      setPayRef("");
      setMessage({ type: "ok", text: `Payment recorded against ${payInv.invoice_number}.` });
      await loadInvoices();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Payment failed" });
    }
  }

  async function submitCreditNote() {
    if (!cancelInv || !cancelReason.trim()) return;
    setMessage(null);
    try {
      const res = await apiRequest<{ credit_note_number: string }>(`/api/invoices/${cancelInv.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: cancelReason, restock_returned: cancelRestock }),
      });
      setCancelInv(null);
      setCancelReason("");
      setMessage({
        type: "ok",
        text: `Invoice ${cancelInv.invoice_number} cancelled via Credit Note ${res.credit_note_number}.`,
      });
      await loadInvoices();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Credit Note failed" });
    }
  }

  function whatsappShareUrl(inv: Invoice): string {
    const phoneDigits = (inv.customer_phone || "").replace(/\D/g, "");
    const text = encodeURIComponent(
      `Tax Invoice ${inv.invoice_number} from Kaveri Traditional Snacks\n` +
        `Date: ${inv.invoice_date}\n` +
        `Taxable: ${formatINR(inv.taxable_value_paise)}\n` +
        `GST: ${formatINR(inv.cgst_paise + inv.sgst_paise + inv.igst_paise)}\n` +
        `Total: ${formatINR(inv.total_paise)} | Balance Due: ${formatINR(inv.outstanding_paise)}`
    );
    return phoneDigits ? `https://wa.me/${phoneDigits}?text=${text}` : `https://wa.me/?text=${text}`;
  }

  function emailShareUrl(inv: Invoice): string {
    const subj = encodeURIComponent(`Tax Invoice ${inv.invoice_number} - Kaveri Traditional Snacks`);
    const body = encodeURIComponent(
      `Dear ${inv.customer_name},\n\nPlease find summary of Tax Invoice ${inv.invoice_number} dated ${inv.invoice_date}.\n` +
        `Total Invoice Value: ${formatINR(inv.total_paise)}\nBalance Due: ${formatINR(inv.outstanding_paise)}\n\nRegards,\nKaveri Traditional Snacks`
    );
    return `mailto:${inv.customer_email || ""}?subject=${subj}&body=${body}`;
  }

  const summary = useMemo(() => {
    const active = invoices.filter((i) => i.status !== "CANCELLED");
    return {
      totalBilled: active.reduce((a, i) => a + i.total_paise, 0),
      collected: active.reduce((a, i) => a + i.paid_paise, 0),
      outstanding: active.reduce((a, i) => a + i.outstanding_paise, 0),
      pendingDispatch: active.filter((i) => i.dispatch_status !== "DISPATCHED").length,
    };
  }, [invoices]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (filter === "PENDING_DISPATCH" && (inv.status === "CANCELLED" || inv.dispatch_status === "DISPATCHED")) return false;
      if (filter === "UNPAID" && (inv.status === "CANCELLED" || inv.outstanding_paise <= 0)) return false;
      if (filter === "PAID" && inv.status !== "PAID") return false;
      if (filter === "CANCELLED" && inv.status !== "CANCELLED") return false;
      if (q && !inv.invoice_number.toLowerCase().includes(q) && !inv.customer_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [invoices, filter, query]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
          GST Tax Invoices, FEFO Dispatch & Collections
        </h1>
        <p className="text-xs text-slate-500">
          Download PDFs, share via WhatsApp/Email, record full or partial FEFO dispatches, log payments, or issue Credit Notes.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Total Billed (Active)</div>
          <div className="text-xl font-extrabold text-slate-900 mt-0.5">{formatINR(summary.totalBilled)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-emerald-200 p-3.5 shadow-sm">
          <div className="text-xs text-emerald-700">Collected</div>
          <div className="text-xl font-extrabold text-emerald-700 mt-0.5">{formatINR(summary.collected)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-rose-200 p-3.5 shadow-sm">
          <div className="text-xs text-rose-700">Outstanding Receivables</div>
          <div className="text-xl font-extrabold text-rose-700 mt-0.5">{formatINR(summary.outstanding)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-indigo-200 p-3.5 shadow-sm">
          <div className="text-xs text-indigo-700">Pending / Partial Dispatch</div>
          <div className="text-xl font-extrabold text-indigo-700 mt-0.5">{summary.pendingDispatch}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2.5 rounded-2xl border border-slate-200">
        <div className="flex flex-wrap gap-1">
          {[
            { id: "ALL", label: `All (${invoices.length})` },
            { id: "PENDING_DISPATCH", label: "Pending Dispatch" },
            { id: "UNPAID", label: "Outstanding Due" },
            { id: "PAID", label: "Paid" },
            { id: "CANCELLED", label: "Cancelled (CN)" },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id as typeof filter)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                filter === f.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoice # or customer..."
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

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          {invoices.length === 0 ? "No GST invoices generated yet. Approve an incoming order first." : "No invoices match your filter."}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((inv) => (
            <div key={inv.id} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-base text-slate-900">{inv.invoice_number}</span>
                    <StatusBadge status={inv.status} />
                    <StatusBadge status={inv.dispatch_status} />
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    Bill To: <b>{inv.customer_name}</b> • Place of Supply: {inv.place_of_supply} •{" "}
                    <b>{inv.is_interstate ? "IGST" : "CGST + SGST"}</b> • Order: {inv.order_number} • Due: {inv.due_date}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-lg font-extrabold text-slate-900">{formatINR(inv.total_paise)}</div>
                  <div className="text-xs text-slate-600">
                    Paid: {formatINR(inv.paid_paise)} |{" "}
                    <span className={inv.outstanding_paise > 0 ? "text-rose-700 font-bold" : "text-emerald-700 font-semibold"}>
                      Outstanding: {formatINR(inv.outstanding_paise)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 rounded-xl p-3 text-xs tabular-nums">
                <div>
                  <div className="text-slate-500">Taxable Value</div>
                  <div className="font-bold">{formatINR(inv.taxable_value_paise)}</div>
                </div>
                <div>
                  <div className="text-slate-500">CGST</div>
                  <div className="font-bold">{formatINR(inv.cgst_paise)}</div>
                </div>
                <div>
                  <div className="text-slate-500">SGST</div>
                  <div className="font-bold">{formatINR(inv.sgst_paise)}</div>
                </div>
                <div>
                  <div className="text-slate-500">IGST</div>
                  <div className="font-bold">{formatINR(inv.igst_paise)}</div>
                </div>
              </div>

              {inv.dispatches.length > 0 && (
                <div className="text-xs text-slate-700 bg-emerald-50/60 border border-emerald-200 rounded-xl p-2.5">
                  <b>Dispatches (FEFO Batches):</b>{" "}
                  {inv.dispatches
                    .map(
                      (d) =>
                        `${d.dispatch_number} (${d.batches
                          .map((b) => `${b.batch_number}: ${formatQty(b.qty_packets)} pkts`)
                          .join(", ")})`
                    )
                    .join(" | ")}
                </div>
              )}

              {inv.payments.length > 0 && (
                <div className="text-xs text-slate-700 bg-sky-50/60 border border-sky-200 rounded-xl p-2.5">
                  <b>Payments Received:</b>{" "}
                  {inv.payments
                    .map(
                      (p) =>
                        `${p.payment_number} (${p.mode}${p.reference_no ? ` • ${p.reference_no}` : ""}): ${formatINR(p.amount_paise)}`
                    )
                    .join(" | ")}
                </div>
              )}

              {inv.credit_notes.length > 0 && (
                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
                  <b>Credit Note Issued:</b> {inv.credit_notes[0].credit_note_number} — {inv.credit_notes[0].reason}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => downloadAuthorizedFile(`/api/invoices/${inv.id}/pdf`, `${inv.invoice_number}.pdf`)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" /> Tax Invoice PDF
                  </button>
                  <a
                    href={whatsappShareUrl(inv)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Share
                  </a>
                  <a
                    href={emailShareUrl(inv)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100"
                  >
                    <Mail className="w-3.5 h-3.5" /> Email
                  </a>
                </div>

                {!isReadOnly && inv.status !== "CANCELLED" && (
                  <div className="flex flex-wrap gap-2">
                    {inv.dispatch_status !== "DISPATCHED" && (
                      <button
                        onClick={() => openDispatchModal(inv)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
                      >
                        <Truck className="w-3.5 h-3.5" />{" "}
                        {inv.dispatch_status === "PARTIAL" ? "Dispatch Remaining" : "Record Dispatch"}
                      </button>
                    )}
                    {inv.outstanding_paise > 0 && (
                      <button
                        onClick={() => {
                          setPayInv(inv);
                          setPayAmountInr((inv.outstanding_paise / 100).toFixed(2));
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Record Payment
                      </button>
                    )}
                    {inv.paid_paise === 0 && (
                      <button
                        onClick={() => setCancelInv(inv)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border border-rose-200 text-rose-700 bg-rose-50 hover:bg-rose-100"
                      >
                        <Ban className="w-3.5 h-3.5" /> Credit Note
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Dispatch Modal (Supports Partial Dispatch) */}
      {dispatchInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base">Record FEFO Dispatch — {dispatchInv.invoice_number}</h3>
            <p className="text-xs text-slate-600">
              Finished goods are picked automatically by <b>FEFO (earliest expiry first)</b>. Adjust quantities below for partial dispatch.
            </p>
            <div className="space-y-2 rounded-xl border border-slate-200 p-3 bg-slate-50">
              {dispatchInv.lines.map((ln) => {
                const rem = Math.max(0, parseFloat(ln.qty_packets) - parseFloat(ln.dispatched_qty_packets));
                if (rem <= 0) return null;
                return (
                  <div key={ln.id} className="flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900">{ln.item_name}</div>
                      <div className="text-[11px] text-slate-500">Pending: {rem} pkts</div>
                    </div>
                    <input
                      type="number"
                      min="0"
                      max={rem}
                      step="1"
                      value={dispatchLineQty[ln.id] ?? String(rem)}
                      onChange={(e) =>
                        setDispatchLineQty((prev) => ({ ...prev, [ln.id]: e.target.value }))
                      }
                      className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-bold bg-white"
                    />
                  </div>
                );
              })}
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Vehicle / Courier Info</label>
              <input
                value={vehicle}
                onChange={(e) => setVehicle(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setDispatchInv(null)} className="px-3 py-1.5 text-xs rounded-xl border">
                Cancel
              </button>
              <button onClick={submitDispatch} className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-indigo-600 text-white">
                Confirm Dispatch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base">Record Payment — {payInv.invoice_number}</h3>
            <div className="text-xs text-slate-600">
              Customer: <b>{payInv.customer_name}</b> • Balance Due: <b>{formatINR(payInv.outstanding_paise)}</b>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Amount Received (₹)</label>
              <input
                type="number"
                step="0.01"
                value={payAmountInr}
                onChange={(e) => setPayAmountInr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mode</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
                >
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">NEFT / RTGS</option>
                  <option value="CASH">Cash</option>
                  <option value="CHEQUE">Cheque</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">UTR / Ref No</label>
                <input
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="Optional ref"
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setPayInv(null)} className="px-3 py-1.5 text-xs rounded-xl border">
                Cancel
              </button>
              <button onClick={submitPayment} className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-brand-600 text-white">
                Save Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Credit Note Modal */}
      {cancelInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base text-rose-700">Issue Credit Note — {cancelInv.invoice_number}</h3>
            <p className="text-xs text-slate-600">
              Posted GST invoices are never deleted; cancelling creates a Credit Note in the audit & GST trail.
            </p>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for Credit Note"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              rows={2}
            />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={cancelRestock}
                onChange={(e) => setCancelRestock(e.target.checked)}
              />
              Restock dispatched packets as Sales Return in ledger
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setCancelInv(null)} className="px-3 py-1.5 text-xs rounded-xl border">
                Close
              </button>
              <button onClick={submitCreditNote} className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-rose-600 text-white">
                Issue Credit Note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
