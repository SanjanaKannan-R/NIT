import { useEffect, useState } from "react";
import { Ban, CreditCard, Download, Mail, MessageCircle, Truck } from "lucide-react";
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
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [dispatchInv, setDispatchInv] = useState<Invoice | null>(null);
  const [vehicle, setVehicle] = useState("TN-45-AB-2211 (Factory Van)");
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

  async function submitDispatch() {
    if (!dispatchInv) return;
    setMessage(null);
    try {
      await apiRequest(`/api/invoices/${dispatchInv.id}/dispatch`, {
        method: "POST",
        body: JSON.stringify({ vehicle_or_courier: vehicle }),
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

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">GST Tax Invoices, Dispatch (FEFO) & Collections</h1>
        <p className="text-xs text-slate-500">
          Download PDFs, share via WhatsApp/Email, dispatch finished goods via FEFO, record payments, or cancel via Credit Note.
        </p>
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

      {invoices.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No GST invoices generated yet. Approve an incoming order first.
        </div>
      ) : (
        <div className="space-y-3">
          {invoices.map((inv) => (
            <div key={inv.id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-base text-slate-900">{inv.invoice_number}</span>
                    <StatusBadge status={inv.status} />
                    <StatusBadge status={inv.dispatch_status} />
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Bill To: <b>{inv.customer_name}</b> • Place of Supply: {inv.place_of_supply} •{" "}
                    {inv.is_interstate ? "IGST" : "CGST + SGST"} • Order: {inv.order_number}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-slate-900">{formatINR(inv.total_paise)}</div>
                  <div className="text-xs text-slate-600">
                    Paid: {formatINR(inv.paid_paise)} |{" "}
                    <span className={inv.outstanding_paise > 0 ? "text-red-700 font-bold" : "text-emerald-700 font-semibold"}>
                      Outstanding: {formatINR(inv.outstanding_paise)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 rounded-xl p-3 text-xs">
                <div>
                  <div className="text-slate-500">Taxable Value</div>
                  <div className="font-semibold">{formatINR(inv.taxable_value_paise)}</div>
                </div>
                <div>
                  <div className="text-slate-500">CGST</div>
                  <div className="font-semibold">{formatINR(inv.cgst_paise)}</div>
                </div>
                <div>
                  <div className="text-slate-500">SGST</div>
                  <div className="font-semibold">{formatINR(inv.sgst_paise)}</div>
                </div>
                <div>
                  <div className="text-slate-500">IGST</div>
                  <div className="font-semibold">{formatINR(inv.igst_paise)}</div>
                </div>
              </div>

              {inv.dispatches.length > 0 && (
                <div className="text-xs text-slate-600 bg-emerald-50/50 border border-emerald-200 rounded-xl p-2.5">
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

              {inv.credit_notes.length > 0 && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-2.5">
                  <b>Credit Note Issued:</b> {inv.credit_notes[0].credit_note_number} — {inv.credit_notes[0].reason}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => downloadAuthorizedFile(`/api/invoices/${inv.id}/pdf`, `${inv.invoice_number}.pdf`)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" /> Tax Invoice PDF
                  </button>
                  <a
                    href={whatsappShareUrl(inv)}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                  >
                    <MessageCircle className="w-3.5 h-3.5" /> WhatsApp Share
                  </a>
                  <a
                    href={emailShareUrl(inv)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100"
                  >
                    <Mail className="w-3.5 h-3.5" /> Email
                  </a>
                </div>

                {!isReadOnly && inv.status !== "CANCELLED" && (
                  <div className="flex flex-wrap gap-2">
                    {inv.dispatch_status !== "DISPATCHED" && (
                      <button
                        onClick={() => setDispatchInv(inv)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
                      >
                        <Truck className="w-3.5 h-3.5" /> Record Dispatch
                      </button>
                    )}
                    {inv.outstanding_paise > 0 && (
                      <button
                        onClick={() => {
                          setPayInv(inv);
                          setPayAmountInr((inv.outstanding_paise / 100).toFixed(2));
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Record Payment
                      </button>
                    )}
                    {inv.paid_paise === 0 && (
                      <button
                        onClick={() => setCancelInv(inv)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-200 text-red-700 bg-red-50 hover:bg-red-100"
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

      {/* Dispatch Modal */}
      {dispatchInv && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl">
            <h3 className="font-bold text-base">Record Dispatch — {dispatchInv.invoice_number}</h3>
            <p className="text-xs text-slate-600">
              Finished goods will be deducted automatically using <b>FEFO (First-Expiry-First-Out)</b> batches.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Vehicle / Courier Info</label>
              <input
                value={vehicle}
                onChange={(e) => setVehicle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setDispatchInv(null)} className="px-3 py-1.5 text-xs rounded-lg border">
                Cancel
              </button>
              <button onClick={submitDispatch} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white">
                Confirm Dispatch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payInv && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl">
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
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mode</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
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
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setPayInv(null)} className="px-3 py-1.5 text-xs rounded-lg border">
                Cancel
              </button>
              <button onClick={submitPayment} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-brand-600 text-white">
                Save Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Credit Note Modal */}
      {cancelInv && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl">
            <h3 className="font-bold text-base text-red-700">Issue Credit Note — {cancelInv.invoice_number}</h3>
            <p className="text-xs text-slate-600">
              Posted GST invoices are never deleted; cancelling creates a Credit Note in the audit & GST trail.
            </p>
            <textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for Credit Note"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
              <button onClick={() => setCancelInv(null)} className="px-3 py-1.5 text-xs rounded-lg border">
                Close
              </button>
              <button onClick={submitCreditNote} className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white">
                Issue Credit Note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
