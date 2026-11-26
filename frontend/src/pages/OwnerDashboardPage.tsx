import { useEffect, useState } from "react";
import { AlertTriangle, IndianRupee, Package, ShoppingCart, TrendingUp } from "lucide-react";
import { apiRequest } from "../api/client";
import { formatINR, formatQty } from "../utils/format";

export function OwnerDashboardPage() {
  const [dash, setDash] = useState<any>(null);

  useEffect(() => {
    apiRequest("/api/reports/owner-dashboard").then(setDash);
  }, []);

  if (!dash) {
    return <div className="bg-white rounded-2xl border p-8 text-center text-sm text-slate-500">Loading owner summary...</div>;
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Owner Executive Summary</h1>
        <p className="text-xs text-slate-500">Live snapshot as of {dash.as_of}: orders, stock alerts, variance alerts, cost/packet, and outstanding dues.</p>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Today's Orders</span>
            <ShoppingCart className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-bold mt-1">{dash.today_orders_count}</div>
          <div className="text-[11px] text-amber-700 font-medium">{dash.pending_approval_count} pending verification</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Month Sales</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-bold mt-1">{formatINR(dash.mtd_sales_paise)}</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Month Collections</span>
            <IndianRupee className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-bold text-emerald-700 mt-1">{formatINR(dash.mtd_collections_paise)}</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Outstanding Dues</span>
            <IndianRupee className="w-4 h-4 text-red-600" />
          </div>
          <div className="text-xl font-bold text-red-700 mt-1">{formatINR(dash.total_outstanding_paise)}</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Active Alerts</span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-1">
            {dash.variance_alerts.length + dash.low_stock_alerts.length}
          </div>
          <div className="text-[11px] text-slate-500">
            {dash.variance_alerts.length} variance • {dash.low_stock_alerts.length} low stock
          </div>
        </div>
      </div>

      {/* Cost per packet & Margin + Variance Alerts */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Cost per Packet & Gross Margin</h2>
          {dash.cost_per_packet_summary.length === 0 ? (
            <div className="text-xs text-slate-500">No completed production runs yet.</div>
          ) : (
            <div className="space-y-2.5">
              {dash.cost_per_packet_summary.map((c: any) => (
                <div key={c.product_id} className="rounded-xl border border-slate-200 p-3 flex justify-between items-center bg-slate-50/50">
                  <div>
                    <div className="font-bold text-sm">{c.product_name}</div>
                    <div className="text-xs text-slate-500">
                      Latest Run: {c.latest_run} • Std Cost: {formatINR(c.standard_cost_per_packet_paise)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold text-brand-700">
                      Cost: {formatINR(c.cost_per_packet_paise)} / pkt
                    </div>
                    <div className="text-xs font-semibold text-emerald-700">
                      Sell {formatINR(c.selling_price_paise)} → Margin {formatINR(c.margin_per_packet_paise)} ({c.margin_pct}%)
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Production Variance & Low-Stock Alerts</h2>
          <div className="space-y-2">
            {dash.variance_alerts.map((v: any, idx: number) => (
              <div key={idx} className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-900 flex justify-between">
                <div>
                  <b>{v.run_number}</b> ({v.item_name}): {v.detail}
                </div>
                <span className="font-bold">{v.variance_pct}%</span>
              </div>
            ))}
            {dash.low_stock_alerts.map((l: any) => (
              <div key={l.item_id} className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-900 flex justify-between">
                <div>
                  <b>Low Stock — {l.name}:</b> {formatQty(l.current_balance)} {l.base_unit} left (reorder {formatQty(l.reorder_level)})
                </div>
                <span className="font-bold">REORDER</span>
              </div>
            ))}
            {dash.variance_alerts.length === 0 && dash.low_stock_alerts.length === 0 && (
              <div className="text-xs text-slate-500">All production variances within ±3% tolerance and stock above reorder levels.</div>
            )}
          </div>
        </div>
      </div>

      {/* Stock Snapshot & Receivables */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Package className="w-4 h-4 text-slate-700" />
            <h2 className="text-sm font-bold text-slate-900">Current Stock Levels (Ledger-Derived)</h2>
          </div>
          <table className="w-full text-xs">
            <thead className="border-b text-slate-500">
              <tr>
                <th className="text-left py-1.5">Item</th>
                <th className="text-left py-1.5">Category</th>
                <th className="text-right py-1.5">Balance</th>
                <th className="text-right py-1.5">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {dash.stock_snapshot.map((s: any) => (
                <tr key={s.item_id}>
                  <td className="py-1.5 font-medium">{s.name}</td>
                  <td className="py-1.5 text-slate-500">{s.category}</td>
                  <td className={`py-1.5 text-right font-bold ${s.is_low_stock ? "text-red-700" : ""}`}>
                    {formatQty(s.balance)} {s.base_unit}
                  </td>
                  <td className="py-1.5 text-right">{formatINR(s.stock_value_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900 mb-3">Outstanding Dues by Customer</h2>
          {dash.receivables_ageing.length === 0 ? (
            <div className="text-xs text-slate-500">No outstanding receivables.</div>
          ) : (
            <table className="w-full text-xs">
              <thead className="border-b text-slate-500">
                <tr>
                  <th className="text-left py-1.5">Customer</th>
                  <th className="text-right py-1.5">Open Inv</th>
                  <th className="text-right py-1.5">Paid</th>
                  <th className="text-right py-1.5">Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {dash.receivables_ageing.map((r: any) => (
                  <tr key={r.customer_id}>
                    <td className="py-1.5 font-semibold">{r.customer_name}</td>
                    <td className="py-1.5 text-right">{r.open_invoices_count}</td>
                    <td className="py-1.5 text-right">{formatINR(r.total_paid_paise)}</td>
                    <td className="py-1.5 text-right font-bold text-red-700">{formatINR(r.total_outstanding_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
