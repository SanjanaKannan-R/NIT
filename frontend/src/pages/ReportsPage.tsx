import { useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { apiRequest, downloadAuthorizedFile } from "../api/client";
import { formatINR, formatQty } from "../utils/format";

type ReportTab = "sales" | "gst" | "purchases" | "stock" | "production" | "payments" | "audit";

export function ReportsPage() {
  const today = new Date().toISOString().slice(0, 10);
  const monthStart = `${today.slice(0, 8)}01`;

  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(today);
  const [tab, setTab] = useState<ReportTab>("sales");
  const [loaded, setLoaded] = useState<{ tab: ReportTab; data: any; auditLogs: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  function applyPreset(preset: "today" | "month" | "30d" | "fy") {
    const now = new Date();
    const end = now.toISOString().slice(0, 10);
    if (preset === "today") {
      setStartDate(end);
      setEndDate(end);
    } else if (preset === "month") {
      setStartDate(`${end.slice(0, 8)}01`);
      setEndDate(end);
    } else if (preset === "30d") {
      const d = new Date(now.getTime() - 29 * 86400000);
      setStartDate(d.toISOString().slice(0, 10));
      setEndDate(end);
    } else {
      const yr = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
      setStartDate(`${yr}-04-01`);
      setEndDate(end);
    }
  }

  async function fetchReport(targetTab: ReportTab) {
    const myReqId = ++reqIdRef.current;
    setLoading(true);
    setErrMsg(null);
    try {
      if (targetTab === "audit") {
        const logs = await apiRequest<any[]>("/api/audit?limit=150");
        if (myReqId === reqIdRef.current) {
          setLoaded({ tab: targetTab, data: null, auditLogs: logs });
        }
      } else {
        const res = await apiRequest<any>(
          `/api/reports/${targetTab}?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
        );
        if (myReqId === reqIdRef.current) {
          setLoaded({ tab: targetTab, data: res, auditLogs: [] });
        }
      }
    } catch (err) {
      if (myReqId === reqIdRef.current) {
        setErrMsg(err instanceof Error ? err.message : "Failed to load report");
      }
    } finally {
      if (myReqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    fetchReport(tab);
  }, [tab, startDate, endDate]);

  const isTabReady = !loading && loaded?.tab === tab;
  const data = isTabReady ? loaded.data : null;
  const auditLogs = isTabReady ? loaded.auditLogs : [];

  function exportReport(exportType: string, fmt: "xlsx" | "csv" | "pdf") {
    const url = `/api/reports/export/${exportType}?fmt=${fmt}&start_date=${encodeURIComponent(
      startDate
    )}&end_date=${encodeURIComponent(endDate)}`;
    downloadAuthorizedFile(url, `${exportType}_${startDate}_${endDate}.${fmt}`);
  }

  const exportKey =
    tab === "stock" ? "stock_summary" : tab === "audit" ? null : tab;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Monthly Audit Reports & GST Summaries</h1>
          <p className="text-xs text-slate-500">
            Filterable by date range and exportable to Excel (.xlsx), CSV, and PDF for external accountant & auditor review.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-2xl px-3 py-2 text-xs shadow-xs">
          <div className="flex gap-1 mr-1">
            {[
              { id: "today", label: "Today" },
              { id: "month", label: "This Month" },
              { id: "30d", label: "30 Days" },
              { id: "fy", label: "FY 26-27" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id as "today" | "month" | "30d" | "fy")}
                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 font-semibold text-slate-700"
              >
                {p.label}
              </button>
            ))}
          </div>
          <span className="font-semibold text-slate-600">Range:</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="border rounded-lg px-2 py-1"
          />
          <span>to</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="border rounded-lg px-2 py-1"
          />
        </div>
      </div>

      {errMsg && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 text-xs font-medium">
          {errMsg}
        </div>
      )}

      {/* Report Tabs + Export Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "sales", label: "Sales Register" },
            { id: "gst", label: "GSTR-1 / GSTR-3B" },
            { id: "purchases", label: "Purchase Register" },
            { id: "stock", label: "Stock Summary & Ledger" },
            { id: "production", label: "Production Variance & Cost" },
            { id: "payments", label: "Payments & Ageing" },
            { id: "audit", label: "Audit Trail" },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as ReportTab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                tab === t.id ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {exportKey && (
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => exportReport(exportKey, "xlsx")}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (.xlsx)
            </button>
            <button
              onClick={() => exportReport(exportKey, "csv")}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              onClick={() => exportReport(exportKey, "pdf")}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700"
            >
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
            {tab === "stock" && (
              <button
                onClick={() => exportReport("stock_ledger", "xlsx")}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Ledger .xlsx
              </button>
            )}
            {tab === "production" && (
              <button
                onClick={() => exportReport("production_materials", "xlsx")}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Materials .xlsx
              </button>
            )}
            {tab === "payments" && (
              <button
                onClick={() => exportReport("payments_collections", "xlsx")}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 text-white hover:bg-sky-700"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Collections .xlsx
              </button>
            )}
          </div>
        )}
      </div>

      {loading && <div className="bg-white rounded-2xl border p-8 text-center text-sm text-slate-500">Loading report...</div>}

      {/* 1. SALES REPORT */}
      {!loading && tab === "sales" && data && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border p-3">
              <div className="text-xs text-slate-500">Active Invoices</div>
              <div className="text-lg font-bold">{data.summary.active_invoices}</div>
            </div>
            <div className="bg-white rounded-xl border p-3">
              <div className="text-xs text-slate-500">Taxable Sales</div>
              <div className="text-lg font-bold">{formatINR(data.summary.total_taxable_paise)}</div>
            </div>
            <div className="bg-white rounded-xl border p-3">
              <div className="text-xs text-slate-500">Total GST</div>
              <div className="text-lg font-bold">{formatINR(data.summary.total_tax_paise)}</div>
            </div>
            <div className="bg-white rounded-xl border p-3">
              <div className="text-xs text-slate-500">Gross Invoice Value</div>
              <div className="text-lg font-bold text-brand-700">{formatINR(data.summary.total_value_paise)}</div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">Invoice No</th>
                  <th className="text-left px-3 py-2">Date</th>
                  <th className="text-left px-3 py-2">Customer</th>
                  <th className="text-left px-3 py-2">Regime</th>
                  <th className="text-right px-3 py-2">Taxable</th>
                  <th className="text-right px-3 py-2">CGST</th>
                  <th className="text-right px-3 py-2">SGST</th>
                  <th className="text-right px-3 py-2">IGST</th>
                  <th className="text-right px-3 py-2">Total</th>
                  <th className="text-right px-3 py-2">Outstanding</th>
                  <th className="text-left px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.register.map((r: any) => (
                  <tr key={r.invoice_id}>
                    <td className="px-3 py-2 font-semibold">{r.invoice_number}</td>
                    <td className="px-3 py-2">{r.invoice_date}</td>
                    <td className="px-3 py-2">{r.customer_name}</td>
                    <td className="px-3 py-2">{r.supply_type}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.taxable_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.cgst_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.sgst_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.igst_paise)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatINR(r.total_paise)}</td>
                    <td className="px-3 py-2 text-right font-semibold text-red-700">{formatINR(r.outstanding_paise)}</td>
                    <td className="px-3 py-2">{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border p-4">
              <div className="font-bold text-sm mb-2">Customer-Wise Sales</div>
              <table className="w-full text-xs">
                <thead className="border-b text-slate-500">
                  <tr>
                    <th className="text-left py-1.5">Customer</th>
                    <th className="text-right py-1.5">Invoices</th>
                    <th className="text-right py-1.5">Total</th>
                    <th className="text-right py-1.5">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.by_customer.map((c: any) => (
                    <tr key={c.customer_id}>
                      <td className="py-1.5 font-medium">{c.customer_name}</td>
                      <td className="py-1.5 text-right">{c.invoice_count}</td>
                      <td className="py-1.5 text-right font-semibold">{formatINR(c.total_paise)}</td>
                      <td className="py-1.5 text-right text-red-700">{formatINR(c.outstanding_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="bg-white rounded-2xl border p-4">
              <div className="font-bold text-sm mb-2">Product-Wise Sales</div>
              <table className="w-full text-xs">
                <thead className="border-b text-slate-500">
                  <tr>
                    <th className="text-left py-1.5">Product</th>
                    <th className="text-right py-1.5">Qty (Pkts)</th>
                    <th className="text-right py-1.5">Taxable</th>
                    <th className="text-right py-1.5">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.by_product.map((p: any) => (
                    <tr key={p.item_id}>
                      <td className="py-1.5 font-medium">{p.product_name}</td>
                      <td className="py-1.5 text-right">{formatQty(p.qty_packets)}</td>
                      <td className="py-1.5 text-right">{formatINR(p.taxable_paise)}</td>
                      <td className="py-1.5 text-right font-semibold">{formatINR(p.total_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. GST REPORT */}
      {!loading && tab === "gst" && data?.gstr3b_table_3_1_a && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border p-4 space-y-2">
            <div className="font-bold text-sm">GSTR-3B Table 3.1(a) — Outward Taxable Supplies</div>
            <div className="text-xs text-slate-500">Supplier GSTIN: {data.supplier_gstin} • State: {data.supplier_state}</div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 text-xs">
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="text-slate-500">Taxable Value</div>
                <div className="font-bold text-base">{formatINR(data.gstr3b_table_3_1_a.taxable_value_paise)}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="text-slate-500">CGST</div>
                <div className="font-bold text-base">{formatINR(data.gstr3b_table_3_1_a.cgst_paise)}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="text-slate-500">SGST</div>
                <div className="font-bold text-base">{formatINR(data.gstr3b_table_3_1_a.sgst_paise)}</div>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="text-slate-500">IGST</div>
                <div className="font-bold text-base">{formatINR(data.gstr3b_table_3_1_a.igst_paise)}</div>
              </div>
              <div className="bg-brand-50 rounded-xl p-3">
                <div className="text-brand-800">Total GST Liability</div>
                <div className="font-bold text-base text-brand-700">{formatINR(data.gstr3b_table_3_1_a.total_tax_paise)}</div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border p-4">
            <div className="font-bold text-sm mb-2">GSTR-1 HSN-Wise Summary of Outward Supplies</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">HSN</th>
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-right px-3 py-2">GST %</th>
                  <th className="text-right px-3 py-2">Total Qty</th>
                  <th className="text-right px-3 py-2">Taxable</th>
                  <th className="text-right px-3 py-2">CGST</th>
                  <th className="text-right px-3 py-2">SGST</th>
                  <th className="text-right px-3 py-2">IGST</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.gstr1.hsn_summary.map((h: any, idx: number) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 font-mono">{h.hsn_code}</td>
                    <td className="px-3 py-2">{h.description}</td>
                    <td className="px-3 py-2 text-right">{h.gst_rate_pct}%</td>
                    <td className="px-3 py-2 text-right">{formatQty(h.total_qty)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(h.taxable_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(h.cgst_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(h.sgst_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(h.igst_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="bg-white rounded-2xl border p-4 overflow-x-auto">
              <div className="font-bold text-sm mb-2">GSTR-1 B2B (Registered Buyers)</div>
              {data.gstr1.b2b_registered.length === 0 ? (
                <div className="text-xs text-slate-500">No B2B invoices in selected period.</div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="border-b text-slate-500">
                    <tr>
                      <th className="text-left py-1.5">Invoice</th>
                      <th className="text-left py-1.5">Buyer / GSTIN</th>
                      <th className="text-left py-1.5">POS</th>
                      <th className="text-right py-1.5">Taxable</th>
                      <th className="text-right py-1.5">IGST/CGST+SGST</th>
                      <th className="text-right py-1.5">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.gstr1.b2b_registered.map((b: any) => (
                      <tr key={b.invoice_number}>
                        <td className="py-1.5 font-semibold">{b.invoice_number}</td>
                        <td className="py-1.5">
                          <div>{b.recipient_name}</div>
                          <div className="font-mono text-[10px] text-slate-500">{b.recipient_gstin}</div>
                        </td>
                        <td className="py-1.5">{b.place_of_supply}</td>
                        <td className="py-1.5 text-right">{formatINR(b.taxable_paise)}</td>
                        <td className="py-1.5 text-right">{formatINR(b.igst_paise + b.cgst_paise + b.sgst_paise)}</td>
                        <td className="py-1.5 text-right font-semibold">{formatINR(b.total_paise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="bg-white rounded-2xl border p-4 overflow-x-auto">
              <div className="font-bold text-sm mb-2">GSTR-1 B2C (Unregistered) & Credit Notes</div>
              {data.gstr1.b2c_unregistered.length === 0 && data.gstr1.credit_notes.length === 0 ? (
                <div className="text-xs text-slate-500">No B2C invoices or credit notes in selected period.</div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="border-b text-slate-500">
                    <tr>
                      <th className="text-left py-1.5">Doc No</th>
                      <th className="text-left py-1.5">Type / Party</th>
                      <th className="text-left py-1.5">POS / Ref</th>
                      <th className="text-right py-1.5">Taxable</th>
                      <th className="text-right py-1.5">GST</th>
                      <th className="text-right py-1.5">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.gstr1.b2c_unregistered.map((b: any) => (
                      <tr key={b.invoice_number}>
                        <td className="py-1.5 font-semibold">{b.invoice_number}</td>
                        <td className="py-1.5">B2C • {b.recipient_name}</td>
                        <td className="py-1.5">{b.place_of_supply}</td>
                        <td className="py-1.5 text-right">{formatINR(b.taxable_paise)}</td>
                        <td className="py-1.5 text-right">{formatINR(b.igst_paise + b.cgst_paise + b.sgst_paise)}</td>
                        <td className="py-1.5 text-right font-semibold">{formatINR(b.total_paise)}</td>
                      </tr>
                    ))}
                    {data.gstr1.credit_notes.map((cn: any) => (
                      <tr key={cn.credit_note_number} className="bg-red-50/40 text-red-900">
                        <td className="py-1.5 font-semibold">{cn.credit_note_number}</td>
                        <td className="py-1.5">Credit Note ({cn.reason})</td>
                        <td className="py-1.5">{cn.original_invoice_number}</td>
                        <td className="py-1.5 text-right">-{formatINR(cn.taxable_paise)}</td>
                        <td className="py-1.5 text-right">-{formatINR(cn.igst_paise + cn.cgst_paise + cn.sgst_paise)}</td>
                        <td className="py-1.5 text-right font-semibold">-{formatINR(cn.total_paise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. PURCHASE REGISTER */}
      {!loading && tab === "purchases" && data && (
        <div className="bg-white rounded-2xl border overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b text-slate-600">
              <tr>
                <th className="text-left px-3 py-2">Purchase No</th>
                <th className="text-left px-3 py-2">Date</th>
                <th className="text-left px-3 py-2">Supplier</th>
                <th className="text-left px-3 py-2">Item</th>
                <th className="text-right px-3 py-2">Qty</th>
                <th className="text-right px-3 py-2">Rate</th>
                <th className="text-right px-3 py-2">Total</th>
                <th className="text-left px-3 py-2">Batch</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data.register.map((r: any, i: number) => (
                <tr key={i}>
                  <td className="px-3 py-2 font-semibold">{r.purchase_number}</td>
                  <td className="px-3 py-2">{r.purchase_date}</td>
                  <td className="px-3 py-2">{r.supplier_name}</td>
                  <td className="px-3 py-2">{r.item_name}</td>
                  <td className="px-3 py-2 text-right">{formatQty(r.qty_base)} {r.base_unit}</td>
                  <td className="px-3 py-2 text-right">{formatINR(r.rate_per_base_paise)}</td>
                  <td className="px-3 py-2 text-right font-bold">{formatINR(r.total_paise)}</td>
                  <td className="px-3 py-2 font-mono">{r.batch_number}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. STOCK SUMMARY & LEDGER */}
      {!loading && tab === "stock" && data && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border overflow-x-auto">
            <div className="px-4 py-2.5 border-b font-bold text-sm">
              Stock Summary (Opening + Receipts − Issues/Sales ± Adjustments = Closing)
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">Item</th>
                  <th className="text-left px-3 py-2">Category</th>
                  <th className="text-right px-3 py-2">Opening</th>
                  <th className="text-right px-3 py-2">Receipts</th>
                  <th className="text-right px-3 py-2">Issues / Sales</th>
                  <th className="text-right px-3 py-2">Adjustments</th>
                  <th className="text-right px-3 py-2">Closing</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.summary.map((s: any) => (
                  <tr key={s.item_id}>
                    <td className="px-3 py-2 font-semibold">{s.name}</td>
                    <td className="px-3 py-2">{s.category}</td>
                    <td className="px-3 py-2 text-right">{formatQty(s.opening_balance)} {s.base_unit}</td>
                    <td className="px-3 py-2 text-right text-emerald-700">+{formatQty(s.receipts)}</td>
                    <td className="px-3 py-2 text-right text-red-700">-{formatQty(s.issues_or_sales)}</td>
                    <td className="px-3 py-2 text-right">{formatQty(s.adjustments)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatQty(s.closing_balance)} {s.base_unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-2xl border overflow-x-auto">
            <div className="px-4 py-2.5 border-b font-bold text-sm">
              Stock Ledger Movements ({data.ledger?.length || 0} entries in range)
            </div>
            {!data.ledger?.length ? (
              <div className="p-4 text-xs text-slate-500">No stock movements in selected date range.</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2">Timestamp</th>
                    <th className="text-left px-3 py-2">Item</th>
                    <th className="text-left px-3 py-2">Movement</th>
                    <th className="text-left px-3 py-2">Batch</th>
                    <th className="text-right px-3 py-2">Qty Delta</th>
                    <th className="text-right px-3 py-2">Unit Cost</th>
                    <th className="text-left px-3 py-2">Source Doc</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.ledger.map((e: any) => {
                    const pos = parseFloat(e.qty_delta) > 0;
                    return (
                      <tr key={e.id}>
                        <td className="px-3 py-2 whitespace-nowrap text-slate-500">{e.created_at.slice(0, 19).replace("T", " ")}</td>
                        <td className="px-3 py-2 font-medium">{e.item_name}</td>
                        <td className="px-3 py-2">{e.movement_type}</td>
                        <td className="px-3 py-2 font-mono text-[11px]">{e.batch_number || "-"}</td>
                        <td className={`px-3 py-2 text-right font-bold ${pos ? "text-emerald-700" : "text-red-700"}`}>
                          {pos ? `+${formatQty(e.qty_delta)}` : formatQty(e.qty_delta)} {e.base_unit}
                        </td>
                        <td className="px-3 py-2 text-right">{formatINR(e.unit_cost_paise)}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-indigo-700">{e.source_ref}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 5. PRODUCTION REPORT */}
      {!loading && tab === "production" && data && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border overflow-x-auto">
            <div className="px-4 py-2.5 border-b font-bold text-sm">Production Runs — Yield, Wastage & Unit Cost</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">Run No</th>
                  <th className="text-left px-3 py-2">Product</th>
                  <th className="text-right px-3 py-2">Expected</th>
                  <th className="text-right px-3 py-2">Actual Good</th>
                  <th className="text-right px-3 py-2">Yield Var %</th>
                  <th className="text-right px-3 py-2">Damaged / Scrap</th>
                  <th className="text-right px-3 py-2">Mat+Pkg</th>
                  <th className="text-right px-3 py-2">Overheads</th>
                  <th className="text-right px-3 py-2">Cost / Pkt</th>
                  <th className="text-right px-3 py-2">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.runs.map((r: any) => (
                  <tr key={r.run_id}>
                    <td className="px-3 py-2 font-semibold">{r.run_number}</td>
                    <td className="px-3 py-2">{r.product_name}</td>
                    <td className="px-3 py-2 text-right">{formatQty(r.expected_output_packets)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{formatQty(r.actual_good_packets)}</td>
                    <td className={`px-3 py-2 text-right font-bold ${r.yield_variance_flagged ? "text-red-700" : ""}`}>
                      {r.yield_variance_pct ? `${r.yield_variance_pct}%` : "-"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatQty(r.damaged_pouches)} pcs / {formatQty(r.scrap_kg || "0")} kg
                    </td>
                    <td className="px-3 py-2 text-right">{formatINR(r.material_cost_paise + r.packaging_cost_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.overhead_cost_paise)}</td>
                    <td className="px-3 py-2 text-right font-bold text-brand-700">{formatINR(r.cost_per_packet_paise)}</td>
                    <td className="px-3 py-2 text-right font-semibold text-emerald-700">{r.margin_pct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-2xl border overflow-x-auto">
            <div className="px-4 py-2.5 border-b font-bold text-sm">
              Planned vs Actual Material & Packaging Consumption
            </div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">Run No</th>
                  <th className="text-left px-3 py-2">Material</th>
                  <th className="text-left px-3 py-2">Role</th>
                  <th className="text-right px-3 py-2">Planned</th>
                  <th className="text-right px-3 py-2">Actual</th>
                  <th className="text-right px-3 py-2">Wastage</th>
                  <th className="text-right px-3 py-2">Variance %</th>
                  <th className="text-right px-3 py-2">FIFO Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.runs.flatMap((r: any) =>
                  (r.materials || []).map((m: any, idx: number) => (
                    <tr key={`${r.run_id}-${idx}`} className={m.variance_flagged ? "bg-red-50/40" : ""}>
                      <td className="px-3 py-2 font-semibold">{r.run_number}</td>
                      <td className="px-3 py-2 font-medium">{m.item_name}</td>
                      <td className="px-3 py-2 text-slate-500">{m.role.replace("_", " ")}</td>
                      <td className="px-3 py-2 text-right">{formatQty(m.planned_qty)} {m.unit}</td>
                      <td className="px-3 py-2 text-right font-semibold">{formatQty(m.actual_qty)} {m.unit}</td>
                      <td className="px-3 py-2 text-right text-amber-700">
                        {parseFloat(m.wastage_qty) > 0 ? `${formatQty(m.wastage_qty)} ${m.unit}` : "-"}
                      </td>
                      <td className={`px-3 py-2 text-right font-bold ${m.variance_flagged ? "text-red-700" : ""}`}>
                        {parseFloat(m.variance_pct) > 0 ? `+${m.variance_pct}%` : `${m.variance_pct}%`}
                        {m.variance_flagged ? " !" : ""}
                      </td>
                      <td className="px-3 py-2 text-right">{formatINR(m.fifo_cost_paise)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. PAYMENTS & AGEING */}
      {!loading && tab === "payments" && data && (
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="bg-white rounded-xl border p-3">
              <div className="text-xs text-slate-500">Total Collected in Period</div>
              <div className="text-lg font-bold text-emerald-700">{formatINR(data.total_collected_paise)}</div>
            </div>
            <div className="bg-white rounded-xl border p-3">
              <div className="text-xs text-slate-500">Total Outstanding Receivables</div>
              <div className="text-lg font-bold text-red-700">{formatINR(data.total_outstanding_paise)}</div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border overflow-x-auto">
            <div className="px-4 py-2.5 border-b font-bold text-sm">Customer Outstanding & Ageing</div>
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">Customer</th>
                  <th className="text-right px-3 py-2">Invoiced</th>
                  <th className="text-right px-3 py-2">Paid</th>
                  <th className="text-right px-3 py-2">Outstanding</th>
                  <th className="text-right px-3 py-2">0–30d</th>
                  <th className="text-right px-3 py-2">31–60d</th>
                  <th className="text-right px-3 py-2">61–90d</th>
                  <th className="text-right px-3 py-2">90+d</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.receivables_ageing.map((r: any) => (
                  <tr key={r.customer_id}>
                    <td className="px-3 py-2 font-semibold">{r.customer_name}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.total_invoiced_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.total_paid_paise)}</td>
                    <td className="px-3 py-2 text-right font-bold text-red-700">{formatINR(r.total_outstanding_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.bucket_0_30_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.bucket_31_60_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.bucket_61_90_paise)}</td>
                    <td className="px-3 py-2 text-right">{formatINR(r.bucket_90_plus_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-2xl border overflow-x-auto">
            <div className="px-4 py-2.5 border-b font-bold text-sm">
              Payments & Collections Register ({data.collections?.length || 0} receipts)
            </div>
            {!data.collections?.length ? (
              <div className="p-4 text-xs text-slate-500">No payments recorded in selected date range.</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2">Payment No</th>
                    <th className="text-left px-3 py-2">Date</th>
                    <th className="text-left px-3 py-2">Customer</th>
                    <th className="text-left px-3 py-2">Invoice No</th>
                    <th className="text-left px-3 py-2">Mode</th>
                    <th className="text-left px-3 py-2">Reference</th>
                    <th className="text-right px-3 py-2">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.collections.map((c: any) => (
                    <tr key={c.payment_id}>
                      <td className="px-3 py-2 font-semibold">{c.payment_number}</td>
                      <td className="px-3 py-2">{c.payment_date}</td>
                      <td className="px-3 py-2">{c.customer_name}</td>
                      <td className="px-3 py-2 font-mono">{c.invoice_number}</td>
                      <td className="px-3 py-2">{c.mode}</td>
                      <td className="px-3 py-2 text-slate-500">{c.reference_no}</td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-700">{formatINR(c.amount_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* 7. AUDIT TRAIL */}
      {isTabReady && tab === "audit" && (
        <div className="bg-white rounded-2xl border overflow-x-auto">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No audit trail events recorded yet.</div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">Timestamp</th>
                  <th className="text-left px-3 py-2">User (Role)</th>
                  <th className="text-left px-3 py-2">Entity</th>
                  <th className="text-left px-3 py-2">Action</th>
                  <th className="text-left px-3 py-2">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {auditLogs.map((a) => (
                  <tr key={a.id}>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-500">{a.created_at.slice(0, 19).replace("T", " ")}</td>
                    <td className="px-3 py-2 font-medium">{a.username} ({a.user_role})</td>
                    <td className="px-3 py-2 font-mono">{a.entity_type} #{a.entity_id}</td>
                    <td className="px-3 py-2 font-semibold">{a.action}</td>
                    <td className="px-3 py-2">{a.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
