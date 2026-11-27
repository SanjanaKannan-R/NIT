import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Layers, Search, SlidersHorizontal } from "lucide-react";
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
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [movementFilter, setMovementFilter] = useState("ALL");

  const [adjItem, setAdjItem] = useState<InventoryBalance | null>(null);
  const [adjDelta, setAdjDelta] = useState("");
  const [adjReason, setAdjReason] = useState("");
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function loadAll() {
    const [balData, ledData, recData] = await Promise.all([
      apiRequest<InventoryBalance[]>("/api/inventory/balances"),
      apiRequest<LedgerRow[]>("/api/inventory/ledger?limit=250"),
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
    setBanner(null);
    try {
      await apiRequest("/api/inventory/adjustments", {
        method: "POST",
        body: JSON.stringify({
          item_id: adjItem.item_id,
          qty_delta: adjDelta,
          reason: adjReason,
        }),
      });
      setBanner({ type: "ok", text: `Adjusted ${adjItem.name} by ${adjDelta} ${adjItem.base_unit}` });
      setAdjItem(null);
      setAdjDelta("");
      setAdjReason("");
      await loadAll();
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Adjustment failed" });
    }
  }

  const lowStockItems = balances.filter((b) => b.is_low_stock);
  const totalValuation = balances.reduce((acc, b) => acc + b.stock_value_paise, 0);
  const totalActiveBatches = balances.reduce((acc, b) => acc + b.active_batches_count, 0);

  const filteredBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return balances.filter((b) => {
      if (catFilter !== "ALL" && b.category !== catFilter) return false;
      if (lowStockOnly && !b.is_low_stock) return false;
      if (q && !b.name.toLowerCase().includes(q) && !b.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [balances, catFilter, lowStockOnly, search]);

  const movementTypes = useMemo(() => {
    const s = new Set(ledger.map((l) => l.movement_type));
    return ["ALL", ...Array.from(s)];
  }, [ledger]);

  const filteredLedger = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ledger.filter((l) => {
      if (movementFilter !== "ALL" && l.movement_type !== movementFilter) return false;
      if (
        q &&
        !l.item_name.toLowerCase().includes(q) &&
        !l.source_ref.toLowerCase().includes(q) &&
        !(l.batch_number || "").toLowerCase().includes(q)
      )
        return false;
      return true;
    });
  }, [ledger, movementFilter, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Inventory Balances & Full Stock Ledger
          </h1>
          <p className="text-xs text-slate-500">
            All balances are computed dynamically from <code className="font-mono">SUM(qty_delta)</code> with FIFO/FEFO batch traceability.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {reconciled !== null && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                reconciled ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-rose-100 text-rose-800 border-rose-200"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {reconciled ? "Ledger & Batches Reconciled" : "Reconciliation Mismatch"}
            </span>
          )}
          <div className="inline-flex rounded-xl border border-slate-300 bg-white p-0.5">
            <button
              onClick={() => setView("balances")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                view === "balances" ? "bg-slate-900 text-white" : "text-slate-600"
              }`}
            >
              Stock & Batches
            </button>
            <button
              onClick={() => setView("ledger")}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                view === "ledger" ? "bg-slate-900 text-white" : "text-slate-600"
              }`}
            >
              Stock Ledger ({ledger.length})
            </button>
          </div>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Total Stock Value (FIFO/Batch)</div>
          <div className="text-xl font-extrabold text-slate-900 mt-0.5">{formatINR(totalValuation)}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Active SKUs</div>
          <div className="text-xl font-extrabold text-slate-900 mt-0.5">{balances.length}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm">
          <div className="text-xs text-slate-500">Active Batches</div>
          <div className="text-xl font-extrabold text-indigo-700 mt-0.5">{totalActiveBatches}</div>
        </div>
        <div className="bg-white rounded-2xl border border-amber-200 p-3.5 shadow-sm">
          <div className="text-xs text-amber-800">Low-Stock Alerts</div>
          <div className="text-xl font-extrabold text-amber-700 mt-0.5">{lowStockItems.length}</div>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-sm border font-medium ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {banner.text}
        </div>
      )}

      {lowStockItems.length > 0 && (
        <div className="rounded-2xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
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

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2.5 rounded-2xl border border-slate-200">
        {view === "balances" ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: "ALL", label: "All Categories" },
              { id: "RAW_MATERIAL", label: "Raw Materials" },
              { id: "PACKAGING", label: "Packaging" },
              { id: "FINISHED_GOOD", label: "Finished Goods" },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setCatFilter(t.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                  catFilter === t.id ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
            <button
              onClick={() => setLowStockOnly((v) => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                lowStockOnly ? "bg-amber-600 text-white border-amber-600" : "text-amber-800 border-amber-200 bg-amber-50"
              }`}
            >
              Low Stock Only
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {movementTypes.map((m) => (
              <button
                key={m}
                onClick={() => setMovementFilter(m)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition ${
                  movementFilter === m ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        )}

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={view === "balances" ? "Search SKU or item..." : "Search item, batch, doc ref..."}
            className="w-full rounded-xl border border-slate-300 pl-8 pr-3 py-1.5 text-xs"
          />
        </div>
      </div>

      {view === "balances" && (
        <div className="grid md:grid-cols-2 gap-4">
          {filteredBalances.map((b) => (
            <div key={b.item_id} className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-base text-slate-900">{b.name}</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                      {b.category.replace("_", " ")}
                    </span>
                    {b.is_low_stock && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200">
                        LOW STOCK
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    SKU: <span className="font-mono">{b.sku}</span> • Reorder Level: {formatQty(b.reorder_level)}{" "}
                    {b.base_unit}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-lg font-extrabold text-slate-900">
                    {formatQty(b.balance)} {b.base_unit}
                  </div>
                  <div className="text-xs text-slate-500">Value: {formatINR(b.stock_value_paise)}</div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-600 flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5" /> Active Batches (
                  {b.category === "FINISHED_GOOD" ? "FEFO order" : "FIFO order"})
                </div>
                <table className="w-full text-xs tabular-nums">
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
                          <td className="px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap">{bt.batch_number}</td>
                          <td className="px-2.5 py-1.5 text-slate-600 whitespace-nowrap">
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
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" /> Physical Stock Adjustment
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {view === "ledger" && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-sm">
          <table className="w-full text-xs tabular-nums">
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
              {filteredLedger.map((e) => {
                const pos = parseFloat(e.qty_delta) > 0;
                return (
                  <tr key={e.id}>
                    <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                      {e.created_at.slice(0, 19).replace("T", " ")}
                    </td>
                    <td className="px-3 py-2 font-semibold text-slate-900">{e.item_name}</td>
                    <td className="px-3 py-2">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[11px]">
                        {e.movement_type}
                      </span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] whitespace-nowrap">{e.batch_number || "-"}</td>
                    <td className={`px-3 py-2 text-right font-bold ${pos ? "text-emerald-700" : "text-rose-700"}`}>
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={submitAdjustment} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base">Stock Adjustment — {adjItem.name}</h3>
            <p className="text-xs text-slate-600">
              Current balance: <b>{formatQty(adjItem.balance)} {adjItem.base_unit}</b>. Adjustments append an immutable
              ledger entry & audit record.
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
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reason</label>
              <input
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Physical stock take reconciliation"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAdjItem(null)} className="px-3 py-1.5 text-xs border rounded-xl">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-brand-600 text-white rounded-xl">
                Record Adjustment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
