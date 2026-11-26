import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Layers, SlidersHorizontal } from "lucide-react";
import { apiRequest } from "../api/client";
import { InventoryBalance, UserRole } from "../types";
import { formatINR, formatQty } from "../utils/format";

interface Props {
  role: UserRole;
}

interface LedgerRow {
  id: number;
  created_at: string;
  item_id: number;
  sku: string;
  item_name: string;
  category: string;
  base_unit: string;
  batch_number: string | null;
  movement_type: string;
  qty_delta: string;
  unit_cost_paise: number;
  total_cost_paise: number;
  source_ref: string;
  notes: string | null;
}

export function InventoryPage({ role }: Props) {
  const canAdjust = role === "admin";
  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [reconciled, setReconciled] = useState<boolean | null>(null);
  const [view, setView] = useState<"balances" | "ledger">("balances");
  const [catFilter, setCatFilter] = useState<string>("ALL");

  const [adjItem, setAdjItem] = useState<InventoryBalance | null>(null);
  const [adjDelta, setAdjDelta] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  async function loadAll() {
    const [balData, ledData, recData] = await Promise.all([
      apiRequest<InventoryBalance[]>("/api/inventory/balances"),
      apiRequest<LedgerRow[]>("/api/inventory/ledger?limit=200"),
      role !== "production"
        ? apiRequest<{ reconciled: boolean }>("/api/inventory/reconcile")
        : Promise.resolve({ reconciled: true }),
    ]);
    setBalances(balData);
    setLedger(ledData);
    setReconciled(recData.reconciled);
  }

  useEffect(() => {
    loadAll();
  }, [role]);

  async function submitAdjustment(e: React.FormEvent) {
    e.preventDefault();
    if (!adjItem) return;
    await apiRequest("/api/inventory/adjustments", {
      method: "POST",
      body: JSON.stringify({
        item_id: adjItem.item_id,
        qty_delta: adjDelta,
        reason: adjReason,
      }),
    });
    setMsg(`Adjusted ${adjItem.name} by ${adjDelta} ${adjItem.base_unit}`);
    setAdjItem(null);
    setAdjDelta("");
    setAdjReason("");
    await loadAll();
  }

  const lowStockItems = balances.filter((b) => b.is_low_stock);
  const filteredBalances = catFilter === "ALL" ? balances : balances.filter((b) => b.category === catFilter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Inventory Balances & Full Stock Ledger</h1>
          <p className="text-xs text-slate-500">
            All balances are computed dynamically from ledger movements (`SUM(qty_delta)`) with FIFO/FEFO batch traceability.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {reconciled !== null && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                reconciled ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-red-100 text-red-800"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {reconciled ? "Ledger & Batches Reconciled" : "Reconciliation Mismatch"}
            </span>
          )}
          <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5">
            <button
              onClick={() => setView("balances")}
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                view === "balances" ? "bg-slate-900 text-white" : "text-slate-600"
              }`}
            >
              Stock & Batches
            </button>
            <button
              onClick={() => setView("ledger")}
              className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                view === "ledger" ? "bg-slate-900 text-white" : "text-slate-600"
              }`}
            >
              Stock Ledger ({ledger.length})
            </button>
          </div>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-2.5 text-sm">
          {msg}
        </div>
      )}

      {lowStockItems.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <b>Low-Stock Reorder Alert:</b>{" "}
            {lowStockItems
              .map(
                (i) =>
                  `${i.name} (${formatQty(i.balance)} ${i.base_unit} ≤ reorder ${formatQty(i.reorder_level)} ${i.base_unit})`
              )
              .join(" • ")}
          </div>
        </div>
      )}

      {view === "balances" && (
        <>
          <div className="flex flex-wrap gap-2">
            {[
              { id: "ALL", label: "All Categories" },
              { id: "RAW_MATERIAL", label: "Raw Materials" },
              { id: "PACKAGING", label: "Packaging Materials" },
              { id: "FINISHED_GOOD", label: "Finished Goods" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setCatFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                  catFilter === t.id
                    ? "bg-brand-600 text-white border-brand-600"
                    : "bg-white text-slate-700 border-slate-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            {filteredBalances.map((b) => (
              <div key={b.item_id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-base text-slate-900">{b.name}</span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {b.category.replace("_", " ")}
                      </span>
                      {b.is_low_stock && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                          LOW STOCK
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      SKU: {b.sku} • Reorder Level: {formatQty(b.reorder_level)} {b.base_unit}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold text-slate-900">
                      {formatQty(b.balance)} {b.base_unit}
                    </div>
                    <div className="text-xs text-slate-500">Value: {formatINR(b.stock_value_paise)}</div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                    <Layers className="w-3.5 h-3.5" /> Active Batches ({b.category === "FINISHED_GOOD" ? "FEFO order" : "FIFO order"})
                  </div>
                  <table className="w-full text-xs">
                    <thead className="border-b border-slate-100 text-slate-500">
                      <tr>
                        <th className="text-left px-2.5 py-1.5">Batch</th>
                        <th className="text-left px-2.5 py-1.5">Received / Expiry</th>
                        <th className="text-right px-2.5 py-1.5">Remaining</th>
                        <th className="text-right px-2.5 py-1.5">Unit Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {b.batches.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-2.5 py-2 text-center text-slate-400">
                            No remaining batches
                          </td>
                        </tr>
                      ) : (
                        b.batches.map((bt) => (
                          <tr key={bt.id}>
                            <td className="px-2.5 py-1.5 font-mono text-[11px]">{bt.batch_number}</td>
                            <td className="px-2.5 py-1.5 text-slate-600">
                              {bt.received_date}
                              {bt.expiry_date ? ` → Exp: ${bt.expiry_date}` : ""}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-semibold">
                              {formatQty(bt.remaining_qty)} {b.base_unit}
                            </td>
                            <td className="px-2.5 py-1.5 text-right">{formatINR(bt.unit_cost_paise)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {canAdjust && (
                  <div className="flex justify-end">
                    <button
                      onClick={() => setAdjItem(b)}
                      className="flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg border border-slate-200"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" /> Physical Stock Adjustment
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {view === "ledger" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left px-3 py-2.5">Timestamp</th>
                <th className="text-left px-3 py-2.5">Item</th>
                <th className="text-left px-3 py-2.5">Movement</th>
                <th className="text-left px-3 py-2.5">Batch</th>
                <th className="text-right px-3 py-2.5">Qty Delta</th>
                <th className="text-right px-3 py-2.5">Unit Cost</th>
                <th className="text-left px-3 py-2.5">Source Doc</th>
                <th className="text-left px-3 py-2.5">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ledger.map((e) => {
                const pos = parseFloat(e.qty_delta) > 0;
                return (
                  <tr key={e.id}>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">{e.created_at.slice(0, 19).replace("T", " ")}</td>
                    <td className="px-3 py-2 font-medium text-slate-900">{e.item_name}</td>
                    <td className="px-3 py-2">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                        {e.movement_type}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">{e.batch_number || "-"}</td>
                    <td className={`px-3 py-2 text-right font-bold ${pos ? "text-emerald-700" : "text-red-700"}`}>
                      {pos ? `+${formatQty(e.qty_delta)}` : formatQty(e.qty_delta)} {e.base_unit}
                    </td>
                    <td className="px-3 py-2 text-right">{formatINR(e.unit_cost_paise)}</td>
                    <td className="px-3 py-2 font-mono text-[11px] font-semibold text-indigo-700">{e.source_ref}</td>
                    <td className="px-3 py-2 text-slate-600">{e.notes || "-"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {adjItem && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={submitAdjustment} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl">
            <h3 className="font-bold text-base">Stock Adjustment — {adjItem.name}</h3>
            <p className="text-xs text-slate-600">
              Current balance: <b>{formatQty(adjItem.balance)} {adjItem.base_unit}</b>. Adjustments append an immutable ledger entry & audit record.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Delta (+ to add, - to deduct, in {adjItem.base_unit})
              </label>
              <input
                type="number"
                step="0.01"
                value={adjDelta}
                onChange={(e) => setAdjDelta(e.target.value)}
                placeholder="e.g. -2 or +5"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
              <input
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Physical stock take reconciliation"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjItem(null)} className="px-3 py-1.5 text-xs border rounded-lg">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-brand-600 text-white rounded-lg">
                Record Adjustment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
