import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Factory, PackagePlus, PlusCircle, Receipt, Sparkles } from "lucide-react";
import { apiRequest } from "../api/client";
import { StatusBadge } from "../components/StatusBadge";
import { BOM, Item, ProductionRun, Supplier, UserRole } from "../types";
import { formatINR, formatQty, rupeesInputToPaise } from "../utils/format";

interface Props {
  role: UserRole;
}

interface PlanRow {
  finished_item_id: number;
  finished_item_name: string;
  sku: string;
  bom_id: number | null;
  bom_name: string | null;
  available_stock_packets: string;
  pending_order_demand_packets: string;
  net_deficit_packets: string;
  expected_yield_per_batch: string;
  recommended_batches: number;
  planned_output_packets: string;
}

interface PurchaseRow {
  id: number;
  purchase_number: string;
  supplier_name: string;
  supplier_invoice_no: string;
  purchase_date: string;
  total_paise: number;
  lines: Array<{
    id: number;
    item_name: string;
    qty_base: string;
    base_unit: string;
    rate_per_base_paise: number;
    batch_number: string;
    expiry_date: string | null;
  }>;
}

export function ProductionPage({ role }: Props) {
  const isReadOnly = role === "owner" || role === "accountant";
  const [boms, setBoms] = useState<BOM[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [runs, setRuns] = useState<ProductionRun[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [plan, setPlan] = useState<PlanRow[]>([]);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Purchase form state
  const [showPurchase, setShowPurchase] = useState(false);
  const [purSupplierId, setPurSupplierId] = useState<number | "">("");
  const [purInvNo, setPurInvNo] = useState("CAM-2026-101");
  const [purItemId, setPurItemId] = useState<number | "">("");
  const [purQty, setPurQty] = useState("60");
  const [purUnit, setPurUnit] = useState("kg");
  const [purRateInr, setPurRateInr] = useState("45");
  const [purGstPct, setPurGstPct] = useState("0");
  const [purBatchNo, setPurBatchNo] = useState("");
  const [purExpiryDate, setPurExpiryDate] = useState("");

  // Start Run form state
  const [showStartRun, setShowStartRun] = useState(false);
  const [selBomId, setSelBomId] = useState<number | "">("");
  const [batches, setBatches] = useState("1");
  const [rmInputs, setRmInputs] = useState<Record<number, { qty: string; unit: string }>>({});

  // Complete Run modal
  const [completingRun, setCompletingRun] = useState<ProductionRun | null>(null);
  const [actualGood, setActualGood] = useState("188");
  const [damagedPouches, setDamagedPouches] = useState("0");
  const [cartonsUsed, setCartonsUsed] = useState("9");
  const [scrapKg, setScrapKg] = useState("0");
  const [fgExpiryDate, setFgExpiryDate] = useState("");

  // Add Overhead modal
  const [overheadRun, setOverheadRun] = useState<ProductionRun | null>(null);
  const [ovCategory, setOvCategory] = useState("LABOUR");
  const [ovDesc, setOvDesc] = useState("Frying & packing labour");
  const [ovAmountInr, setOvAmountInr] = useState("1200");

  async function loadAll() {
    const [bomData, itemData, supData, runData, planData, purData] = await Promise.all([
      apiRequest<BOM[]>("/api/masters/boms"),
      apiRequest<Item[]>("/api/masters/items"),
      apiRequest<Supplier[]>("/api/masters/suppliers"),
      apiRequest<ProductionRun[]>("/api/production/runs"),
      apiRequest<PlanRow[]>("/api/production/plan"),
      apiRequest<PurchaseRow[]>("/api/purchases"),
    ]);
    setBoms(bomData);
    setItems(itemData);
    setSuppliers(supData);
    setRuns(runData);
    setPlan(planData);
    setPurchases(purData);

    if (!purSupplierId && supData.length > 0) setPurSupplierId(supData[0].id);
    if (!purItemId) {
      const flour = itemData.find((i) => i.sku === "RM-FLOUR") || itemData.find((i) => i.category !== "FINISHED_GOOD");
      if (flour) {
        setPurItemId(flour.id);
        setPurUnit(flour.base_unit);
      }
    }
    if (!selBomId && bomData.length > 0) {
      applyBomSelection(bomData[0], "1");
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function applyBomSelection(bom: BOM, batchStr: string) {
    setSelBomId(bom.id);
    setBatches(batchStr);
    const mult = parseFloat(batchStr) || 1;
    const map: Record<number, { qty: string; unit: string }> = {};
    for (const ln of bom.lines) {
      if (ln.line_type === "RAW_MATERIAL") {
        map[ln.item_id] = {
          qty: String(Number((parseFloat(ln.qty_per_batch) * mult).toFixed(4))),
          unit: ln.unit,
        };
      }
    }
    setRmInputs(map);
  }

  async function submitPurchase(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      const res = await apiRequest<{ purchase_number: string }>("/api/purchases", {
        method: "POST",
        body: JSON.stringify({
          supplier_id: Number(purSupplierId),
          supplier_invoice_no: purInvNo,
          lines: [
            {
              item_id: Number(purItemId),
              qty: purQty,
              unit: purUnit,
              rate_per_base_paise: rupeesInputToPaise(purRateInr),
              gst_rate_bps: Math.round((parseFloat(purGstPct) || 0) * 100),
              batch_number: purBatchNo.trim() || null,
              expiry_date: purExpiryDate || null,
            },
          ],
        }),
      });
      setShowPurchase(false);
      setPurBatchNo("");
      setPurExpiryDate("");
      setMessage({ type: "ok", text: `Purchase ${res.purchase_number} recorded & FIFO stock batch created.` });
      await loadAll();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Purchase failed" });
    }
  }

  async function submitStartRun(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    try {
      const rawMaterials = Object.entries(rmInputs).map(([itemId, val]) => ({
        item_id: Number(itemId),
        qty: val.qty,
        unit: val.unit,
      }));
      const res = await apiRequest<ProductionRun>("/api/production/runs/start", {
        method: "POST",
        body: JSON.stringify({
          bom_id: Number(selBomId),
          batches,
          raw_materials: rawMaterials,
        }),
      });
      setShowStartRun(false);
      setMessage({
        type: "ok",
        text: `Started ${res.run_number}. Raw materials issued from FIFO stock automatically.`,
      });
      await loadAll();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to start run" });
    }
  }

  async function submitCompleteRun(e: React.FormEvent) {
    e.preventDefault();
    if (!completingRun) return;
    setMessage(null);
    try {
      const res = await apiRequest<ProductionRun>(`/api/production/runs/${completingRun.id}/complete`, {
        method: "POST",
        body: JSON.stringify({
          actual_good_packets: actualGood,
          damaged_pouches: damagedPouches,
          cartons_used: cartonsUsed,
          scrap_kg: scrapKg,
          expiry_date: fgExpiryDate || null,
        }),
      });
      setCompletingRun(null);
      setFgExpiryDate("");
      setMessage({
        type: "ok",
        text: `Completed ${res.run_number}: ${res.actual_good_packets} good packets added to finished goods stock!`,
      });
      await loadAll();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to complete run" });
    }
  }

  async function submitOverhead(e: React.FormEvent) {
    e.preventDefault();
    if (!overheadRun) return;
    setMessage(null);
    try {
      const res = await apiRequest<ProductionRun>(`/api/production/runs/${overheadRun.id}/overheads`, {
        method: "POST",
        body: JSON.stringify({
          category: ovCategory,
          description: ovDesc,
          amount_paise: rupeesInputToPaise(ovAmountInr),
        }),
      });
      setOverheadRun(null);
      setMessage({
        type: "ok",
        text: `Added overhead to ${res.run_number}. Updated cost/packet: ${formatINR(res.cost_per_packet_paise)}`,
      });
      await loadAll();
    } catch (err) {
      setMessage({ type: "err", text: err instanceof Error ? err.message : "Failed to add overhead" });
    }
  }

  const selectedBom = boms.find((b) => b.id === Number(selBomId));
  const purchasableItems = items.filter((i) => i.category !== "FINISHED_GOOD");

  const completeYieldPreview = completingRun
    ? ((parseFloat(actualGood) - parseFloat(completingRun.expected_output_packets)) /
        parseFloat(completingRun.expected_output_packets)) *
      100
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Production Floor, BOM Runs & FIFO Costing
          </h1>
          <p className="text-xs text-slate-500">
            Record raw-material receipts, issue BOM batches, log actual output & wastage, and compute cost per packet.
          </p>
        </div>

        {!isReadOnly && (
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setShowPurchase((v) => !v)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 shadow-xs"
            >
              <PackagePlus className="w-4 h-4 text-sky-600" /> Record RM Purchase
            </button>
            <button
              onClick={() => setShowStartRun((v) => !v)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700 shadow-xs"
            >
              <Factory className="w-4 h-4" /> Start Production Run
            </button>
          </div>
        )}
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

      {/* Order-driven Production Plan */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div className="flex items-center gap-2 mb-3">
          <Sparkles className="w-4 h-4 text-amber-600" />
          <h2 className="text-sm font-bold text-slate-900">Order-Driven Production Planning</h2>
          <span className="text-[11px] text-slate-500">(Pending Orders vs Available Finished Goods)</span>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {plan.map((p) => {
            const hasDeficit = parseFloat(p.net_deficit_packets) > 0;
            return (
              <div
                key={p.finished_item_id}
                className={`rounded-xl border p-3.5 ${
                  hasDeficit ? "border-amber-300 bg-amber-50/50" : "border-slate-200 bg-slate-50/50"
                }`}
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="font-bold text-sm text-slate-900">{p.finished_item_name}</div>
                  {hasDeficit ? (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                      Make {p.recommended_batches} batch(es)
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      Stock sufficient
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs mt-2.5 text-slate-600 tabular-nums">
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Available</div>
                    <div className="font-bold">{formatQty(p.available_stock_packets)} pkts</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Demand</div>
                    <div className="font-bold">{formatQty(p.pending_order_demand_packets)} pkts</div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Net Deficit</div>
                    <div className={`font-extrabold ${hasDeficit ? "text-rose-700" : "text-slate-700"}`}>
                      {formatQty(p.net_deficit_packets)} pkts
                    </div>
                  </div>
                </div>
                {!isReadOnly && hasDeficit && p.bom_id && (
                  <button
                    onClick={() => {
                      const matched = boms.find((b) => b.id === p.bom_id);
                      if (matched) {
                        applyBomSelection(matched, String(p.recommended_batches));
                        setShowStartRun(true);
                      }
                    }}
                    className="mt-3 w-full py-2 rounded-xl bg-amber-600 text-white text-xs font-bold hover:bg-amber-700"
                  >
                    Schedule {p.recommended_batches} Batch ({formatQty(p.planned_output_packets)} pkts)
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Purchase Form */}
      {showPurchase && !isReadOnly && (
        <form onSubmit={submitPurchase} className="bg-white rounded-2xl border border-sky-200 p-4 shadow-sm space-y-3">
          <div className="font-bold text-sm text-slate-900">Record Raw / Packaging Material Purchase</div>
          <div className="grid sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Supplier</label>
              <select
                value={purSupplierId}
                onChange={(e) => setPurSupplierId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Supplier Inv No</label>
              <input
                value={purInvNo}
                onChange={(e) => setPurInvNo(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                required
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Material</label>
              <select
                value={purItemId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setPurItemId(id);
                  const it = items.find((x) => x.id === id);
                  if (it) setPurUnit(it.base_unit);
                }}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
              >
                {purchasableItems.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.base_unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Qty & Unit</label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  value={purQty}
                  onChange={(e) => setPurQty(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                  required
                />
                <select
                  value={purUnit}
                  onChange={(e) => setPurUnit(e.target.value)}
                  className="rounded-xl border border-slate-300 px-2 py-2"
                >
                  <option value="kg">kg</option>
                  <option value="g">g</option>
                  <option value="litre">litre</option>
                  <option value="ml">ml</option>
                  <option value="piece">piece</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Rate (₹ / base) & GST %</label>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  step="0.01"
                  value={purRateInr}
                  onChange={(e) => setPurRateInr(e.target.value)}
                  className="w-2/3 rounded-xl border border-slate-300 px-2.5 py-2 font-semibold"
                  required
                />
                <input
                  type="number"
                  step="0.1"
                  value={purGstPct}
                  onChange={(e) => setPurGstPct(e.target.value)}
                  title="GST %"
                  className="w-1/3 rounded-xl border border-slate-300 px-2 py-2"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Batch No (optional)</label>
              <input
                value={purBatchNo}
                onChange={(e) => setPurBatchNo(e.target.value)}
                placeholder="Auto-generated if blank"
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Expiry Date (optional)</label>
              <input
                type="date"
                value={purExpiryDate}
                onChange={(e) => setPurExpiryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowPurchase(false)} className="px-3 py-1.5 text-xs border rounded-xl">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-sky-600 text-white rounded-xl hover:bg-sky-700">
              Save Purchase & Receive Stock
            </button>
          </div>
        </form>
      )}

      {/* Start Production Run Form */}
      {showStartRun && !isReadOnly && selectedBom && (
        <form onSubmit={submitStartRun} className="bg-white rounded-2xl border border-brand-200 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm text-slate-900">Start BOM Production Run (Issue Raw Materials)</div>
            <div className="text-xs text-slate-500">
              Expected Yield: <b>{Number(selectedBom.expected_yield_packets) * (parseFloat(batches) || 1)} packets</b> •
              Tolerance: ±{selectedBom.variance_tolerance_pct}%
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Product / BOM</label>
              <select
                value={selBomId}
                onChange={(e) => {
                  const b = boms.find((x) => x.id === Number(e.target.value));
                  if (b) applyBomSelection(b, batches);
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {boms.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Number of Batches</label>
              <input
                type="number"
                step="any"
                min="0.1"
                value={batches}
                onChange={(e) => applyBomSelection(selectedBom, e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-3 bg-slate-50 space-y-2">
            <div className="text-xs font-bold text-slate-700">Raw Materials Issued (Adjust if over/under standard)</div>
            <div className="grid sm:grid-cols-3 gap-3">
              {selectedBom.lines
                .filter((l) => l.line_type === "RAW_MATERIAL")
                .map((ln) => {
                  const val = rmInputs[ln.item_id] || { qty: ln.qty_per_batch, unit: ln.unit };
                  const planned = parseFloat(ln.qty_per_batch) * (parseFloat(batches) || 1);
                  const entered = parseFloat(val.qty) || 0;
                  const normalizedActual =
                    val.unit === "g" && ln.unit === "kg"
                      ? entered / 1000
                      : val.unit === "ml" && ln.unit === "litre"
                      ? entered / 1000
                      : entered;
                  const varPct = planned > 0 ? ((normalizedActual - planned) / planned) * 100 : 0;
                  const tol = parseFloat(selectedBom.variance_tolerance_pct) || 3;
                  const willFlag = Math.abs(varPct) > tol;

                  return (
                    <div
                      key={ln.id}
                      className={`bg-white rounded-xl border p-3 ${willFlag ? "border-rose-300 bg-rose-50/30" : "border-slate-200"}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="text-xs font-bold text-slate-900">{ln.item_name}</div>
                        {Math.abs(varPct) > 0.01 && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${willFlag ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-600"}`}>
                            {varPct > 0 ? `+${varPct.toFixed(1)}%` : `${varPct.toFixed(1)}%`}
                            {willFlag ? " (!)" : ""}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mb-2">
                        Standard BOM: {planned} {ln.unit}
                      </div>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          value={val.qty}
                          onChange={(e) =>
                            setRmInputs((prev) => ({
                              ...prev,
                              [ln.item_id]: { ...val, qty: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold"
                        />
                        <select
                          value={val.unit}
                          onChange={(e) =>
                            setRmInputs((prev) => ({
                              ...prev,
                              [ln.item_id]: { ...val, unit: e.target.value },
                            }))
                          }
                          className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                        >
                          {ln.base_unit === "kg" ? (
                            <>
                              <option value="kg">kg</option>
                              <option value="g">g</option>
                            </>
                          ) : ln.base_unit === "litre" ? (
                            <>
                              <option value="litre">litre</option>
                              <option value="ml">ml</option>
                            </>
                          ) : (
                            <option value={ln.base_unit}>{ln.base_unit}</option>
                          )}
                        </select>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowStartRun(false)} className="px-3 py-1.5 text-xs border rounded-xl">
              Cancel
            </button>
            <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-brand-600 text-white rounded-xl hover:bg-brand-700">
              Issue Raw Materials & Start Run
            </button>
          </div>
        </form>
      )}

      {/* Production Runs List */}
      <div className="space-y-4">
        {runs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            No production runs logged yet. Click "Start Production Run" above.
          </div>
        ) : (
          runs.map((run) => (
            <div key={run.id} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-base text-slate-900">{run.run_number}</span>
                    <StatusBadge status={run.status} />
                    {run.yield_variance_flagged && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-200">
                        <AlertTriangle className="w-3 h-3" /> Yield Variance {run.yield_variance_pct}%
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {run.finished_item_name} • {run.batches} batch(es) • Date: {run.run_date}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {!isReadOnly && run.status === "IN_PROGRESS" && (
                    <button
                      onClick={() => {
                        const exp = parseFloat(run.expected_output_packets) || 200;
                        setCompletingRun(run);
                        setActualGood(String(exp));
                        setDamagedPouches("0");
                        setCartonsUsed(String(Math.floor(exp / 20)));
                        setScrapKg("0");
                        setFgExpiryDate("");
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Record Actual Output & Wastage
                    </button>
                  )}
                  {!isReadOnly && (
                    <button
                      onClick={() => setOverheadRun(run)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50"
                    >
                      <PlusCircle className="w-3.5 h-3.5" /> Add Overhead (Labour / Gas)
                    </button>
                  )}
                </div>
              </div>

              {/* Yield & Cost Waterfall KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-50 rounded-xl p-3 text-xs tabular-nums">
                <div>
                  <div className="text-slate-500">Expected Output</div>
                  <div className="font-bold">{formatQty(run.expected_output_packets)} pkts</div>
                </div>
                <div>
                  <div className="text-slate-500">Actual Good Output</div>
                  <div className="font-extrabold text-slate-900">
                    {run.actual_good_packets ? `${formatQty(run.actual_good_packets)} pkts` : "In Progress"}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Damaged / Cartons / Scrap</div>
                  <div className="font-semibold">
                    {formatQty(run.damaged_pouches)} dmg • {formatQty(run.cartons_used)} ctns • {formatQty(run.scrap_kg)} kg
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Cost Breakdown (FIFO + OH)</div>
                  <div className="font-extrabold text-slate-900">
                    {formatINR(run.total_cost_paise)}{" "}
                    <span className="text-[10px] font-normal text-slate-500 block">
                      RM {formatINR(run.material_cost_paise)} + Pkg {formatINR(run.packaging_cost_paise)} + OH{" "}
                      {formatINR(run.overhead_cost_paise)}
                    </span>
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Cost / Packet vs Sell</div>
                  <div className="font-extrabold text-brand-700">
                    {run.cost_per_packet_paise > 0
                      ? `${formatINR(run.cost_per_packet_paise)} (${run.margin_pct}% margin)`
                      : "-"}
                  </div>
                  {run.standard_cost_per_packet_paise > 0 && (
                    <div className="text-[10px] text-slate-500">
                      Std BOM: {formatINR(run.standard_cost_per_packet_paise)} • Sell {formatINR(run.selling_price_paise)}
                    </div>
                  )}
                </div>
              </div>

              {/* Planned vs Actual Materials Table */}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2">Item</th>
                      <th className="text-left px-3 py-2">Role</th>
                      <th className="text-right px-3 py-2">Planned</th>
                      <th className="text-right px-3 py-2">Actual</th>
                      <th className="text-right px-3 py-2">Damaged / Waste</th>
                      <th className="text-right px-3 py-2">Variance</th>
                      <th className="text-right px-3 py-2">FIFO Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {run.materials.map((m) => (
                      <tr key={m.id} className={m.variance_flagged ? "bg-rose-50/40" : ""}>
                        <td className="px-3 py-2 font-semibold text-slate-900">{m.item_name}</td>
                        <td className="px-3 py-2 text-slate-500">{m.role.replace("_", " ")}</td>
                        <td className="px-3 py-2 text-right">
                          {formatQty(m.planned_qty_base)} {m.base_unit}
                        </td>
                        <td className="px-3 py-2 text-right font-bold">
                          {formatQty(m.actual_qty_base)} {m.base_unit}
                        </td>
                        <td className="px-3 py-2 text-right text-amber-700">
                          {parseFloat(m.wastage_qty_base) > 0 ? `${formatQty(m.wastage_qty_base)} ${m.base_unit}` : "-"}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span
                            className={`px-2 py-0.5 rounded-full font-semibold ${
                              m.variance_flagged
                                ? "bg-rose-100 text-rose-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {parseFloat(m.variance_pct) > 0 ? `+${m.variance_pct}%` : `${m.variance_pct}%`}
                            {m.variance_flagged ? " !" : ""}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">{formatINR(m.fifo_cost_paise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {run.overheads.length > 0 && (
                <div className="text-xs text-slate-600 flex flex-wrap gap-2 items-center">
                  <b>Overheads (Direct Per Run):</b>
                  {run.overheads.map((o) => (
                    <span key={o.id} className="px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-200 tabular-nums">
                      {o.category}: {o.description} = <b>{formatINR(o.amount_paise)}</b>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Recent Purchases Log */}
      {purchases.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2.5">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-sky-600" />
            <h2 className="text-sm font-bold text-slate-900">Recent Raw & Packaging Purchases</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs tabular-nums">
              <thead className="bg-slate-50 border-b text-slate-600">
                <tr>
                  <th className="text-left px-3 py-2">Purchase No</th>
                  <th className="text-left px-3 py-2">Date</th>
                  <th className="text-left px-3 py-2">Supplier (Inv #)</th>
                  <th className="text-left px-3 py-2">Item & Batch</th>
                  <th className="text-right px-3 py-2">Qty</th>
                  <th className="text-right px-3 py-2">Rate</th>
                  <th className="text-right px-3 py-2">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.slice(0, 8).map((p) =>
                  p.lines.map((ln) => (
                    <tr key={`${p.id}-${ln.id}`}>
                      <td className="px-3 py-2 font-semibold">{p.purchase_number}</td>
                      <td className="px-3 py-2">{p.purchase_date}</td>
                      <td className="px-3 py-2">
                        {p.supplier_name} <span className="text-slate-400">({p.supplier_invoice_no})</span>
                      </td>
                      <td className="px-3 py-2">
                        {ln.item_name} • <span className="font-mono text-[11px] text-indigo-700">{ln.batch_number}</span>
                        {ln.expiry_date ? <span className="text-slate-400"> (Exp {ln.expiry_date})</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{formatQty(ln.qty_base)} {ln.base_unit}</td>
                      <td className="px-3 py-2 text-right">{formatINR(ln.rate_per_base_paise)}</td>
                      <td className="px-3 py-2 text-right font-bold">{formatINR(p.total_paise)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Complete Run Modal */}
      {completingRun && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={submitCompleteRun} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base">Complete Production Run — {completingRun.run_number}</h3>
            <p className="text-xs text-slate-600">
              Expected yield: <b>{formatQty(completingRun.expected_output_packets)} packets</b>{" "}
              (Live variance:{" "}
              <b className={Math.abs(completeYieldPreview) > 3 ? "text-rose-700" : "text-emerald-700"}>
                {completeYieldPreview > 0 ? `+${completeYieldPreview.toFixed(2)}%` : `${completeYieldPreview.toFixed(2)}%`}
              </b>
              ).
            </p>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Actual Good Packets</label>
                <input
                  type="number"
                  step="1"
                  value={actualGood}
                  onChange={(e) => setActualGood(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                  required
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Damaged Pouches</label>
                <input
                  type="number"
                  step="1"
                  value={damagedPouches}
                  onChange={(e) => setDamagedPouches(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Cartons Used</label>
                <input
                  type="number"
                  step="1"
                  value={cartonsUsed}
                  onChange={(e) => setCartonsUsed(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Scrap (kg)</label>
                <input
                  type="number"
                  step="0.1"
                  value={scrapKg}
                  onChange={(e) => setScrapKg(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Batch Expiry Date (optional, auto from shelf life if blank)</label>
                <input
                  type="date"
                  value={fgExpiryDate}
                  onChange={(e) => setFgExpiryDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCompletingRun(null)} className="px-3 py-1.5 text-xs border rounded-xl">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700">
                Save Output & Update Stock
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Overhead Modal */}
      {overheadRun && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={submitOverhead} className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-2xl border border-slate-200">
            <h3 className="font-bold text-base">Add Overhead — {overheadRun.run_number}</h3>
            <p className="text-xs text-slate-600">
              Allocation rule: Direct run overheads are allocated 100% across actual good packets produced in this run.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <select
                value={ovCategory}
                onChange={(e) => {
                  const cat = e.target.value;
                  setOvCategory(cat);
                  if (cat === "LABOUR") {
                    setOvDesc("Frying & packing labour");
                    setOvAmountInr("1200");
                  } else if (cat === "GAS_POWER") {
                    setOvDesc("LPG gas & fryer power");
                    setOvAmountInr("600");
                  }
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="LABOUR">Labour</option>
                <option value="GAS_POWER">Gas / Power</option>
                <option value="OTHER">Other Overhead</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
              <input
                value={ovDesc}
                onChange={(e) => setOvDesc(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                value={ovAmountInr}
                onChange={(e) => setOvAmountInr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold"
                required
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOverheadRun(null)} className="px-3 py-1.5 text-xs border rounded-xl">
                Cancel
              </button>
              <button type="submit" className="px-4 py-1.5 text-xs font-semibold bg-brand-600 text-white rounded-xl hover:bg-brand-700">
                Add Overhead & Recalculate Cost
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
